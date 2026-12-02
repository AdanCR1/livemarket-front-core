import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  FiMenu,
  FiX,
  FiCheckCircle,
  FiAlertTriangle,
  FiXCircle,
  FiUsers,
  FiClipboard,
} from "react-icons/fi";
import { ThemeProvider } from "./ThemeProvider";
import { PanelOverview } from "./PanelOverview";
import { ProductList } from "./ProductList";
import { ProductForm } from "./ProductForm";
import { LiveManager } from "./LiveManager";
import { getPanelTheme } from "../../lib/panel-themes";
import { StoreService, InventoryService, MediaService } from "../../lib/types/services";
import { OrderManager } from "./OrderManager";
import { DriverManager } from "./DriverManager";
import { AccountSettings } from "../account/AccountSettings";
import type {
  ProductWithMedia,
  CreateProductPayload,
  MediaSlotInput,
} from "../../lib/types/types";

export interface PanelShellProps {
  storeId: string;
  storeName: string;
  niche: string;
  initialIsLive?: boolean;
  initialLiveError?: string | null;
  userEmail?: string;
}

type PanelSection =
  | "overview"
  | "products"
  | "product-form"
  | "live"
  | "orders"
  | "drivers"
  | "settings";

interface FeedbackNotice {
  type: "success" | "error" | "warning";
  title: string;
  message: string;
}

