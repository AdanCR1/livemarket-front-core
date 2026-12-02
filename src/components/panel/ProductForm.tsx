import { useState, useEffect, useMemo, type FormEvent } from "react";
import { getPanelTheme } from "../../lib/panel-themes";
import { getFieldsForNiche, type DynamicFieldConfig } from "../../lib/schemas";
import { buildMediaUrl } from "../../lib/constants";
import type { ProductWithMedia, CreateProductPayload, MediaSlotInput } from "../../lib/types/types";

interface ProductFormProps {
  storeId: string;
  niche: string;
  initialProduct?: ProductWithMedia | null;
  onCancel: () => void;
  onSubmit: (payload: CreateProductPayload, mediaSlots: MediaSlotInput[]) => Promise<void>;
}

const SLOT_LABELS = [
  "Imagen principal (Obligatoria)",
  "Segunda imagen (Opcional)",
  "Tercera imagen (Opcional)",
];

/** Etiquetas amigables en español sin alterar el valor interno validado por MS2 */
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

function formatOptionLabel(opt: string): string {
  const key = opt.trim().toLowerCase().replace(/\s+/g, "_");
  return OPTION_DISPLAY_LABELS[key] ?? opt;
}

function extractProductMedia(product?: ProductWithMedia | null): Array<{ url: string; order: number }> {
  const raw = (product as any)?.media ?? (product as any)?.product_media ?? [];
  if (!Array.isArray(raw)) return [];

  const sorted = [...raw]
    .filter((m: any) => typeof m?.url === "string" && m.url.trim().length > 0)
    .sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0));

  const usedOrders = new Set<number>();
  return sorted.slice(0, 3).map((m: any, idx: number) => {
    const candidate = typeof m.order === "number" && m.order >= 0 && m.order <= 2 ? m.order : idx;
    const order = usedOrders.has(candidate)
      ? [0, 1, 2].find((n) => !usedOrders.has(n)) ?? idx
      : candidate;
    usedOrders.add(order);
    return { url: m.url, order };
  });
}

