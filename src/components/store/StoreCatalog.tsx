import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { FallbackImage } from "../ui/FallbackImage";
import { LiveBadge } from "../ui/LiveBadge";
import { SkeletonLoader } from "../ui/SkeletonLoader";
import { ErrorBoundary } from "../ui/ErrorBoundary";
import { InventoryService } from "../../lib/types/services";
import { commerceFetch, createPickupOrder } from "../../lib/commerce/client";
import { PaymentQR } from "./PaymentQR";
import type { PurchaseOrder } from "../../lib/types/commerce";
import { buildMediaUrl } from "../../lib/constants";
import type { ProductWithMedia } from "../../lib/types/types";
import {
  FiX,
  FiCheck,
  FiShoppingBag,
  FiMapPin,
  FiPhone,
  FiUser,
  FiCalendar,
  FiShield,
  FiTruck,
  FiSearch,
  FiPackage,
} from "react-icons/fi";
import { DeliveryRoutePicker, type SelectedRouteData } from "./DeliveryRoutePicker";

interface StoreCatalogProps {
  storeId: string;
  storeName: string;
  isLive: boolean;
  liveRequested?: boolean;
  buyerAccess: "guest" | "buyer" | "owner" | "restricted";
  loginUrl: string;
  productId?: string;
  initialProducts?: ProductWithMedia[];
}

function localDateTime(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

const OPTION_DISPLAY_LABELS: Record<string, string> = {
  new: "Nuevo (en caja)",
  nuevo: "Nuevo (en caja)",
  brand_new: "Nuevo (en caja)",
  sealed: "Nuevo (sellado en caja)",
  like_new: "Poco usado (seminuevo)",
  open_box: "Poco usado (caja abierta)",
  "open-box": "Poco usado (caja abierta)",
  seminuevo: "Poco usado (seminuevo)",
  semi_new: "Poco usado (seminuevo)",
  refurbished: "Reacondicionado (verificado)",
  reacondicionado: "Reacondicionado (verificado)",
  used: "Usado (con detalles de uso)",
  usado: "Usado (con detalles de uso)",
  for_parts: "Para repuestos",
};

function formatAttributeValue(val: unknown): string {
  if (typeof val === "boolean") return val ? "Sí" : "No";
  const str = String(val ?? "").trim();
  const key = str.toLowerCase().replace(/\s+/g, "_");
  return OPTION_DISPLAY_LABELS[key] ?? str;
}

function getProductCondition(product: ProductWithMedia): string | null {
  const attrs = product.attributes;
  if (!attrs || typeof attrs !== "object") return null;

  for (const key of ["estado", "condition", "estado_equipo", "condicion", "state"]) {
    const val = attrs[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }

  for (const val of Object.values(attrs)) {
    if (typeof val === "string") {
      const normalized = val.trim().toLowerCase().replace(/\s+/g, "_");
      if (normalized in OPTION_DISPLAY_LABELS) return val.trim();
    }
  }
  return null;
}

function parseDescriptionItems(description?: string | null): string[] {
  if (!description) return [];
  return description
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);
}

function isOrderPayableNow(order: PurchaseOrder): boolean {
  if (order.status !== "PENDING_PAYMENT" || order.payment_status !== "PENDING") {
    return false;
  }
  if (order.reservation_expires_at) {
    const expiresAt = Date.parse(order.reservation_expires_at);
    if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
      return false;
    }
  }
  return true;
}

type SortOption = "recent" | "price-asc" | "price-desc" | "name";