export function PanelShell({
  storeId,
  storeName,
  niche,
  initialIsLive = false,
  initialLiveError = null,
  userEmail,
}: PanelShellProps) {
  const theme = getPanelTheme(niche);
  const NicheIcon = theme.icon;

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeSection, setActiveSection] = useState<PanelSection>("overview");
  const [products, setProducts] = useState<ProductWithMedia[]>([]);
  const [pinnedProducts, setPinnedProducts] = useState<ProductWithMedia[]>([]);
  const [editingProduct, setEditingProduct] = useState<ProductWithMedia | null>(null);
  const [isLive, setIsLive] = useState(initialIsLive);
  const [liveBusy, setLiveBusy] = useState(false);
  const [liveError, setLiveError] = useState(
    initialLiveError ? "No se pudo consultar el estado de transmisión. Actualiza el panel." : null
  );
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<FeedbackNotice | null>(null);
  const [productToDelete, setProductToDelete] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" ? window.innerWidth <= 1024 : false
  );

  async function toggleLive(next: boolean) {
    if (liveBusy) return;
    setLiveBusy(true);
    setLiveError(null);
    try {
      const result = await StoreService.setLive(next);
      if (result.data?.profile_id === storeId && result.data.is_live === next) {
        setIsLive(next);
      } else {
        setLiveError("No se confirmó el cambio. Actualiza el panel para consultar el estado guardado.");
      }
    } finally {
      setLiveBusy(false);
    }
  }

  useEffect(() => {
    void loadStoreData();
  }, [storeId]);

  useEffect(() => {
    setSidebarOpen(false);
  }, [activeSection]);

  useEffect(() => {
    function handleResize() {
      const mobile = window.innerWidth <= 1024;
      setIsMobile(mobile);
      if (!mobile) setSidebarOpen(false);
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (!sidebarOpen && !productToDelete) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSidebarOpen(false);
        setProductToDelete(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sidebarOpen, productToDelete]);

  useEffect(() => {
    if (!feedback || feedback.type === "error") return;
    const timer = setTimeout(() => setFeedback(null), 5000);
    return () => clearTimeout(timer);
  }, [feedback]);

  async function loadStoreData() {
    setLoading(true);
    const [catalogRes, liveRes] = await Promise.all([
      InventoryService.getProductsByStore(storeId),
      InventoryService.getLiveProducts(storeId),
    ]);

    if (catalogRes.error) {
      setFeedback({
        type: "error",
        title: "Error al cargar inventario",
        message: catalogRes.error,
      });
    } else {
      setProducts(catalogRes.data ?? []);
    }

    setPreviewError(liveRes.error);
    if (liveRes.error) {
      console.warn(`[PanelShell] Transmisión no disponible: ${liveRes.error}`);
      setPinnedProducts([]);
    } else {
      setPinnedProducts(liveRes.data ?? []);
    }

    setLoading(false);
  }

  async function handleSaveProduct(
    payload: CreateProductPayload,
    mediaSlots: MediaSlotInput[]
  ) {
    let targetProduct: ProductWithMedia | null = null;
    let mediaWarning: string | null = null;
    const isEditing = !!editingProduct;

    if (editingProduct) {
      const res = await InventoryService.updateProduct(storeId, editingProduct.id, payload);
      if (res.error || !res.data) {
        setFeedback({
          type: "error",
          title: "No se pudo actualizar el producto",
          message: res.error ?? "Error desconocido en el servicio de catálogo.",
        });
        throw new Error(res.error ?? "No se pudo actualizar el producto");
      }
      targetProduct = { ...editingProduct, ...res.data };
    } else {
      const res = await InventoryService.createProduct(payload);
      if (res.error || !res.data) {
        setFeedback({
          type: "error",
          title: "Error al crear el producto",
          message: res.error ?? "El servicio de catálogo rechazó la solicitud.",
        });
        throw new Error(res.error ?? "Error al crear el producto");
      }
      targetProduct = res.data;
    }

    if (mediaSlots.length > 0 && targetProduct) {
      const mediaRows: Array<{ order: number; url: string; media_type: "image" | "video" }> = [];

      for (const slot of mediaSlots) {
        if (slot.file) {
          const uploadRes = await MediaService.uploadProductFile(slot.file);
          if (uploadRes.error || !uploadRes.data) {
            mediaWarning =
              uploadRes.error ?? `No se pudo subir la imagen de la posición ${slot.order + 1}.`;
            continue;
          }
          mediaRows.push({
            order: slot.order,
            url: uploadRes.data.relative_url,
            media_type: uploadRes.data.media_type,
          });
        } else if (slot.existingUrl) {
          mediaRows.push({
            order: slot.order,
            url: slot.existingUrl,
            media_type: "image",
          });
        }
      }

      if (mediaRows.length > 0) {
        const attachRes = await InventoryService.attachProductMedia(targetProduct.id, mediaRows);
        if (!attachRes.error && attachRes.data) {
          targetProduct = {
            ...targetProduct,
            media: attachRes.data as any[],
          };
        } else if (attachRes.error) {
          mediaWarning = attachRes.error;
        }
      }
    }

    if (isEditing) {
      const finalProduct = targetProduct!;
      setProducts((prev) => prev.map((p) => (p.id === finalProduct.id ? finalProduct : p)));
    } else {
      setProducts((prev) => [targetProduct!, ...prev]);
    }

    if (mediaWarning) {
      setFeedback({
        type: "warning",
        title: isEditing
          ? "Producto actualizado (imágenes pendientes)"
          : "Producto creado (imágenes pendientes)",
        message: `"${targetProduct!.name}" se guardó, pero la carga de imágenes reportó: ${mediaWarning}`,
      });
    } else {
      setFeedback({
        type: "success",
        title: isEditing ? "Producto actualizado" : "Producto publicado con éxito",
        message: `"${targetProduct!.name}" se ${isEditing ? "actualizó" : "publicó"} correctamente.`,
      });
    }

    setEditingProduct(null);
    setActiveSection("products");
  }

  async function confirmDeleteProduct() {
    if (!productToDelete) return;
    const targetId = productToDelete;
    setProductToDelete(null);

    const res = await InventoryService.deleteProduct(storeId, targetId);
    if (res.error) {
      setFeedback({
        type: "error",
        title: "No se pudo eliminar el producto",
        message: res.error,
      });
      return;
    }

    setProducts((prev) => prev.filter((p) => p.id !== targetId));
    setPinnedProducts((prev) => prev.filter((p) => p.id !== targetId));
    setFeedback({
      type: "success",
      title: "Producto eliminado",
      message: "El producto fue removido del inventario.",
    });
  }

  async function handleTogglePinProduct(product: ProductWithMedia) {
    const exists = pinnedProducts.some((p) => p.id === product.id);
    const res = await InventoryService.togglePinLiveProduct(storeId, product.id, !exists);

    if (res.error) {
      setFeedback({
        type: "error",
        title: "Error al actualizar producto en vivo",
        message: res.error,
      });
      return;
    }

    if (exists) {
      setPinnedProducts((prev) => prev.filter((p) => p.id !== product.id));
      setFeedback({
        type: "success",
        title: "Producto desanclado",
        message: `"${product.name}" se quitó de la transmisión en vivo.`,
      });
    } else {
      setPinnedProducts((prev) => [...prev, product]);
      setFeedback({
        type: "success",
        title: "Producto fijado en la transmisión",
        message: `"${product.name}" ahora aparece destacado en tu transmisión.`,
      });
    }
  }

  async function handleLogout() {
    await fetch("/api/session", { method: "DELETE" });
    window.location.href = "/login";
  }

  const navItems: { id: PanelSection; label: string; icon: any }[] = [
    { id: "overview", label: "Resumen", icon: theme.icons.dashboard },
    { id: "products", label: "Productos", icon: theme.icons.products },
    { id: "orders", label: "Pedidos", icon: FiClipboard },
    { id: "drivers", label: "Repartidores", icon: FiUsers },
    { id: "live", label: "En Vivo", icon: theme.icons.live },
    { id: "settings", label: "Perfil y Cuenta", icon: theme.icons.settings },
  ];

  const sectionLabels: Record<PanelSection, string> = {
    overview: "Resumen general",
    products: "Mis Productos",
    "product-form": editingProduct ? "Editar producto" : "Nuevo producto",
    orders: "Gestión de Pedidos",
    drivers: "Flota de Repartidores",
    live: "Transmisión en vivo",
    settings: "Perfil y cuenta comercial",
  };

  return (
    <ThemeProvider niche={niche}>
      {/* Contenedor fijo al viewport: header y sidebar permanecen quietos; solo <main> hace scroll */}
      <div className="h-screen h-dvh overflow-hidden flex flex-col">
        {/* Header fijo superior */}
        <header className="panel-header h-16 shrink-0 px-3 sm:px-4 lg:px-6 z-30 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() =>
                isMobile ? setSidebarOpen(!sidebarOpen) : setSidebarCollapsed(!sidebarCollapsed)
              }
              aria-label="Alternar menú lateral"
              className="p-2 rounded-lg border border-[var(--panel-border)] hover:border-[var(--panel-primary)] text-[var(--panel-muted)] hover:text-[var(--panel-text)] transition-colors shrink-0 cursor-pointer"
            >
              {sidebarOpen ? <FiX className="w-5 h-5" /> : <FiMenu className="w-5 h-5" />}
            </button>

            <a
              href={`/${niche}/${storeId}`}
              target="_blank"
              rel="noreferrer"
              title="Abrir tienda en una pestaña nueva"
              className="flex items-center gap-2.5 p-1.5 -ml-1 rounded-xl hover:bg-slate-100/80 active:scale-95 transition-all cursor-pointer group min-w-0"
            >
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 group-hover:ring-2 ring-[var(--panel-primary)] transition-all"
                style={{
                  background: `linear-gradient(135deg, ${theme.primaryColor}20, ${theme.accentColor}15)`,
                  color: theme.primaryColor,
                }}
              >
                <NicheIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm sm:text-base panel-font-display tracking-tight store-name truncate max-w-[130px] sm:max-w-[200px] lg:max-w-none text-[var(--panel-text)] group-hover:text-[var(--panel-primary)] transition-colors">
                    {storeName}
                  </span>
                  <span
                    className="hidden sm:inline-flex items-center gap-1.5 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: `${theme.primaryColor}18`,
                      color: theme.primaryColor,
                    }}
                  >
                    <NicheIcon className="w-3 h-3" />
                    {theme.label}
                  </span>
                  <theme.icons.external className="w-3.5 h-3.5 text-[var(--panel-muted)] group-hover:text-[var(--panel-primary)] sm:hidden shrink-0" />
                </div>
              </div>
            </a>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 header-actions shrink-0">
            <button
              type="button"
              onClick={() => setActiveSection("live")}
              title={isLive ? "Transmisión activa" : "Transmisión inactiva"}
              className={`live-indicator ${isLive ? "live" : ""}`}
            >
              <span className="live-dot" />
              <span>{isLive ? "EN VIVO" : "INACTIVO"}</span>
            </button>

            <a
              href={`/${niche}/${storeId}`}
              target="_blank"
              rel="noreferrer"
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--panel-border)] bg-white hover:bg-sky-50 text-xs font-medium text-[var(--panel-muted)] hover:text-[var(--panel-primary)] hover:border-[var(--panel-primary)] transition-colors view-store-link"
            >
              <span>Ver tienda</span>
              <theme.icons.external className="w-3.5 h-3.5" />
            </a>

            <div className="flex items-center gap-1.5 pl-2 border-l border-[var(--panel-border)]">
              <button
                type="button"
                onClick={() => {
                  setEditingProduct(null);
                  setActiveSection("settings");
                }}
                title="Ir a mi perfil y cuenta"
                aria-label="Ir a mi perfil y cuenta"
                className={`flex items-center gap-2 px-2 py-1.5 rounded-xl transition-colors cursor-pointer ${activeSection === "settings"
                  ? "bg-sky-50 text-[var(--panel-primary)] ring-1 ring-sky-200"
                  : "hover:bg-slate-100/90 text-[var(--panel-muted)] hover:text-[var(--panel-text)]"
                  }`}
              >
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0"
                  style={{
                    background: `linear-gradient(135deg, ${theme.primaryColor}25, ${theme.accentColor}20)`,
                    color: theme.primaryColor,
                  }}
                >
                  <theme.icons.user className="w-4 h-4" />
                </div>
                <span className="hidden lg:inline text-xs font-semibold max-w-[140px] truncate user-email">
                  {userEmail ?? "Mi perfil"}
                </span>
              </button>

              <button
                type="button"
                onClick={handleLogout}
                title="Cerrar sesión"
                aria-label="Cerrar sesión"
                className="p-2 rounded-lg text-[var(--panel-muted)] hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
              >
                <theme.icons.logout className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Cuerpo inferior: Sidebar fijo + Main con scroll independiente */}
        <div className="flex-1 flex min-h-0 relative overflow-hidden">
          {sidebarOpen && (
            <div
              className="fixed inset-0 top-16 bg-slate-900/45 backdrop-blur-[1px] z-30 lg:hidden"
              onClick={() => setSidebarOpen(false)}
              aria-hidden="true"
            />
          )}

          <aside
            className={`panel-sidebar shrink-0 h-full overflow-y-auto border-r border-[var(--panel-border)] bg-[var(--panel-surface)] flex flex-col justify-between transition-[width,transform] duration-200 ${sidebarCollapsed && !isMobile
              ? "collapsed"
              : "w-[var(--panel-sidebar-width)]"
              } ${sidebarOpen ? "mobile-open" : ""}`}
          >
            <nav className="p-3 space-y-1" aria-label="Navegación del panel">
              {navItems.map((item) => {
                const NavIcon = item.icon;
                const isActive =
                  activeSection === item.id ||
                  (activeSection === "product-form" && item.id === "products");
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setEditingProduct(null);
                      setActiveSection(item.id);
                    }}
                    title={sidebarCollapsed && !isMobile ? item.label : undefined}
                    className={`panel-nav-item ${isActive ? "active" : ""}`}
                  >
                    <NavIcon className="nav-icon w-5 h-5" />
                    <span className="sidebar-label">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {(!sidebarCollapsed || isMobile) && (
              <div className="p-4 mx-3 mt-3 mb-[80px] md:mb-3 rounded-xl bg-slate-50/90 border border-slate-200/80 text-xs space-y-1.5 sidebar-badge">
                <div
                  className="font-bold flex items-center gap-2"
                  style={{ color: theme.primaryColor }}
                >
                  <NicheIcon className="w-4 h-4 shrink-0" />
                  <span>Panel {theme.label}</span>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  {theme.illustrationLabel}
                </p>
              </div>
            )}

          </aside>

          <main className="flex-1 min-w-0 h-full overflow-y-auto p-4 md:p-6 lg:p-8 panel-main">
            <div className="max-w-6xl mx-auto pb-8">
              <nav
                aria-label="Ruta actual"
                className="flex items-center gap-2 text-xs text-[var(--panel-muted)] mb-5 breadcrumbs"
              >
                <span>Panel Comercial</span>
                <span>/</span>
                <span>{theme.label}</span>
                <span>/</span>
                <span style={{ color: theme.primaryColor }} className="font-semibold">
                  {sectionLabels[activeSection]}
                </span>
              </nav>

              {loading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 metric-grid">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="panel-card h-28 skeleton-shimmer border border-[var(--panel-border)]"
                    />
                  ))}
                </div>
              ) : (
                <>
                  {activeSection === "overview" && (
                    <PanelOverview
                      niche={niche}
                      storeName={storeName}
                      products={products}
                      onNavigateProducts={() => setActiveSection("products")}
                      onNavigateNewProduct={() => {
                        setEditingProduct(null);
                        setActiveSection("product-form");
                      }}
                    />
                  )}

                  {activeSection === "products" && (
                    <ProductList
                      products={products}
                      niche={niche}
                      onAddClick={() => {
                        setEditingProduct(null);
                        setActiveSection("product-form");
                      }}
                      onEditClick={(product) => {
                        setEditingProduct(product);
                        setActiveSection("product-form");
                      }}
                      onDeleteClick={(productId) => setProductToDelete(productId)}
                    />
                  )}

                  {activeSection === "orders" && <OrderManager />}

                  {activeSection === "drivers" && <DriverManager />}

                  {activeSection === "product-form" && (
                    <ProductForm
                      storeId={storeId}
                      niche={niche}
                      initialProduct={editingProduct}
                      onCancel={() => {
                        setEditingProduct(null);
                        setActiveSection("products");
                      }}
                      onSubmit={handleSaveProduct}
                    />
                  )}

                  {activeSection === "live" && (
                    <LiveManager
                      niche={niche}
                      storeName={storeName}
                      isLive={isLive}
                      allProducts={products}
                      pinnedProducts={pinnedProducts}
                      onToggleLive={toggleLive}
                      storeId={storeId}
                      liveBusy={liveBusy || Boolean(initialLiveError)}
                      liveError={liveError}
                      previewError={previewError}
                      previewLoading={loading}
                      onTogglePinProduct={handleTogglePinProduct}
                    />
                  )}

                  {activeSection === "settings" && <AccountSettings variant="merchant" />}
                </>
              )}
            </div>
          </main>
        </div>
      </div>

      {/* Notificación flotante en modo claro */}
      {feedback &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed bottom-4 right-4 z-[9998] max-w-md w-[calc(100%-2rem)] animate-slide-up">
            <div
              role="status"
              className={`p-4 rounded-2xl border shadow-xl backdrop-blur-md flex items-start gap-3 ${feedback.type === "success"
                ? "bg-emerald-50/95 border-emerald-200 text-emerald-900"
                : feedback.type === "warning"
                  ? "bg-amber-50/95 border-amber-200 text-amber-900"
                  : "bg-red-50/95 border-red-200 text-red-900"
                }`}
            >
              <div className="mt-0.5 shrink-0">
                {feedback.type === "success" && (
                  <FiCheckCircle className="w-5 h-5 text-emerald-600" />
                )}
                {feedback.type === "warning" && (
                  <FiAlertTriangle className="w-5 h-5 text-amber-600" />
                )}
                {feedback.type === "error" && <FiXCircle className="w-5 h-5 text-red-600" />}
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="text-sm font-bold">{feedback.title}</h4>
                <p className="text-xs opacity-90 mt-0.5 leading-relaxed break-words">
                  {feedback.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                aria-label="Cerrar notificación"
                className="p-1 rounded-lg hover:bg-black/5 transition-colors cursor-pointer"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>
          </div>,
          document.body
        )}

      {/* Modal de confirmación de borrado (centrado con createPortal) */}
      {productToDelete &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirmar eliminación de producto"
            onClick={() => setProductToDelete(null)}
            className="fixed inset-0 z-[9999] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl max-w-sm w-full p-6 space-y-4 border border-slate-200 shadow-2xl text-slate-900"
            >
              <div className="flex items-center gap-3 text-red-600">
                <span className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                  <FiAlertTriangle className="w-5 h-5" />
                </span>
                <h3 className="text-base font-bold text-slate-900">¿Eliminar este producto?</h3>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Esta acción eliminará el producto de tu catálogo de forma permanente.
              </p>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setProductToDelete(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={confirmDeleteProduct}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-xs cursor-pointer"
                >
                  Sí, eliminar
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </ThemeProvider>
  );
}