export function ProductForm({
  storeId,
  niche,
  initialProduct,
  onCancel,
  onSubmit,
}: ProductFormProps) {
  const theme = getPanelTheme(niche);
  const dynamicFields: DynamicFieldConfig[] = getFieldsForNiche(niche);
  const existingMedia = useMemo(() => extractProductMedia(initialProduct), [initialProduct]);

  const [name, setName] = useState(initialProduct?.name ?? "");
  const [description, setDescription] = useState(initialProduct?.description ?? "");
  const [price, setPrice] = useState(
    initialProduct?.price !== undefined ? String(initialProduct.price) : ""
  );
  const [stock, setStock] = useState(
    initialProduct?.stock !== undefined ? String(initialProduct.stock) : ""
  );
  const [attributes, setAttributes] = useState<Record<string, unknown>>({});

  // ─── 3 slots de media (order 0, 1, 2) ───
  const [slotFiles, setSlotFiles] = useState<Record<number, File | null>>({ 0: null, 1: null, 2: null });
  const [slotPreviews, setSlotPreviews] = useState<Record<number, string | null>>({ 0: null, 1: null, 2: null });

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Inicializar atributos dinámicos
  useEffect(() => {
    const defaults: Record<string, unknown> = {};
    dynamicFields.forEach((field) => {
      if (initialProduct?.attributes && field.name in initialProduct.attributes) {
        defaults[field.name] = initialProduct.attributes[field.name];
      } else if (field.defaultValue !== undefined) {
        defaults[field.name] = field.defaultValue;
      } else {
        defaults[field.name] = field.type === "boolean" ? false : "";
      }
    });
    setAttributes(defaults);
  }, [niche, initialProduct]);

  // Inicializar previews de slots desde media o product_media existente
  useEffect(() => {
    const previews: Record<number, string | null> = { 0: null, 1: null, 2: null };
    for (const m of existingMedia) {
      previews[m.order] = buildMediaUrl(m.url) ?? null;
    }
    setSlotPreviews(previews);
    setSlotFiles({ 0: null, 1: null, 2: null });
  }, [existingMedia]);

  const descriptionLines = useMemo(
    () =>
      description
        .split(/\r?\n/)
        .map((line) => line.replace(/^[-•*]\s*/, "").trim())
        .filter(Boolean),
    [description]
  );

  function handleAttributeChange(fieldName: string, value: unknown) {
    setAttributes((prev) => ({ ...prev, [fieldName]: value }));
  }

  function handleSlotFileChange(order: number, file: File | null) {
    setSlotFiles((prev) => ({ ...prev, [order]: file }));
    setSlotPreviews((prev) => {
      const next = { ...prev };
      if (file) {
        next[order] = URL.createObjectURL(file);
      } else {
        const existing = existingMedia.find((m) => m.order === order);
        next[order] = existing ? buildMediaUrl(existing.url) ?? null : null;
      }
      return next;
    });
  }

  function handleClearSlot(order: number) {
    setSlotFiles((prev) => ({ ...prev, [order]: null }));
    setSlotPreviews((prev) => ({ ...prev, [order]: null }));
  }

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const parsedPrice = parseFloat(price);
    const parsedStock = parseInt(stock, 10);

    const hasMainImage = slotFiles[0] !== null || slotPreviews[0] !== null;
    if (!hasMainImage) {
      setErrorMsg("Debes subir al menos la imagen principal del producto.");
      return;
    }

    setSubmitting(true);
    try {
      const mediaSlots: MediaSlotInput[] = [0, 1, 2]
        .map((order) => {
          const file = slotFiles[order];
          const existing = existingMedia.find((m) => m.order === order);
          const hasPreview = Boolean(slotPreviews[order]);
          return {
            order,
            file: file ?? null,
            existingUrl: !file && existing && hasPreview ? existing.url : null,
          };
        })
        .filter((s) => s.file !== null || s.existingUrl !== null);

      await onSubmit(
        {
          store_id: storeId,
          business_model: niche,
          name: name.trim(),
          description: description.trim() || undefined,
          price: parsedPrice,
          stock: parsedStock,
          attributes,
        },
        mediaSlots
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error al guardar el producto"
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto panel-card p-4 md:p-6 lg:p-8 animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between pb-4 md:pb-5 mb-4 md:mb-6 border-b border-[var(--panel-border)]">
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-lg flex items-center justify-center"
            style={{
              background: `linear-gradient(135deg, ${theme.primaryColor}20, ${theme.accentColor}15)`,
              color: theme.primaryColor,
            }}
          >
            <theme.icon className="w-5 h-5" />
          </div>
          <h2 className="text-lg md:text-xl lg:text-2xl font-bold panel-font-display text-[var(--panel-text)]">
            {initialProduct ? `Editar: ${initialProduct.name}` : theme.productCreationTitle}
          </h2>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="p-2 rounded-lg text-[var(--panel-muted)] hover:text-[var(--panel-text)] hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <theme.icons.close className="w-5 h-5" />
        </button>
      </div>

      {errorMsg && (
        <div className="mb-6 p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm font-medium">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleFormSubmit} className="space-y-6">
        {/* Datos básicos */}
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--panel-muted)] mb-1.5">
              Nombre *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej: Laptop ASUS Vivobook 15, Smartphone, Audífonos..."
              className="panel-input w-full px-4 py-2.5 text-sm"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--panel-muted)]">
                Descripción (una característica por línea)
              </label>
              <span className="text-[11px] text-slate-400">
                Enter = nuevo ítem de lista
              </span>
            </div>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={"Pantalla 15.6\" Full HD IPS\n16 GB RAM DDR4 y 512 GB SSD NVMe\nGarantía de 6 meses en tienda"}
              className="panel-input w-full px-4 py-2.5 text-sm resize-y"
            />
            {descriptionLines.length > 0 && (
              <div className="mt-2.5 rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Vista previa en tienda ({descriptionLines.length} {descriptionLines.length === 1 ? "ítem" : "ítems"})
                </span>
                <ul className="space-y-1 text-xs text-slate-700">
                  {descriptionLines.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span
                        className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: theme.primaryColor }}
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--panel-muted)] mb-1.5">
                Precio (Bs) *
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0.00"
                className="panel-input w-full px-4 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--panel-muted)] mb-1.5">
                Stock *
              </label>
              <input
                type="number"
                min="0"
                required
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                placeholder="0"
                className="panel-input w-full px-4 py-2.5 text-sm"
              />
            </div>
          </div>
        </div>

        {/* Atributos del nicho */}
        <div className="pt-2">
          <div className="flex items-center gap-3 mb-4">
            <span
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: theme.primaryColor }}
            >
              Atributos de {theme.label}
            </span>
            <div className="flex-1 h-px bg-[var(--panel-border)]" />
          </div>

          <div className="space-y-4">
            {dynamicFields.map((field) => (
              <div key={field.name}>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--panel-muted)] mb-2">
                  {field.label} {field.required && "*"}
                </label>

                {field.type === "radio" && field.options && (
                  <div className="flex flex-wrap gap-2">
                    {field.options.map((opt) => {
                      const selected = attributes[field.name] === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => handleAttributeChange(field.name, opt)}
                          className={`radio-option ${selected ? "selected" : ""}`}
                        >
                          <span className="radio-dot" />
                          {formatOptionLabel(opt)}
                        </button>
                      );
                    })}
                  </div>
                )}

                {field.type === "boolean" && (
                  <button
                    type="button"
                    onClick={() => handleAttributeChange(field.name, !attributes[field.name])}
                    className="flex items-center gap-3 cursor-pointer"
                  >
                    <span className={`toggle-switch ${attributes[field.name] ? "on" : ""}`}>
                      <span className="toggle-knob" />
                    </span>
                    <span className="text-sm text-[var(--panel-muted)]">
                      {attributes[field.name] ? "Sí" : "No"}
                    </span>
                  </button>
                )}

                {field.type === "select" && field.options && (
                  <select
                    value={String(attributes[field.name] ?? "")}
                    onChange={(e) => handleAttributeChange(field.name, e.target.value)}
                    required={field.required}
                    className="panel-input w-full px-4 py-2.5 text-sm"
                  >
                    <option value="">Seleccionar...</option>
                    {field.options.map((opt) => (
                      <option key={opt} value={opt}>
                        {formatOptionLabel(opt)}
                      </option>
                    ))}
                  </select>
                )}

                {(field.type === "text" || field.type === "number") && (
                  <div className="flex items-center gap-2">
                    <input
                      type={field.type}
                      required={field.required}
                      value={String(attributes[field.name] ?? "")}
                      onChange={(e) =>
                        handleAttributeChange(
                          field.name,
                          field.type === "number" ? Number(e.target.value) : e.target.value
                        )
                      }
                      placeholder={field.placeholder}
                      className="panel-input flex-1 px-4 py-2.5 text-sm"
                    />
                    {field.suffix && (
                      <span className="text-xs text-[var(--panel-muted)] font-medium px-2">
                        {field.suffix}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Multimedia: 3 slots */}
        <div className="pt-2">
          <div className="flex items-center gap-3 mb-4">
            <span
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: theme.primaryColor }}
            >
              Imágenes (hasta 3)
            </span>
            <div className="flex-1 h-px bg-[var(--panel-border)]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[0, 1, 2].map((order) => {
              const preview = slotPreviews[order];
              const hasFile = !!slotFiles[order];
              return (
                <div key={order} className="space-y-2">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--panel-muted)]">
                    {SLOT_LABELS[order]}
                  </span>

                  {preview ? (
                    <div className="relative group rounded-xl bg-slate-50 border border-slate-200 overflow-hidden">
                      <img
                        src={preview}
                        alt={SLOT_LABELS[order]}
                        className="w-full aspect-square object-contain p-2"
                      />
                      <div className="absolute inset-0 bg-slate-900/60 opacity-0 group-hover:opacity-100 transition-opacity rounded-xl flex items-center justify-center gap-2">
                        <label className="px-3 py-1.5 rounded-lg bg-white text-slate-900 font-semibold text-xs cursor-pointer hover:bg-slate-100">
                          Cambiar
                          <input
                            type="file"
                            accept="image/webp"
                            className="hidden"
                            onChange={(e) => handleSlotFileChange(order, e.target.files?.[0] ?? null)}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => handleClearSlot(order)}
                          className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold text-xs hover:bg-red-500 cursor-pointer"
                        >
                          Quitar
                        </button>
                      </div>
                      {hasFile && (
                        <span className="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shadow-sm">
                          Nuevo
                        </span>
                      )}
                    </div>
                  ) : (
                    <label className="block cursor-pointer">
                      <div className="w-full aspect-square rounded-xl bg-slate-50/80 border-2 border-dashed border-slate-300 hover:border-[var(--panel-primary)] hover:bg-sky-50/40 flex flex-col items-center justify-center gap-2 text-center transition-colors">
                        <theme.icons.upload className="w-6 h-6" style={{ color: theme.primaryColor }} />
                        <span className="text-[11px] font-semibold text-slate-700">Subir WEBP</span>
                        <span className="text-[10px] text-slate-400">máx. 10 MB</span>
                      </div>
                      <input
                        type="file"
                        accept="image/webp"
                        className="hidden"
                        onChange={(e) => handleSlotFileChange(order, e.target.files?.[0] ?? null)}
                      />
                    </label>
                  )}
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-[var(--panel-muted)] mt-2">
            Solo aceptamos <strong>.webp</strong>. Convierte tu imagen en{" "}
            <a href="https://cloudconvert.com/png-to-webp" target="_blank" rel="noreferrer" className="underline font-medium" style={{ color: theme.primaryColor }}>
              cloudconvert.com
            </a>.
          </p>
        </div>

        {/* Botones */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-4 border-t border-[var(--panel-border)] nav-buttons">
          <button type="button" onClick={onCancel} className="panel-btn-secondary px-5 py-2.5 text-sm">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="panel-btn-primary px-6 py-2.5 text-sm inline-flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <span className="animate-spin w-4 h-4 border-2 border-white/30 border-t-white rounded-full" />
                Guardando...
              </>
            ) : (
              <>
                <theme.icons.check className="w-4 h-4" />
                {initialProduct ? "Guardar cambios" : "Publicar producto"}
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}