import React, { useEffect, useState } from 'react';
import {
  Mail,
  X,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Trash2,
  Bell,
  BellOff,
} from 'lucide-react';
import { User } from '../types.js';
import { authFetch } from '../lib/authHeaders.js';

interface EmailNotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User;
}

interface EmailNotificationsPrefsResponse {
  email: string | null;
  notificaciones_activas: boolean;
  updated_at?: string | null;
  error?: string;
}

export const EmailNotificationsModal: React.FC<EmailNotificationsModalProps> = ({
  isOpen,
  onClose,
  currentUser,
}) => {
  const [emailInput, setEmailInput] = useState('');
  const [activeInput, setActiveInput] = useState(false);
  const [savedEmail, setSavedEmail] = useState<string | null>(null);
  const [savedActive, setSavedActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    setLoading(true);
    setError(null);
    setSuccess(null);

    authFetch('/api/account/email-notifications', { method: 'GET' }, currentUser.sessionToken)
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as EmailNotificationsPrefsResponse;
        if (cancelled) return;
        if (!res.ok) {
          throw new Error(data.error || 'No se pudieron cargar las preferencias de correo.');
        }
        const normalizedEmail = data.email ? String(data.email) : null;
        const normalizedActive = Boolean(normalizedEmail) && Boolean(data.notificaciones_activas);
        setSavedEmail(normalizedEmail);
        setSavedActive(normalizedActive);
        setEmailInput(normalizedEmail || '');
        setActiveInput(normalizedActive);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setError(err?.message || 'Error de conexión al cargar la configuración.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, currentUser.sessionToken]);

  if (!isOpen) return null;

  const trimmedEmail = emailInput.trim();
  const hasEmailInForm = trimmedEmail.length > 0;

  const validateClientEmail = (raw: string): string | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed.length > 254) {
      return 'El correo electrónico supera la longitud máxima de 254 caracteres.';
    }
    if (/[\r\n\u0000-\u001F\u007F]/.test(trimmed)) {
      return 'El correo electrónico contiene caracteres no permitidos.';
    }
    if (/\s/.test(trimmed)) {
      return 'El correo electrónico no puede contener espacios.';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
      return 'Introduce una dirección de correo electrónico válida.';
    }
    return null;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const validationError = validateClientEmail(emailInput);
    if (validationError) {
      setError(validationError);
      return;
    }

    const nextEmail = hasEmailInForm ? trimmedEmail.toLowerCase() : null;
    const nextActive = nextEmail ? activeInput : false;

    setSaving(true);
    try {
      const res = await authFetch(
        '/api/account/email-notifications',
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: nextEmail,
            notificaciones_activas: nextActive,
          }),
        },
        currentUser.sessionToken
      );

      const data = (await res.json().catch(() => ({}))) as EmailNotificationsPrefsResponse;
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo guardar la configuración.');
      }

      const persistedEmail = data.email ? String(data.email) : null;
      const persistedActive = Boolean(persistedEmail) && Boolean(data.notificaciones_activas);
      setSavedEmail(persistedEmail);
      setSavedActive(persistedActive);
      setEmailInput(persistedEmail || '');
      setActiveInput(persistedActive);

      setSuccess(
        persistedEmail
          ? persistedActive
            ? 'Preferencias guardadas. Notificaciones por correo activadas.'
            : 'Preferencias guardadas. Notificaciones por correo desactivadas.'
          : 'Correo electrónico eliminado y notificaciones desactivadas.'
      );
    } catch (err: any) {
      setError(err?.message || 'Error al guardar las preferencias de correo.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEmail = async () => {
    setError(null);
    setSuccess(null);
    setSaving(true);
    try {
      const res = await authFetch(
        '/api/account/email-notifications',
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: null,
            notificaciones_activas: false,
          }),
        },
        currentUser.sessionToken
      );

      const data = (await res.json().catch(() => ({}))) as EmailNotificationsPrefsResponse;
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo eliminar el correo electrónico.');
      }

      setSavedEmail(null);
      setSavedActive(false);
      setEmailInput('');
      setActiveInput(false);
      setSuccess('Correo electrónico eliminado y notificaciones desactivadas.');
    } catch (err: any) {
      setError(err?.message || 'Error al eliminar el correo electrónico.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Notificaciones por correo electrónico</h3>
              <p className="text-xs text-slate-500">Usuario: {currentUser.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mb-4 p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {savedActive && savedEmail ? (
              <Bell className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <BellOff className="w-4 h-4 text-slate-400 shrink-0" />
            )}
            <span className="text-xs font-semibold text-slate-700">Estado actual:</span>
          </div>
          {savedActive && savedEmail ? (
            <span className="px-2.5 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-bold">
              Notificaciones activas
            </span>
          ) : savedEmail ? (
            <span className="px-2.5 py-0.5 rounded-lg bg-amber-100 text-amber-800 text-xs font-bold">
              Notificaciones desactivadas
            </span>
          ) : (
            <span className="px-2.5 py-0.5 rounded-lg bg-slate-200 text-slate-700 text-xs font-bold">
              Sin correo configurado
            </span>
          )}
        </div>

        <p className="text-xs text-slate-600 leading-relaxed mb-4">
          Configura voluntariamente un correo para recibir un aviso genérico cuando recibas un nuevo
          mensaje directo en ContaLab. Por privacidad, el correo nunca incluye el contenido del mensaje.
          Límite: máximo 2 avisos al día y al menos 5 horas entre envíos.
        </p>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        {loading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
            <RefreshCw className="w-4 h-4 animate-spin text-amber-600" />
            <span>Cargando configuración...</span>
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label
                htmlFor="contalab-email-notif-input"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Correo electrónico
              </label>
              <input
                id="contalab-email-notif-input"
                type="email"
                maxLength={254}
                value={emailInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setEmailInput(val);
                  if (!val.trim()) {
                    setActiveInput(false);
                  } else if (!savedEmail && !activeInput && val.trim().includes('@')) {
                    setActiveInput(true);
                  }
                }}
                placeholder="ejemplo@correo.com"
                disabled={saving}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:border-amber-500 disabled:opacity-60"
              />
            </div>

            <label
              htmlFor="contalab-email-notif-toggle"
              className={`flex items-start gap-2.5 p-3 rounded-xl border transition ${
                hasEmailInForm
                  ? 'border-slate-200 bg-slate-50/70 cursor-pointer hover:bg-slate-50'
                  : 'border-slate-100 bg-slate-50/40 cursor-not-allowed opacity-60'
              }`}
            >
              <input
                id="contalab-email-notif-toggle"
                type="checkbox"
                checked={hasEmailInForm ? activeInput : false}
                disabled={!hasEmailInForm || saving}
                onChange={(e) => setActiveInput(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
              />
              <div>
                <span className="block text-xs font-semibold text-slate-800">
                  Recibir avisos por correo cuando llegue un nuevo mensaje directo
                </span>
                <span className="block text-[11px] text-slate-500 mt-0.5">
                  {hasEmailInForm
                    ? 'Puedes activar o desactivar los avisos sin perder tu dirección guardada.'
                    : 'Introduce un correo electrónico para poder activar las notificaciones.'}
                </span>
              </div>
            </label>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
              {savedEmail ? (
                <button
                  type="button"
                  onClick={handleDeleteEmail}
                  disabled={saving}
                  className="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Eliminar correo</span>
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Cerrar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  {saving && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>Guardar</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