export function StoreCatalog({
  storeId,
  storeName,
  isLive,
  liveRequested,
  buyerAccess,
  loginUrl,
  productId,
  initialProducts,
}: StoreCatalogProps) {
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveProducts, setLiveProducts] = useState<ProductWithMedia[]>([]);
  const [allProducts, setAllProducts] = useState<ProductWithMedia[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const openedFromLink = useRef(false);
  const [selectedProduct, setSelectedProduct] = useState<ProductWithMedia | null>(null);
  const [orderQuantity, setOrderQuantity] = useState(1);
  const [customerName, setCustomerName] = useState("");
  const [customerContact, setCustomerContact] = useState("");
  const [orderNotes, setOrderNotes] = useState("");
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const submittingOrder = useRef(false);
  const [orderFeedback, setOrderFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [pendingOrder, setPendingOrder] = useState<{
    order: PurchaseOrder;
    productIds: string[];
  } | null>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [pickupDeadline, setPickupDeadline] = useState("");
  const [deliveryType, setDeliveryType] = useState<"PICKUP" | "DELIVERY">("PICKUP");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [routeData, setRouteData] = useState<SelectedRouteData | null>(null);
  const [deliveryAvailable, setDeliveryAvailable] = useState(false);

  const syncPendingOrder = useCallback(
    async (signal?: AbortSignal) => {
      if (buyerAccess !== "buyer") {
        setPendingOrder(null);
        return;
      }
      try {
        const orders = await commerceFetch<PurchaseOrder[]>("/api/orders?scope=purchases", {
          signal,
        });
        if (signal?.aborted || !Array.isArray(orders)) return;

        const activePending = orders.find(
          (o) => o.store_id === storeId && isOrderPayableNow(o)
        );

        if (!activePending) {
          setPendingOrder(null);
          return;
        }

        const productIds = (activePending.order_items ?? [])
          .map((item) => item.product_id)
          .filter((id): id is string => typeof id === "string" && id.length > 0);

        setPendingOrder({ order: activePending, productIds });
      } catch {
        // Si falla la consulta de pedidos pendientes, no bloqueamos el catálogo
      }
    },
    [storeId, buyerAccess]
  );

  useEffect(() => {
    const controller = new AbortController();
    void syncPendingOrder(controller.signal);
    return () => controller.abort();
  }, [syncPendingOrder]);

  useEffect(() => {
    const controller = new AbortController();
    setDeliveryAvailable(false);
    setDeliveryType("PICKUP");
    if (buyerAccess === "buyer") {
      commerceFetch<{ delivery_available: boolean }>(`/api/checkout?store_id=${storeId}`, {
        signal: controller.signal,
      })
        .then((data) => {
          if (!controller.signal.aborted) setDeliveryAvailable(data.delivery_available === true);
        })
        .catch(() => {});
    }
    return () => controller.abort();
  }, [storeId, buyerAccess]);

  const [storeCanSell, setStoreCanSell] = useState<boolean | null>(null);
  const [availabilityFailed, setAvailabilityFailed] = useState(false);
  const [availabilityAttempt, setAvailabilityAttempt] = useState(0);
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());

  const [sortBy, setSortBy] = useState<SortOption>("recent");
  const [categoryFilter, setCategoryFilter] = useState<string>("");
  const [conditionFilter, setConditionFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (buyerAccess !== "buyer") return;
    const controller = new AbortController();
    fetch("/api/profile/name", {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = await res.json();
        return data?.success ? data.data : null;
      })
      .then((p) => {
        if (!controller.signal.aborted && p?.full_name) setCustomerName(p.full_name);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [buyerAccess]);

  useEffect(() => {
    void loadCatalog();
  }, [storeId, isLive]);

  useEffect(() => {
    const controller = new AbortController();
    setStoreCanSell(null);
    setAvailabilityFailed(false);
    fetch(`/api/stores/${encodeURIComponent(storeId)}`, {
      cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
    })
      .then(async (response) => {
        const result = await response.json();
        const allowed = result?.data?.can_accept_orders;
        if (!response.ok || result?.success !== true || typeof allowed !== "boolean") {
          throw new Error("Disponibilidad no verificable");
        }
        if (!controller.signal.aborted) setStoreCanSell(allowed);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAvailabilityFailed(true);
      });
    return () => controller.abort();
  }, [storeId, availabilityAttempt]);

  async function loadCatalog() {
    setLoading(true);
    setError(null);

    const [liveResult, catalogResult] = await Promise.all([
      isLive ? InventoryService.getLiveProducts(storeId) : Promise.resolve({ data: [], error: null }),
      initialProducts
        ? Promise.resolve({ data: initialProducts, error: null })
        : InventoryService.getProductsByStore(storeId),
    ]);

    if (catalogResult.error) {
      setError(catalogResult.error);
    } else {
      const products = (catalogResult.data ?? []).filter(
        (product) => product.business_model === "tecnologia" && product.store_id === storeId
      );
      setAllProducts(products);
      const target = products.find((product) => product.id === productId);
      if (target && !openedFromLink.current) {
        openedFromLink.current = true;
        openProductDetail(target);
      }
    }

    setLiveError(liveResult.error);
    setLiveProducts((liveResult.data ?? []).filter((product) => product.business_model === "tecnologia"));
    setLoading(false);
  }

  const categories = useMemo(() => {
    const cats = new Set<string>();
    allProducts.forEach((p) => {
      const cat = p.attributes?.categoria;
      if (typeof cat === "string") cats.add(cat);
    });
    return Array.from(cats).sort();
  }, [allProducts]);

  const conditions = useMemo(() => {
    const set = new Set<string>();
    allProducts.forEach((p) => {
      const cond = getProductCondition(p);
      if (cond) set.add(cond);
    });
    return Array.from(set);
  }, [allProducts]);

  const filteredProducts = useMemo(() => {
    let filtered = allProducts;

    if (categoryFilter) {
      filtered = filtered.filter((p) => p.attributes?.categoria === categoryFilter);
    }

    if (conditionFilter) {
      filtered = filtered.filter((p) => getProductCondition(p) === conditionFilter);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.description && p.description.toLowerCase().includes(q))
      );
    }

    const sorted = [...filtered];
    switch (sortBy) {
      case "price-asc":
        sorted.sort((a, b) => a.price - b.price);
        break;
      case "price-desc":
        sorted.sort((a, b) => b.price - a.price);
        break;
      case "name":
        sorted.sort((a, b) => a.name.localeCompare(b.name));
        break;
      case "recent":
      default:
        sorted.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    }

    return sorted;
  }, [allProducts, categoryFilter, conditionFilter, sortBy, searchQuery]);

  function openProductDetail(product: ProductWithMedia) {
    setSelectedProduct(product);
    setOrderQuantity(1);
    setDeliveryType("PICKUP");
    setDeliveryAddress("");
    setRouteData(null);
    setOrderFeedback(null);
    setRequestKey(crypto.randomUUID());
    const twoDays = new Date(Date.now() + 48 * 60 * 60 * 1000);
    setPickupDeadline(localDateTime(twoDays));
  }

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProduct || submittingOrder.current) return;
    if (storeCanSell !== true || buyerAccess !== "buyer") {
      setOrderFeedback({ type: "error", message: "Compra no disponible" });
      return;
    }
    if (deliveryType === "PICKUP") {
      const parsed = Date.parse(pickupDeadline);
      if (!pickupDeadline || !Number.isFinite(parsed)) {
        setOrderFeedback({ type: "error", message: "Selecciona una fecha límite de recogida válida" });
        return;
      }
      if (parsed < Date.now() + 86400000 - 60000 || parsed > Date.now() + 7 * 86400000 + 60000) {
        setOrderFeedback({ type: "error", message: "La fecha límite debe estar entre 1 y 7 días desde hoy" });
        return;
      }
    }
    if (deliveryType === "DELIVERY" && !routeData) {
      setOrderFeedback({ type: "error", message: "Fija tu punto de destino en el mapa antes de continuar" });
      return;
    }
    if (!customerName.trim()) {
      setOrderFeedback({ type: "error", message: "Completa tu nombre en el perfil antes de comprar." });
      return;
    }

    submittingOrder.current = true;
    setIsSubmittingOrder(true);
    setOrderFeedback(null);

    try {
      const notes = [
        customerContact.trim() && `Teléfono: ${customerContact.trim().slice(0, 40)}`,
        orderNotes.trim().slice(0, 250),
      ]
        .filter(Boolean)
        .join(" · ");

      const order =
        deliveryType === "PICKUP"
          ? await createPickupOrder(
              storeId,
              selectedProduct.id,
              orderQuantity,
              notes,
              requestKey,
              new Date(pickupDeadline).toISOString()
            )
          : await commerceFetch<PurchaseOrder>("/api/checkout", {
              method: "POST",
              headers: { "Content-Type": "application/json", "Idempotency-Key": requestKey },
              body: JSON.stringify({
                store_id: storeId,
                delivery_type: "DELIVERY",
                delivery_address: deliveryAddress,
                dropoff_lat: routeData!.lat,
                dropoff_lng: routeData!.lng,
                route_geojson: routeData!.routeGeoJson,
                items: [{ product_id: selectedProduct.id, quantity: orderQuantity }],
                notes,
              }),
            });

      setPendingOrder({ order, productIds: [selectedProduct.id] });
      setQrModalOpen(true);
      setOrderFeedback({ type: "success", message: "Pedido registrado. Escanea el QR para pagar." });
    } catch (err) {
      setOrderFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "No se pudo crear el pedido",
      });
    } finally {
      submittingOrder.current = false;
      setIsSubmittingOrder(false);
    }
  }

  if (loading) return <SkeletonLoader variant="detail" />;
  if (error) {
    return (
      <SkeletonLoader
        variant="detail"
        isError
        message={`No pudimos cargar el catálogo de ${storeName}. Error de conexión.`}
      />
    );
  }

  const hasActiveQrForSelected =
    selectedProduct !== null &&
    pendingOrder !== null &&
    (pendingOrder.productIds.length === 0 ||
      pendingOrder.productIds.includes(selectedProduct.id));

  return (
    <ErrorBoundary>
      <div className="space-y-8">
        {pendingOrder && !qrModalOpen && (
          <div className="rounded-2xl border border-sky-200 bg-sky-50/95 p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs sm:text-sm text-sky-950">
              <span className="font-bold">Tienes un pedido pendiente de pago</span>{" "}
              <span className="text-sky-700">(#{pendingOrder.order.id.slice(0, 8)})</span>.
              Reabre tu código QR para completar la compra sin duplicar el pedido.
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setQrModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-[#0284c7] hover:bg-sky-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
              >
                Ver QR de pago activo
              </button>
              <a
                href="/mis-pedidos"
                className="px-3.5 py-2 rounded-xl border border-sky-200 bg-white hover:bg-sky-100 text-sky-800 text-xs font-semibold transition-colors"
              >
                Mis pedidos
              </a>
            </div>
          </div>
        )}

        {/* ═══════ SECCIÓN LIVE ═══════ */}
        {liveRequested && !isLive && (
          <p role="status" className="text-sm text-slate-600">
            Esta tienda no está transmitiendo ahora.
          </p>
        )}
        {isLive && liveError && (
          <p role="alert" className="text-sm text-red-600">
            No se pudieron cargar los productos fijados.
          </p>
        )}
        {isLive && !liveError && liveProducts.length === 0 && (
          <p role="status" className="text-sm text-slate-600">
            No hay productos fijados para este Live.
          </p>
        )}
        {isLive && liveProducts.length > 0 && (
          <section className="animate-fade-in">
            <div className="flex items-center gap-3 mb-5">
              <LiveBadge size="md" />
              <h2 className="text-lg font-bold text-slate-900">Productos en vivo</h2>
              <span className="text-xs text-slate-500">({liveProducts.length} disponibles)</span>
            </div>

            <div className="flex gap-4 overflow-x-auto pb-4 scrollbar-thin">
              {liveProducts.map((product) => (
                <ProductCard
                  key={`live-${product.id}`}
                  product={product}
                  isLive
                  onClick={() => openProductDetail(product)}
                />
              ))}
            </div>
          </section>
        )}

        {/* ═══════ CATÁLOGO COMPLETO ═══════ */}
        <section className="animate-slide-up">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-5">
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              Catálogo Completo
              <span className="text-xs font-medium text-slate-500 bg-white border border-slate-200 px-2.5 py-0.5 rounded-full">
                {filteredProducts.length} producto{filteredProducts.length !== 1 ? "s" : ""}
              </span>
            </h2>
          </div>

          {/* Filtros */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2.5 sm:gap-3 mb-6">
            <div className="relative col-span-2 sm:flex-1 sm:min-w-[200px]">
              <FiSearch className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar productos..."
                className="w-full rounded-xl bg-white border border-slate-200 pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 shadow-xs focus:outline-none focus:border-theme-primary focus:ring-2 focus:ring-theme-primary/20"
              />
            </div>

            {categories.length > 0 && (
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full sm:w-auto rounded-xl bg-white border border-slate-200 px-3 py-2.5 text-xs sm:text-sm text-slate-800 shadow-xs cursor-pointer truncate focus:outline-none focus:border-theme-primary"
              >
                <option value="">Categorías</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
                  </option>
                ))}
              </select>
            )}

            {conditions.length > 0 && (
              <select
                aria-label="Filtrar por estado del equipo"
                value={conditionFilter}
                onChange={(e) => setConditionFilter(e.target.value)}
                className="w-full sm:w-auto rounded-xl bg-white border border-slate-200 px-3 py-2.5 text-xs sm:text-sm text-slate-800 shadow-xs cursor-pointer truncate focus:outline-none focus:border-theme-primary"
              >
                <option value="">Estados</option>
                {conditions.map((cond) => (
                  <option key={cond} value={cond}>
                    {formatAttributeValue(cond)}
                  </option>
                ))}
              </select>
            )}

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className={`w-full sm:w-auto rounded-xl bg-white border border-slate-200 px-3 py-2.5 text-xs sm:text-sm text-slate-800 shadow-xs cursor-pointer truncate focus:outline-none focus:border-theme-primary ${
                categories.length > 0 && conditions.length > 0 ? "col-span-2 sm:col-span-1" : ""
              }`}
            >
              <option value="recent">Más recientes</option>
              <option value="price-asc">Precio: menor a mayor</option>
              <option value="price-desc">Precio: mayor a menor</option>
              <option value="name">Nombre A-Z</option>
            </select>
          </div>

          {/* Grilla */}
          {filteredProducts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 rounded-2xl bg-white/80 border border-slate-200/80 animate-fade-in">
              <FiPackage className="w-10 h-10 text-slate-300 mb-3" />
              <h3 className="text-base font-semibold text-slate-800 mb-1">
                {allProducts.length === 0 ? "Esta tienda no tiene productos aún" : "Sin resultados"}
              </h3>
              <p className="text-sm text-slate-500">
                {allProducts.length === 0 ? "El catálogo estará disponible pronto." : "Intenta con otros filtros."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  onClick={() => openProductDetail(product)}
                />
              ))}
            </div>
          )}
        </section>

        {/* ═══════ MODAL PAGO QR Y DETALLE DE PRODUCTO ═══════ */}
        {pendingOrder && qrModalOpen && (
          <PaymentQR
            order={pendingOrder.order}
            onClose={() => {
              setQrModalOpen(false);
              void syncPendingOrder();
            }}
            onPaid={() => {
              setQrModalOpen(false);
              setPendingOrder(null);
              setSelectedProduct(null);
              void loadCatalog();
            }}
          />
        )}

        {selectedProduct && (
          <ProductDetailModal
            hasActiveQr={hasActiveQrForSelected}
            onReopenQr={() => setQrModalOpen(true)}
            product={selectedProduct}
            storeName={storeName}
            onClose={() => setSelectedProduct(null)}
            orderQuantity={orderQuantity}
            setOrderQuantity={setOrderQuantity}
            customerName={customerName}
            customerContact={customerContact}
            setCustomerContact={setCustomerContact}
            orderNotes={orderNotes}
            setOrderNotes={setOrderNotes}
            onSubmitOrder={handleCreateOrder}
            isSubmitting={isSubmittingOrder}
            feedback={orderFeedback}
            storeCanSell={storeCanSell}
            buyerAccess={buyerAccess}
            loginUrl={loginUrl}
            availabilityFailed={availabilityFailed}
            retryAvailability={() => setAvailabilityAttempt((attempt) => attempt + 1)}
            pickupDeadline={pickupDeadline}
            setPickupDeadline={setPickupDeadline}
            deliveryType={deliveryType}
            setDeliveryType={setDeliveryType}
            deliveryAddress={deliveryAddress}
            setDeliveryAddress={setDeliveryAddress}
            deliveryAvailable={deliveryAvailable}
            routeData={routeData}
            setRouteData={setRouteData}
          />
        )}
      </div>
    </ErrorBoundary>
  );
}

