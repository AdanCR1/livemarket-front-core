import { useEffect, useState } from 'react';
import {
  FiAlertCircle,
  FiCheck,
  FiCheckCircle,
  FiEdit2,
  FiLock,
  FiMail,
  FiRefreshCw,
  FiUser,
  FiX,
} from 'react-icons/fi';

type Profile = {
  id: string;
  role: 'B2B' | 'B2C';
  email: string | null;
  full_name: string | null;
};

interface ProfileIdentityProps {
  embedded?: boolean;
  onNameUpdated?: (newName: string) => void;
}

export function ProfileIdentity({ embedded = false, onNameUpdated }: ProfileIdentityProps) {
  const [data, setData] = useState<Profile | null>(null);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/profile/name', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw new Error(j.error || 'No se pudo cargar tu perfil');
        return j.data as Profile;
      })
      .then((d) => {
        if (active) {
          setData(d);
          setName(d.full_name ?? '');
        }
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : 'Error al cargar datos');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 3) {
      setError('El nombre debe tener al menos 3 caracteres.');
      return;
    }

    setBusy(true);
    setError('');
    setMessage('');
    try {
      const r = await fetch('/api/profile/name', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ full_name: trimmed }),
      });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.error || 'No se pudo guardar el nombre');
      const p = j.data as Profile;
      const updated = p.full_name ?? trimmed;
      setData(p);
      setName(updated);
      setEditing(false);
      setMessage('Nombre actualizado correctamente.');
      onNameUpdated?.(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al actualizar');
    } finally {
      setBusy(false);
    }
  }

  const containerCls = embedded
    ? 'space-y-5 text-slate-900'
    : 'max-w-4xl mx-auto rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-md p-5 sm:p-7 text-slate-900 space-y-5 shadow-sm animate-fade-in';

  if (loading) {
    return (
      <div className={containerCls}>
        <div className="h-6 w-40 rounded-lg skeleton-shimmer" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="h-16 rounded-xl skeleton-shimmer" />
          <div className="h-16 rounded-xl skeleton-shimmer" />
        </div>
      </div>
    );
  }

  return (
    <section className={containerCls} aria-label="Datos personales">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
            <FiUser className="w-5 h-5 text-sky-600 shrink-0" />
            Datos Personales
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Este nombre se utiliza en tus pedidos y comprobantes de compra.
          </p>
        </div>

        {!editing && (
          <button
            type="button"
            disabled={!data}
            onClick={() => {
              setMessage('');
              setError('');
              setEditing(true);
            }}
            className="self-start sm:self-auto px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-sky-50 hover:border-sky-300 text-slate-700 hover:text-sky-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            <FiEdit2 className="w-3.5 h-3.5" />
            <span>Editar nombre</span>
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2"
        >
          <FiAlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {message && (
        <div
          role="status"
          className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-2">
            <FiCheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            {message}
          </span>
          <button
            type="button"
            onClick={() => setMessage('')}
            className="p-0.5 rounded hover:bg-emerald-100 cursor-pointer"
            aria-label="Cerrar aviso"
          >
            <FiX className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <form onSubmit={save} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Correo (solo lectura) */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-600 flex items-center justify-between">
              <span>Correo electrónico</span>
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400">
                <FiLock className="w-3 h-3" /> Solo lectura
              </span>
            </label>
            <div className="relative">
              <FiMail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                readOnly
                value={data?.email ?? ''}
                placeholder={data ? 'Correo no disponible' : 'Cargando…'}
                className="w-full rounded-xl bg-slate-100/85 border border-slate-200 pl-10 pr-4 py-2.5 text-sm text-slate-600 focus:outline-none cursor-default"
              />
            </div>
          </div>

          {/* Nombre completo */}
          <div className="space-y-1.5">
            <label htmlFor="profileFullName" className="block text-xs font-semibold text-slate-600">
              Nombre completo
            </label>
            <div className="relative">
              <FiUser className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="profileFullName"
                type="text"
                minLength={3}
                maxLength={120}
                required
                readOnly={!editing}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Tu nombre y apellido"
                className={`w-full rounded-xl border pl-10 pr-4 py-2.5 text-sm transition-all ${
                  editing
                    ? 'bg-white border-sky-400 text-slate-900 ring-2 ring-sky-500/15 focus:outline-none'
                    : 'bg-slate-50 border-slate-200 text-slate-800 font-medium focus:outline-none cursor-default'
                }`}
              />
            </div>
          </div>
        </div>

        {editing && (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setName(data?.full_name ?? '');
                setError('');
              }}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              disabled={busy}
              type="submit"
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-sky-600 to-cyan-500 hover:brightness-105 text-white text-xs font-bold shadow-sm shadow-sky-500/20 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {busy ? (
                <FiRefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FiCheck className="w-3.5 h-3.5" />
              )}
              <span>{busy ? 'Guardando...' : 'Guardar nombre'}</span>
            </button>
          </div>
        )}
      </form>
    </section>
  );
}