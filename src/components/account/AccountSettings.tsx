import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import {
  FiUser,
  FiShield,
  FiCreditCard,
  FiLock,
  FiUploadCloud,
  FiCheckCircle,
  FiAlertCircle,
  FiX,
  FiRefreshCw,
  FiShoppingBag,
  FiLogOut,
  FiArrowRight,
  FiCheck,
  FiGrid,
  FiKey,
  FiInfo,
  FiZap,
  FiAward,
} from 'react-icons/fi';
import { ProfileIdentity } from './ProfileIdentity';

type Profile = {
  id: string | null;
  role: 'B2B' | 'B2C';
  email: string | null;
  store_id: string | null;
  business_model: string | null;
  display_name?: string | null;
  refund_qr_url?: string | null;
};

type Account = {
  id: string;
  account_holder: string;
  account_number: string;
  currency: string;
  is_active: boolean;
};

type QrInfo = {
  account: Account | null;
  qr_payload: string | null;
  updated_at?: string | null;
};

type PlanState = {
  loading: boolean;
  canAcceptOrders: boolean | null;
};

type TabKey = 'identity' | 'banking' | 'security';

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
  const obj = await r.json();
  if (!r.ok || !obj.success) {
    throw new Error(typeof obj.error === 'string' ? obj.error : 'Error de consulta');
  }
  return obj.data as T;
}

async function qrFromImage(file: File): Promise<string> {
  if (file.size > 5 * 1024 * 1024) throw new Error('Imagen demasiado grande (máximo 5 MB)');
  const { default: jsQR } = await import('jsqr');
  const bitmap = await createImageBitmap(file);
  try {
    const max = 1400;
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Canvas no disponible');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const parsed = jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'attemptBoth' });
    if (!parsed) throw new Error('La imagen no contiene un código QR bancario válido');
    return parsed.data;
  } finally {
    bitmap.close();
  }
}