// ─── Componente Interno: Modal Detalle y Checkout ───

interface ProductDetailModalProps {
  product: ProductWithMedia;
  storeName: string;
  hasActiveQr: boolean;
  onReopenQr: () => void;
  onClose: () => void;
  orderQuantity: number;
  setOrderQuantity: (n: number) => void;
  customerName: string;
  customerContact: string;
  setCustomerContact: (s: string) => void;
  orderNotes: string;
  setOrderNotes: (s: string) => void;
  onSubmitOrder: (e: React.FormEvent) => void;
  isSubmitting: boolean;
  feedback: { type: "success" | "error"; message: string } | null;
  storeCanSell: boolean | null;
  buyerAccess: StoreCatalogProps["buyerAccess"];
  loginUrl: string;
  availabilityFailed: boolean;
  retryAvailability: () => void;
  pickupDeadline: string;
  setPickupDeadline: (v: string) => void;
  deliveryType: "PICKUP" | "DELIVERY";
  setDeliveryType: (value: "PICKUP" | "DELIVERY") => void;
  deliveryAddress: string;
  setDeliveryAddress: (value: string) => void;
  deliveryAvailable: boolean;
  routeData: SelectedRouteData | null;
  setRouteData: (data: SelectedRouteData) => void;
}

function ProductDetailModal({
  product,
  storeName,
  hasActiveQr,
  onReopenQr,
  onClose,
  orderQuantity,
  setOrderQuantity,
  customerName,
  customerContact,
  setCustomerContact,
  orderNotes,
  setOrderNotes,
  onSubmitOrder,
  isSubmitting,
  feedback,
  storeCanSell,
  buyerAccess,
  loginUrl,
  availabilityFailed,
  retryAvailability,
  pickupDeadline,
  setPickupDeadline,
  deliveryType,
  setDeliveryType,
  deliveryAddress,
  setDeliveryAddress,
  deliveryAvailable,
  routeData,
  setRouteData,
}: ProductDetailModalProps) {
  const rawMedia = (product as any).media ?? (product as any).product_media ?? [];
  const validMedia = Array.isArray(rawMedia)
    ? [...rawMedia].sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0))
    : [];

  const [activeImageIndex, setActiveImageIndex] = useState(0);

  const { minPickupStr, maxPickupStr } = useMemo(() => {
    const now = Date.now();
    return {
      minPickupStr: localDateTime(new Date(Math.ceil((now + 86400000) / 60000) * 60000)),
      maxPickupStr: localDateTime(new Date(now + 7 * 86400000)),
    };
  }, [product.id]);

  const descriptionItems = useMemo(() => parseDescriptionItems(product.description), [product.description]);

  const activeImageUrl =
    validMedia.length > 0 && validMedia[activeImageIndex]?.url
      ? buildMediaUrl(validMedia[activeImageIndex].url)
      : undefined;

  const formattedPrice = `Bs ${new Intl.NumberFormat("es-BO", {
    minimumFractionDigits: product.price % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(product.price)}`;

  const totalOrderPrice = `Bs ${new Intl.NumberFormat("es-BO", {
    minimumFractionDigits: (product.price * orderQuantity) % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(product.price * orderQuantity)}`;

  function applyQuickDays(days: number) {
    const target = new Date(Date.now() + days * 86400000 + 60000);
    setPickupDeadline(localDateTime(target));
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={product.name}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-slate-200 rounded-3xl max-w-5xl w-full max-h-[92vh] overflow-y-auto shadow-2xl relative text-slate-900"
      >
        <div className="h-1.5 w-full bg-gradient-to-r from-theme-primary to-theme-accent sticky top-0 z-20" />

        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar detalle"
          className="absolute top-4 right-4 z-20 p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 transition-colors cursor-pointer shadow-xs"
        >
          <FiX className="w-5 h-5" />
        </button>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 p-5 sm:p-7 md:p-8">
          {/* Columna Izquierda: Galería + Especificaciones */}
          <div className="lg:col-span-5 space-y-4">
            <div className="relative aspect-square rounded-2xl overflow-hidden bg-gradient-to-br from-slate-50 via-white to-sky-50/70 border border-slate-200/80 p-4 flex items-center justify-center">
              <FallbackImage
                src={activeImageUrl}
                alt={product.name}
                fallbackName={product.name}
                className="w-full h-full object-contain"
              />
              {product.stock <= 5 && (
                <span
                  className={`absolute top-3 left-3 px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wide shadow-sm ${
                    product.stock === 0
                      ? "bg-red-50 border border-red-200 text-red-700"
                      : "bg-amber-50 border border-amber-300 text-amber-800"
                  }`}
                >
                  {product.stock === 0 ? "Agotado" : `Últimas ${product.stock} und.`}
                </span>
              )}
            </div>

            {validMedia.length > 1 && (
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {validMedia.map((m: any, idx: number) => {
                  const thumbUrl = buildMediaUrl(m.url);
                  return (
                    <button
                      key={m.id || idx}
                      type="button"
                      onClick={() => setActiveImageIndex(idx)}
                      className={`relative w-16 h-16 rounded-xl overflow-hidden bg-slate-50 border-2 p-1 transition-all shrink-0 cursor-pointer ${
                        activeImageIndex === idx
                          ? "border-theme-primary ring-2 ring-theme-primary/20 scale-105"
                          : "border-slate-200 opacity-75 hover:opacity-100"
                      }`}
                    >
                      <FallbackImage
                        src={thumbUrl}
                        alt=""
                        fallbackName={product.name}
                        className="w-full h-full object-contain"
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {product.attributes && Object.keys(product.attributes).length > 0 && (
              <div className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200/80 space-y-3">
                <span className="text-[11px] font-bold text-theme-primary uppercase tracking-wider flex items-center gap-1.5">
                  <FiPackage className="w-3.5 h-3.5" />
                  Especificaciones técnicas
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  {Object.entries(product.attributes).map(([k, v]) => (
                    <div
                      key={k}
                      className="rounded-xl bg-white border border-slate-200/70 px-3 py-2 flex flex-col"
                    >
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        {k.replace(/_/g, " ")}
                      </span>
                      <span className="text-xs text-slate-800 font-semibold mt-0.5">
                        {formatAttributeValue(v)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Columna Derecha: Info + Descripción + Checkout */}
          <div className="lg:col-span-7 flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 pr-8">
                <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-sky-50 border border-sky-200 text-sky-700">
                  {storeName}
                </span>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                    product.stock === 0
                      ? "bg-red-50 border-red-200 text-red-700"
                      : product.stock <= 5
                        ? "bg-amber-50 border-amber-200 text-amber-800"
                        : "bg-emerald-50 border-emerald-200 text-emerald-700"
                  }`}
                >
                  {product.stock === 0
                    ? "Sin stock"
                    : product.stock <= 5
                      ? `Solo ${product.stock} disponibles`
                      : `${product.stock} en stock`}
                </span>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 border border-slate-200 text-slate-700 inline-flex items-center gap-1">
                  <FiShield className="w-3 h-3 text-theme-primary" /> Compra protegida Escrow
                </span>
              </div>

              <div>
                <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 leading-tight">
                  {product.name}
                </h2>
                <div className="mt-3 flex items-baseline gap-3">
                  <span className="text-3xl font-extrabold text-theme-primary tracking-tight">
                    {formattedPrice}
                  </span>
                  <span className="text-xs text-slate-500">Pago seguro vía QR</span>
                </div>
              </div>

              {descriptionItems.length > 0 && (
                <div className="rounded-2xl bg-slate-50/80 border border-slate-200/80 p-4 space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                    Características destacadas
                  </span>
                  {descriptionItems.length > 1 ? (
                    <ul className="space-y-1.5 text-sm text-slate-700">
                      {descriptionItems.map((line, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                          <span className="mt-2 w-1.5 h-1.5 rounded-full bg-[#38bdf8] shrink-0" />
                          <span className="leading-relaxed">{line}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-slate-700 leading-relaxed">{descriptionItems[0]}</p>
                  )}
                </div>
              )}
            </div>

            <form
              onSubmit={onSubmitOrder}
              className="rounded-2xl bg-slate-50/90 border border-slate-200 p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                  <FiShoppingBag className="w-4 h-4 text-theme-primary" />
                  {hasActiveQr ? "Pedido pendiente de pago" : "Configurar pedido"}
                </span>
                {!hasActiveQr && storeCanSell === true && buyerAccess === "buyer" && (
                  <span className="text-xs text-slate-500">
                    Total: <strong className="text-theme-primary text-sm">{totalOrderPrice}</strong>
                  </span>
                )}
              </div>

              {!hasActiveQr && feedback && (
                <div
                  className={`p-3 rounded-xl text-xs font-medium border ${
                    feedback.type === "success"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : "bg-red-50 border-red-200 text-red-700"
                  }`}
                >
                  {feedback.message}
                </div>
              )}

              {!hasActiveQr && storeCanSell === true && buyerAccess === "buyer" && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDeliveryType("PICKUP")}
                      className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                        deliveryType === "PICKUP"
                          ? "bg-sky-50 border-theme-primary text-theme-primary shadow-xs"
                          : "bg-white border-slate-200 text-slate-600 hover:border-slate-300"
                      }`}
                    >
                      <FiMapPin className="w-4 h-4" />
                      <span>Recoger en tienda</span>
                    </button>

                    <button
                      type="button"
                      disabled={!deliveryAvailable}
                      onClick={() => setDeliveryType("DELIVERY")}
                      className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                        !deliveryAvailable
                          ? "bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed"
                          : deliveryType === "DELIVERY"
                            ? "bg-sky-50 border-theme-primary text-theme-primary shadow-xs cursor-pointer"
                            : "bg-white border-slate-200 text-slate-600 hover:border-slate-300 cursor-pointer"
                      }`}
                    >
                      <FiTruck className="w-4 h-4" />
                      <span>{deliveryAvailable ? "Envío a domicilio" : "Envío no disp."}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-xl bg-white border border-slate-200 px-3 py-2 flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-500 uppercase">Cantidad</span>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setOrderQuantity(Math.max(1, orderQuantity - 1))}
                          disabled={orderQuantity <= 1 || product.stock === 0}
                          className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 flex items-center justify-center font-bold cursor-pointer disabled:opacity-40"
                        >
                          -
                        </button>
                        <span className="text-sm font-bold text-slate-900 min-w-[20px] text-center">
                          {orderQuantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => setOrderQuantity(Math.min(product.stock, orderQuantity + 1))}
                          disabled={orderQuantity >= product.stock || product.stock === 0}
                          className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 flex items-center justify-center font-bold cursor-pointer disabled:opacity-40"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div className="relative">
                      <FiPhone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        placeholder="Teléfono (opcional)"
                        value={customerContact}
                        onChange={(e) => setCustomerContact(e.target.value)}
                        className="w-full h-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-theme-primary focus:ring-2 focus:ring-theme-primary/15"
                      />
                    </div>
                  </div>

                  <div className="relative">
                    <FiUser className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      readOnly
                      placeholder="Nombre registrado en tu perfil"
                      value={customerName}
                      className="w-full bg-slate-100/80 border border-slate-200 rounded-xl pl-9 pr-4 py-2 text-xs text-slate-700 font-medium focus:outline-none"
                    />
                  </div>

                  {deliveryType === "DELIVERY" ? (
                    <div className="space-y-2.5">
                      <DeliveryRoutePicker value={routeData} onChange={setRouteData} />
                      <label className="block text-xs font-medium text-slate-600">
                        Referencia del domicilio (color de puerta, timbre, piso)
                        <input
                          type="text"
                          required
                          minLength={5}
                          maxLength={500}
                          value={deliveryAddress}
                          onChange={(event) => setDeliveryAddress(event.target.value)}
                          placeholder="Ej: Casa portón negro frente a la plaza, timbre 2"
                          className="mt-1 block w-full rounded-xl bg-white border border-slate-200 text-slate-900 placeholder:text-slate-400 p-2.5 text-xs focus:outline-none focus:border-theme-primary focus:ring-2 focus:ring-theme-primary/15"
                        />
                      </label>
                    </div>
                  ) : (
                    <div className="space-y-2.5 rounded-xl bg-white border border-slate-200 p-3.5">
                      <label
                        htmlFor="pickupDeadline"
                        className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                      >
                        <FiCalendar className="w-3.5 h-3.5 text-theme-primary" />
                        <span>Fecha límite de recogida (1 a 7 días)</span>
                      </label>

                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { label: "Mañana (24h)", days: 1 },
                          { label: "2 días", days: 2 },
                          { label: "4 días", days: 4 },
                          { label: "7 días", days: 7 },
                        ].map((preset) => (
                          <button
                            key={preset.days}
                            type="button"
                            onClick={() => applyQuickDays(preset.days)}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-50 hover:bg-sky-50 border border-slate-200 hover:border-theme-primary text-slate-700 hover:text-theme-primary transition-colors cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>

                      <input
                        id="pickupDeadline"
                        type="datetime-local"
                        required
                        value={pickupDeadline}
                        min={minPickupStr}
                        max={maxPickupStr}
                        style={{ colorScheme: "light" }}
                        onChange={(e) => setPickupDeadline(e.target.value)}
                        className="w-full rounded-xl bg-slate-50 border border-slate-200 text-slate-900 p-2.5 text-xs focus:outline-none focus:bg-white focus:border-theme-primary cursor-pointer"
                      />
                    </div>
                  )}
                </>
              )}

              {!hasActiveQr && storeCanSell !== true && (
                <div
                  className="space-y-2 rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800"
                  role="status"
                >
                  <p>
                    {availabilityFailed
                      ? "No pudimos verificar si la tienda acepta compras."
                      : storeCanSell === false
                        ? "Solo catálogo. Esta tienda no tiene un plan de ventas activo."
                        : "Comprobando disponibilidad de compras…"}
                  </p>
                  {availabilityFailed && (
                    <button type="button" className="underline font-semibold cursor-pointer" onClick={retryAvailability}>
                      Reintentar
                    </button>
                  )}
                </div>
              )}

              {!hasActiveQr && buyerAccess === "owner" && (
                <a className="block text-xs font-semibold text-theme-primary underline" href="/planes">
                  Gestionar plan de la tienda
                </a>
              )}
              {!hasActiveQr && storeCanSell === true && buyerAccess === "guest" && (
                <a
                  className="block w-full py-2.5 text-center rounded-xl bg-sky-50 border border-sky-200 text-xs font-bold text-theme-primary hover:bg-sky-100 transition-colors"
                  href={loginUrl}
                >
                  Iniciar sesión para comprar
                </a>
              )}
              {!hasActiveQr && storeCanSell === true && buyerAccess === "restricted" && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                  Tu cuenta no puede crear pedidos.
                </p>
              )}

              {hasActiveQr ? (
                <button
                  type="button"
                  onClick={onReopenQr}
                  className="w-full py-3 rounded-xl bg-[#0284c7] hover:bg-sky-700 text-white font-bold text-sm shadow-md shadow-sky-500/20 transition-all cursor-pointer flex items-center justify-center gap-2"
                >
                  <FiCheck className="w-4 h-4" />
                  <span>Ver QR de pago activo</span>
                </button>
              ) : storeCanSell === true && buyerAccess === "buyer" ? (
                <button
                  type="submit"
                  disabled={isSubmitting || product.stock === 0 || storeCanSell !== true}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-[#0284c7] to-sky-500 text-white font-bold text-sm shadow-md shadow-sky-500/20 hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {isSubmitting ? (
                    "Procesando pedido..."
                  ) : product.stock === 0 ? (
                    "Producto Agotado"
                  ) : (
                    <>
                      <FiCheck className="w-4 h-4" />
                      <span>Crear pedido y pagar ({totalOrderPrice})</span>
                    </>
                  )}
                </button>
              ) : null}
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Componente Interno: Tarjeta de Producto ───

interface ProductCardProps {
  product: ProductWithMedia;
  isLive?: boolean;
  onClick?: () => void;
  href?: string;
}

export function ProductCard({ product, isLive = false, onClick, href }: ProductCardProps) {
  const rawList = (product as any).media ?? (product as any).product_media ?? [];
  const sortedMedia = Array.isArray(rawList)
    ? [...rawList].sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0))
    : [];

  const imageUrl = sortedMedia.length > 0 && sortedMedia[0].url ? buildMediaUrl(sortedMedia[0].url) : undefined;
  const descItems = parseDescriptionItems(product.description);

  const formattedPrice = `Bs ${new Intl.NumberFormat("es-BO", {
    minimumFractionDigits: product.price % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(product.price)}`;

  const Card = href ? "a" : "button";
  return (
    <Card
      href={href}
      type={href ? undefined : "button"}
      onClick={onClick}
      className={`group relative flex flex-col overflow-hidden rounded-2xl border text-left no-underline transition-all duration-300 cursor-pointer bg-white ${
        isLive
          ? "border-red-200 hover:border-red-400 shadow-md shadow-red-500/5 min-w-[230px]"
          : "border-slate-200/90 hover:border-theme-primary/60 hover:-translate-y-1 shadow-sm hover:shadow-xl hover:shadow-sky-900/5"
      }`}
    >
      <div className="relative h-44 overflow-hidden bg-gradient-to-br from-slate-50 to-sky-50/40 border-b border-slate-100 p-3">
        <FallbackImage
          src={imageUrl}
          alt={product.name}
          fallbackName={product.name}
          className="w-full h-full object-contain transition-all duration-500 group-hover:scale-105 group-hover:drop-shadow-[-8px_10px_14px_rgba(15,23,42,0.40)]"
        />

        {isLive && (
          <div className="absolute top-2.5 left-2.5">
            <span className="px-2.5 py-0.5 rounded-full bg-red-50/95 border border-red-200 text-[10px] font-bold text-red-600 uppercase tracking-wider shadow-xs">
              En vivo
            </span>
          </div>
        )}
        {product.stock <= 5 && product.stock > 0 && (
          <div className="absolute bottom-2.5 right-2.5">
            <span className="px-2.5 py-0.5 rounded-full bg-amber-50/95 border border-amber-300 text-[10px] font-bold text-amber-800 uppercase shadow-xs">
              Últimas {product.stock} und.
            </span>
          </div>
        )}
        {product.stock === 0 && (
          <div className="absolute inset-0 bg-white/75 backdrop-blur-[1px] flex items-center justify-center">
            <span className="px-3 py-1 rounded-full bg-red-600 text-white font-bold text-xs uppercase tracking-wider shadow-sm">
              Agotado
            </span>
          </div>
        )}
      </div>

      <div className="flex-1 p-4 space-y-2">
        <h4 className="text-sm font-bold text-slate-900 line-clamp-2 group-hover:text-theme-primary transition-colors">
          {product.name}
        </h4>
        {descItems.length > 1 ? (
          <ul className="space-y-1 text-xs text-slate-500">
            {descItems.slice(0, 2).map((line, i) => (
              <li key={i} className="flex items-start gap-1.5">
                <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#38bdf8] shrink-0" />
                <span className="line-clamp-1">{line}</span>
              </li>
            ))}
          </ul>
        ) : descItems.length === 1 ? (
          <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">{descItems[0]}</p>
        ) : null}
      </div>

      <div className="px-4 pb-4 pt-2 border-t border-slate-100 flex items-center justify-between">
        <span className="text-base font-extrabold text-theme-primary">{formattedPrice}</span>
        <span className="text-[11px] text-theme-primary font-semibold group-hover:underline">
          Ver detalles →
        </span>
      </div>
    </Card>
  );
}