export function AccountSettings({ variant = 'customer' }: { variant?: 'customer' | 'merchant' }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [info, setInfo] = useState<QrInfo | null>(null);
  const [planState, setPlanState] = useState<PlanState>({ loading: false, canAcceptOrders: null });
  const [loading, setLoading] = useState(true);
  const [savedQrImage, setSavedQrImage] = useState('');
  const [activeTab, setActiveTab] = useState<TabKey>('banking');

  // Control del Modal de Seguridad
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalStep, setModalStep] = useState<'unlock' | 'upload' | 'confirm'>('unlock');
  const [password, setPassword] = useState('');
  const [verificationEmail, setVerificationEmail] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Archivo y datos del QR
  const [qrFile, setQrFile] = useState<File | null>(null);
  const [payload, setPayload] = useState('');
  const [uploadedUrl, setUploadedUrl] = useState('');
  const [previewQr, setPreviewQr] = useState('');

  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState('');
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [p, q] = await Promise.all([
          getJson<Profile>('/api/profile/me'),
          getJson<QrInfo>('/api/profile/receiving-qr'),
        ]);
        if (cancelled) return;
        setProfile(p);
        setInfo(q);

        const initialQr = q.qr_payload || p.refund_qr_url;
        if (initialQr) {
          if (initialQr.startsWith('http')) {
            setSavedQrImage(initialQr);
          } else {
            QRCode.toDataURL(initialQr, { width: 220, margin: 2 })
              .then((url) => {
                if (!cancelled) setSavedQrImage(url);
              })
              .catch(() => {});
          }
        }
      } catch (e) {
        if (!cancelled) {
          setNotification({
            type: 'error',
            text: e instanceof Error ? e.message : 'No se pudo cargar la información de tu perfil',
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Verificar plan activo solo para comercios B2B
  const isMerchant = variant === 'merchant' || profile?.role === 'B2B';
  const merchantStoreId = profile?.store_id || (isMerchant ? profile?.id : null);

  useEffect(() => {
    if (!isMerchant || !merchantStoreId) return;
    let cancelled = false;
    setPlanState({ loading: true, canAcceptOrders: null });

    fetch(`/api/stores/${encodeURIComponent(merchantStoreId)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        const allowed = json?.data?.can_accept_orders;
        if (!cancelled) {
          setPlanState({
            loading: false,
            canAcceptOrders: typeof allowed === 'boolean' ? allowed : null,
          });
        }
      })
      .catch(() => {
        if (!cancelled) setPlanState({ loading: false, canAcceptOrders: null });
      });

    return () => {
      cancelled = true;
    };
  }, [isMerchant, merchantStoreId]);

  // Bloqueo de scroll y cierre con Escape mientras el modal está abierto
  useEffect(() => {
    if (!isModalOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) closeSecurityModal();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isModalOpen, busy]);

  function openSecurityModal() {
    setVerificationEmail(profile?.email?.trim() || '');
    setPassword('');
    setConfirmPassword('');
    setQrFile(null);
    setPayload('');
    setUploadedUrl('');
    setPreviewQr('');
    setModalError('');
    setModalStep('unlock');
    setIsModalOpen(true);
  }

  function closeSecurityModal() {
    setIsModalOpen(false);
    setPassword('');
    setConfirmPassword('');
    setModalError('');
  }

  // Paso 1: Validar identidad contra el backend
  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    if (!password || password.length < 1) {
      setModalError('Introduce tu contraseña actual.');
      return;
    }

    setBusy(true);
    setModalError('');

    try {
      const res = await fetch('/api/profile/verify-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          password,
          email: verificationEmail.trim().toLowerCase(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        throw new Error(data.error || 'Contraseña incorrecta.');
      }
      setPassword('');
      setModalStep('upload');
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Contraseña incorrecta');
    } finally {
      setBusy(false);
    }
  }

  // Paso 2: Procesar QR y subir a MS3
  async function handleFileSelected(file: File) {
    setBusy(true);
    setModalError('');
    try {
      const decoded = await qrFromImage(file);
      setPayload(decoded);
      setQrFile(file);

      const preview = await QRCode.toDataURL(decoded, { width: 200, margin: 2 });
      setPreviewQr(preview);

      const formData = new FormData();
      formData.append('file', file);

      const ms3Res = await fetch('/api/profile/upload-payout-qr', {
        method: 'POST',
        credentials: 'same-origin',
        body: formData,
      });

      const ms3Data = await ms3Res.json().catch(() => ({}));
      if (!ms3Res.ok || !ms3Data.success) {
        throw new Error(ms3Data.error || 'No se pudo subir la imagen a MS3');
      }

      if (typeof ms3Data.data?.url !== 'string') throw new Error('MS3 no devolvió la URL del QR');
      setUploadedUrl(ms3Data.data.url);
      setModalStep('confirm');
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Error al procesar el archivo');
    } finally {
      setBusy(false);
    }
  }

  // Paso 3: Confirmación final con segunda solicitud de clave
  async function handleConfirmUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!confirmPassword.trim()) {
      setModalError('Debes ingresar tu contraseña para confirmar el cambio.');
      return;
    }

    setBusy(true);
    setModalError('');

    try {
      const res = await fetch('/api/profile/receiving-qr', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: verificationEmail.trim().toLowerCase(),
          password: confirmPassword,
          qr_payload: payload.trim(),
          refund_qr_url: uploadedUrl,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? 'Error al actualizar el QR');
      }

      setInfo((prev) => (prev ? { ...prev, qr_payload: payload.trim() } : prev));
      setSavedQrImage(previewQr || uploadedUrl);
      closeSecurityModal();
      setNotification({
        type: 'success',
        text: 'Tu QR de recepción bancaria se actualizó y vinculó con éxito.',
      });
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Error en la confirmación');
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/session', { method: 'DELETE', credentials: 'same-origin' });
    window.location.assign('/login');
  }

  const displayName = profile?.display_name || profile?.email?.split('@')[0] || 'Mi Perfil';
  const stepIndex = modalStep === 'unlock' ? 1 : modalStep === 'upload' ? 2 : 3;

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto space-y-4">
        <div className="h-32 rounded-2xl skeleton-shimmer border border-slate-200" />
        <div className="h-24 rounded-2xl skeleton-shimmer border border-slate-200" />
        <div className="h-72 rounded-2xl skeleton-shimmer border border-slate-200" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-5 text-slate-900 animate-fade-in">
      {/* Alertas */}
      {notification && (
        <div
          role="status"
          className={`p-4 rounded-2xl border flex items-center justify-between gap-3 shadow-xs ${
            notification.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <div className="flex items-center gap-2.5 text-sm font-medium">
            {notification.type === 'success' ? (
              <FiCheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <FiAlertCircle className="w-5 h-5 text-red-600 shrink-0" />
            )}
            <span>{notification.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotification(null)}
            className="p-1 rounded-lg hover:bg-black/5 transition-colors cursor-pointer"
            aria-label="Cerrar aviso"
          >
            <FiX className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Cabecera de Identidad + Pestañas */}
      <section className="rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-md p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-sky-500 via-cyan-500 to-teal-500 flex items-center justify-center text-white text-xl font-bold shadow-md shadow-sky-500/20 shrink-0">
              {displayName ? displayName.charAt(0).toUpperCase() : <FiUser className="w-6 h-6" />}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-bold text-slate-900 truncate">{displayName}</h1>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                  <FiShield className="w-3 h-3" /> Verificado
                </span>
                <span className="inline-flex items-center text-[10px] font-bold uppercase tracking-wider text-sky-700 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-full">
                  {isMerchant ? 'Comercio B2B' : 'Comprador B2C'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 truncate">{profile?.email || 'Correo verificado en sesión'}</p>
            </div>
          </div>

          {/* Acciones rápidas optimizadas para móvil */}
          <div className="grid grid-cols-2 sm:flex items-center gap-2 pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-100">
            <a
              href={isMerchant ? '/panel' : '/mis-pedidos'}
              className="px-3.5 py-2.5 sm:py-2 rounded-xl text-xs font-semibold border border-slate-200 bg-slate-50 hover:bg-sky-50 hover:border-sky-300 text-slate-700 hover:text-sky-700 transition-colors inline-flex items-center justify-center gap-1.5"
            >
              {isMerchant ? <FiGrid className="w-4 h-4" /> : <FiShoppingBag className="w-4 h-4" />}
              <span>{isMerchant ? 'Panel B2B' : 'Mis Pedidos'}</span>
            </a>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="px-3.5 py-2.5 sm:py-2 rounded-xl text-xs font-semibold border border-red-200 bg-red-50/70 text-red-700 hover:bg-red-100 transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
              title="Cerrar sesión"
            >
              <FiLogOut className="w-4 h-4" />
              <span>Salir</span>
            </button>
          </div>
        </div>

        {/* Navegación por pestañas (3 columnas compactas para móvil y escritorio) */}
        <div
          role="tablist"
          aria-label="Secciones de cuenta"
          className="mt-5 pt-4 border-t border-slate-100 grid grid-cols-3 gap-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'identity'}
            onClick={() => setActiveTab('identity')}
            className={`py-2.5 px-2 sm:px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'identity'
                ? 'bg-gradient-to-r from-sky-600 to-cyan-500 text-white shadow-sm shadow-sky-500/20'
                : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
            }`}
          >
            <FiUser className="w-4 h-4 shrink-0" />
            <span>Datos</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'banking'}
            onClick={() => setActiveTab('banking')}
            className={`py-2.5 px-2 sm:px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'banking'
                ? 'bg-gradient-to-r from-sky-600 to-cyan-500 text-white shadow-sm shadow-sky-500/20'
                : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
            }`}
          >
            <FiCreditCard className="w-4 h-4 shrink-0" />
            <span>Cuenta y QR</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'security'}
            onClick={() => setActiveTab('security')}
            className={`py-2.5 px-2 sm:px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'security'
                ? 'bg-gradient-to-r from-sky-600 to-cyan-500 text-white shadow-sm shadow-sky-500/20'
                : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
            }`}
          >
            <FiShield className="w-4 h-4 shrink-0" />
            <span>Seguridad</span>
          </button>
        </div>
      </section>

      {/* BANNER DE PLAN EXCLUSIVO PARA COMERCIOS B2B */}
      {isMerchant && (
        <section
          aria-label="Estado del plan comercial"
          className={`relative overflow-hidden rounded-2xl border p-5 sm:p-6 shadow-sm ${
            planState.canAcceptOrders === true
              ? 'bg-gradient-to-r from-emerald-50 via-white to-sky-50 border-emerald-200'
              : 'bg-gradient-to-r from-sky-600 via-cyan-600 to-teal-600 border-sky-500 text-white shadow-md shadow-sky-600/15'
          }`}
        >
          <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                  planState.canAcceptOrders === true
                    ? 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                    : 'bg-white/20 text-white border border-white/25 backdrop-blur-xs'
                }`}
              >
                {planState.canAcceptOrders === true ? (
                  <FiAward className="w-5 h-5" />
                ) : (
                  <FiZap className="w-5 h-5" />
                )}
              </div>

              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full ${
                      planState.canAcceptOrders === true
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-white/20 text-white'
                    }`}
                  >
                    {planState.loading
                      ? 'Verificando plan...'
                      : planState.canAcceptOrders === true
                        ? 'Plan Activo'
                        : 'Cambia a Pro'}
                  </span>
                </div>

                <h2
                  className={`text-base sm:text-lg font-bold leading-snug ${
                    planState.canAcceptOrders === true ? 'text-slate-900' : 'text-white'
                  }`}
                >
                  {planState.canAcceptOrders === true
                    ? 'Tu tienda tiene las ventas en línea habilitadas'
                    : 'Hazte Pro y activa ventas con QR, Escrow y Delivery'}
                </h2>
                <p
                  className={`text-xs leading-relaxed ${
                    planState.canAcceptOrders === true ? 'text-slate-600' : 'text-white/90'
                  }`}
                >
                  {planState.canAcceptOrders === true
                    ? 'Puedes recibir pagos protegidos, gestionar repartidores y destacar productos en Modo Live.'
                    : 'Actualmente tu tienda opera en modo catálogo. Mejora tu plan para recibir pedidos y cobrar con custodia segura.'}
                </p>
              </div>
            </div>

            <a
              href="/planes"
              className={`w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition-all shrink-0 ${
                planState.canAcceptOrders === true
                  ? 'bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-800 shadow-xs'
                  : 'bg-white hover:bg-sky-50 text-sky-700 shadow-md'
              }`}
            >
              <span>{planState.canAcceptOrders === true ? 'Gestionar plan' : 'Hazte Pro'}</span>
              <FiArrowRight className="w-4 h-4" />
            </a>
          </div>
        </section>
      )}

      {/* PESTAÑA 1: Datos Personales (ProfileIdentity integrado) */}
      {activeTab === 'identity' && (
        <section className="rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-md p-5 sm:p-7 shadow-sm">
          <ProfileIdentity
            embedded
            onNameUpdated={(newName) =>
              setProfile((prev) => (prev ? { ...prev, display_name: newName } : prev))
            }
          />
        </section>
      )}

      {/* PESTAÑA 2: Cuenta Bancaria y QR */}
      {activeTab === 'banking' && (
        <section className="rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-md p-5 sm:p-7 space-y-6 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-5">
            <div>
              <h2 className="text-base sm:text-lg font-bold flex items-center gap-2 text-slate-900">
                <FiCreditCard className="w-5 h-5 text-sky-600 shrink-0" />
                {isMerchant ? 'Cuenta Bancaria y QR de Cobros' : 'Cuenta Bancaria y QR de Reembolso'}
              </h2>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                {isMerchant
                  ? 'Cuenta receptora donde se acreditan las ventas liberadas desde la custodia Escrow.'
                  : 'Utilizado para devoluciones automáticas en caso de disputas resueltas a tu favor.'}
              </p>
            </div>

            <button
              type="button"
              onClick={openSecurityModal}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-cyan-500 text-white text-xs font-bold shadow-md shadow-sky-500/20 hover:brightness-105 active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
            >
              <FiLock className="w-3.5 h-3.5" />
              <span>{savedQrImage ? 'Actualizar QR' : 'Configurar QR Bancario'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
            {/* Tarjeta Visual Solari Móvil */}
            <div className="md:col-span-7 relative overflow-hidden rounded-2xl p-6 bg-gradient-to-br from-slate-900 via-slate-800 to-black border border-slate-700/60 shadow-xl flex flex-col justify-between min-h-[210px]">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-16 -right-16 w-48 h-48 rounded-full bg-cyan-500/15 blur-2xl"
              />

              <div className="relative flex justify-between items-start gap-2">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400">
                    Solari Móvil
                  </span>
                  <p className="text-xs text-white/55">Sistema de Pagos y Custodia Segura</p>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                    info?.account?.is_active
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                  }`}
                >
                  {info?.account?.is_active ? 'Activa' : 'Sin Vincular'}
                </span>
              </div>

              <div className="relative my-5">
                <span className="text-[10px] uppercase tracking-wider text-white/45 block mb-1">
                  Número de cuenta
                </span>
                <p className="text-base sm:text-xl font-mono font-bold tracking-widest text-white">
                  {info?.account?.account_number
                    ? `**** **** ${info.account.account_number.slice(-4)}`
                    : '•••• •••• •••• ••••'}
                </p>
              </div>

              <div className="relative flex justify-between items-end text-xs gap-4">
                <div className="min-w-0">
                  <span className="text-[10px] uppercase text-white/45 block">Titular</span>
                  <span className="font-semibold text-white/95 truncate block">
                    {info?.account?.account_holder || profile?.display_name || 'No registrado'}
                  </span>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-[10px] uppercase text-white/45 block">Moneda</span>
                  <span className="font-semibold text-white/95">{info?.account?.currency || 'BOB (Bs)'}</span>
                </div>
              </div>
            </div>

            {/* Bloque QR Activo */}
            <div className="md:col-span-5 flex flex-col items-center justify-center p-5 rounded-2xl bg-slate-50 border border-slate-200/90 text-center">
              {savedQrImage ? (
                <>
                  <div className="p-2.5 bg-white rounded-xl border border-slate-200 shadow-xs mb-3">
                    <img src={savedQrImage} alt="QR bancario activo" className="w-36 h-36 object-contain" />
                  </div>
                  <span className="text-xs font-bold text-emerald-700 inline-flex items-center gap-1">
                    <FiCheckCircle className="w-3.5 h-3.5" /> QR Verificado
                  </span>
                  <span className="text-[11px] text-slate-500 mt-0.5">Destino activo para desembolsos</span>
                </>
              ) : (
                <div className="py-5 px-2 space-y-2.5">
                  <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
                    <FiCreditCard className="w-6 h-6" />
                  </div>
                  <p className="text-xs font-semibold text-slate-800">QR aún no configurado</p>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Tu cuenta Solari ya está enlazada, pero debes subir tu QR mediante verificación con contraseña.
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-sky-50/80 border border-sky-200/80 p-3.5 text-xs text-sky-900 flex items-start gap-2.5">
            <FiInfo className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Por seguridad, el cambio o vinculación del código QR siempre requiere doble validación con tu contraseña
              antes de actualizar los destinos de cobro en custodia Escrow.
            </p>
          </div>
        </section>
      )}

      {/* PESTAÑA 3: Seguridad y Accesos */}
      {activeTab === 'security' && (
        <section className="rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-md p-5 sm:p-7 space-y-5 shadow-sm">
          <div className="border-b border-slate-100 pb-4">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
              <FiShield className="w-5 h-5 text-sky-600" />
              Seguridad de la Cuenta
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Resumen de protecciones activas y accesos rápidos de tu sesión.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-1.5">
              <span className="font-bold text-slate-800 flex items-center gap-1.5">
                <FiKey className="w-4 h-4 text-sky-600" /> Sesión protegida
              </span>
              <p className="text-slate-600 leading-relaxed">
                Autenticación mediante cookie{' '}
                <code className="font-mono text-[11px] bg-white px-1 py-0.5 rounded border border-slate-200">
                  HttpOnly
                </code>{' '}
                verificada contra MS1.
              </p>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-1.5">
              <span className="font-bold text-slate-800 flex items-center gap-1.5">
                <FiLock className="w-4 h-4 text-emerald-600" /> Cambio de QR blindado
              </span>
              <p className="text-slate-600 leading-relaxed">
                Protegido con doble confirmación de clave y validación criptográfica del contenido QR.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <div className="flex flex-wrap gap-2">
              <a
                href="/mis-pedidos"
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-sky-50 border border-slate-200 hover:border-sky-300 text-xs font-semibold text-slate-700 hover:text-sky-700 inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <FiShoppingBag className="w-4 h-4" /> Ir a Mis Pedidos
              </a>
              {isMerchant && (
                <a
                  href="/panel"
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-sky-50 border border-slate-200 hover:border-sky-300 text-xs font-semibold text-slate-700 hover:text-sky-700 inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <FiGrid className="w-4 h-4" /> Ir al Panel B2B
                </a>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="px-4 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <FiLogOut className="w-4 h-4" />
              <span>Cerrar sesión en este dispositivo</span>
            </button>
          </div>
        </section>
      )}

      {/* Modal Seguro con createPortal */}
      {isModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Seguridad Bancaria"
            onClick={() => !busy && closeSecurityModal()}
            className="fixed inset-0 z-[9999] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-hidden overscroll-none animate-fade-in"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white border border-slate-200 rounded-3xl max-w-md w-full p-5 sm:p-6 space-y-5 shadow-2xl relative text-slate-900 max-h-[90dvh] overflow-y-auto"
            >
              <button
                type="button"
                disabled={busy}
                onClick={closeSecurityModal}
                aria-label="Cerrar modal"
                className="absolute top-4 right-4 p-1.5 rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-40"
              >
                <FiX className="w-5 h-5" />
              </button>

              <div className="space-y-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3 pr-8">
                  <div className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-200 text-sky-600 flex items-center justify-center shrink-0">
                    <FiLock className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Seguridad Bancaria</h3>
                    <p className="text-xs text-slate-500">
                      {modalStep === 'unlock' && 'Paso 1 de 3 · Identificación con contraseña'}
                      {modalStep === 'upload' && 'Paso 2 de 3 · Subir imagen del QR'}
                      {modalStep === 'confirm' && 'Paso 3 de 3 · Confirmación final'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {[1, 2, 3].map((step) => (
                    <div
                      key={step}
                      className={`h-1.5 rounded-full transition-colors ${
                        step <= stepIndex ? 'bg-gradient-to-r from-sky-500 to-cyan-500' : 'bg-slate-200'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {modalError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2"
                >
                  <FiAlertCircle className="w-4 h-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              {/* PASO 1 */}
              {modalStep === 'unlock' && (
                <form onSubmit={handleUnlock} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Correo de tu cuenta MarketCloud
                    </label>
                    <input
                      type="email"
                      autoComplete="username"
                      required
                      value={verificationEmail}
                      onChange={(e) => setVerificationEmail(e.target.value)}
                      placeholder="tu-correo@ejemplo.com"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:bg-white focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      Usa el mismo correo con el que inicias sesión. Se verifica que pertenezca a tu usuario actual.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Ingresa tu contraseña actual
                    </label>
                    <input
                      type="password"
                      autoComplete="current-password"
                      required
                      autoFocus
                      placeholder="••••••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15"
                    />
                    <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">
                      Para proteger los fondos de tu cuenta, debes verificar tu clave antes de modificar los datos de cobro.
                    </p>
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={closeSecurityModal}
                      className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-5 py-2 rounded-xl bg-gradient-to-r from-sky-600 to-cyan-500 text-white text-xs font-bold hover:brightness-105 active:scale-95 disabled:opacity-50 transition-all inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {busy ? <FiRefreshCw className="w-3.5 h-3.5 animate-spin" /> : <span>Desbloquear</span>}
                      <FiArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </form>
              )}

              {/* PASO 2 */}
              {modalStep === 'upload' && (
                <div className="space-y-4">
                  <label className="flex flex-col items-center justify-center p-7 border-2 border-dashed border-slate-300 rounded-2xl bg-slate-50 hover:border-sky-500 hover:bg-sky-50/40 transition-all cursor-pointer text-center">
                    <FiUploadCloud className="w-9 h-9 text-sky-600 mb-2" />
                    <span className="text-xs font-bold text-slate-800">Selecciona tu imagen QR</span>
                    <span className="text-[11px] text-slate-500 mt-0.5">JPG, PNG o WebP (Máx. 5 MB)</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      disabled={busy}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleFileSelected(file);
                      }}
                    />
                  </label>

                  {busy && (
                    <p className="text-xs text-center text-sky-700 font-medium flex items-center justify-center gap-2">
                      <FiRefreshCw className="w-3.5 h-3.5 animate-spin" /> Procesando QR y subiendo a R2...
                    </p>
                  )}

                  <div className="flex justify-start">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setModalStep('unlock')}
                      className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer disabled:opacity-50"
                    >
                      Atrás
                    </button>
                  </div>
                </div>
              )}

              {/* PASO 3 */}
              {modalStep === 'confirm' && (
                <form onSubmit={handleConfirmUpdate} className="space-y-4">
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-3">
                    <img
                      src={previewQr}
                      alt="Vista previa QR"
                      className="w-16 h-16 bg-white p-1 rounded-lg border border-emerald-200 shrink-0 object-contain"
                    />
                    <div className="min-w-0 flex-1">
                      <span className="text-xs font-bold text-emerald-800 flex items-center gap-1">
                        <FiCheckCircle className="w-3.5 h-3.5 shrink-0" /> Imagen validada y cargada
                      </span>
                      {qrFile && (
                        <p className="text-[11px] text-emerald-900/80 truncate mt-0.5">{qrFile.name}</p>
                      )}
                      <p className="text-[10px] text-slate-500 font-mono truncate mt-0.5">{payload}</p>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Reingresa tu contraseña para confirmar
                    </label>
                    <input
                      type="password"
                      autoComplete="current-password"
                      required
                      autoFocus
                      placeholder="••••••••••••"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15"
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setModalStep('upload')}
                      className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer disabled:opacity-50"
                    >
                      Atrás
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {busy ? <FiRefreshCw className="w-3.5 h-3.5 animate-spin" /> : <FiCheck className="w-3.5 h-3.5" />}
                      <span>Confirmar y Guardar</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}