/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Megaphone,
  Plus,
  RefreshCw,
  Edit3,
  Power,
  PowerOff,
  Archive,
  BarChart3,
  RotateCcw,
  X,
  CheckCircle2,
  AlertTriangle,
  Info,
  ArrowUpDown,
  Search,
  Eye,
  Clock
} from 'lucide-react';
import {
  User,
  TeacherPopupConfig,
  TeacherPopupType,
  TeacherPopupViewStat
} from '../types.js';
import { authFetch } from '../lib/authHeaders.js';

export interface TeacherPopupFormState {
  titulo: string;
  mensaje: string;
  tipo: TeacherPopupType;
  textoBoton: string;
  todosLosNiveles: boolean;
  paraNivel1: boolean;
  paraNivel2: boolean;
  paraNivel3: boolean;
  maxApariciones: string;
  fechaInicio: string;
  fechaFin: string;
}

export interface TeacherPopupPayload {
  titulo: string;
  mensaje: string;
  tipo: TeacherPopupType;
  textoBoton: string;
  todosLosNiveles: boolean;
  paraNivel1: boolean;
  paraNivel2: boolean;
  paraNivel3: boolean;
  maxApariciones: number;
  fechaInicio: string | null;
  fechaFin: string | null;
  resetCounters?: boolean;
}

type StatusFilter = 'all' | 'active' | 'inactive' | 'retired';
type ActivePanel = 'list' | 'create' | 'edit' | 'stats';
type StatsSortField =
  | 'alumnoNombre'
  | 'nivel'
  | 'vecesMostrado'
  | 'confirmado'
  | 'primeraVistaAt'
  | 'ultimaVistaAt'
  | 'confirmadoAt';

const INITIAL_FORM_STATE: TeacherPopupFormState = {
  titulo: '',
  mensaje: '',
  tipo: 'informativo',
  textoBoton: 'Entendido',
  todosLosNiveles: true,
  paraNivel1: false,
  paraNivel2: false,
  paraNivel3: false,
  maxApariciones: '1',
  fechaInicio: '',
  fechaFin: ''
};

const POPUP_TYPE_META: Record<
  TeacherPopupType,
  {
    label: string;
    textClass: string;
    surfaceClass: string;
    borderClass: string;
    buttonClass: string;
  }
> = {
  informativo: {
    label: 'Informativo',
    textClass: 'text-sky-700',
    surfaceClass: 'bg-sky-50/70',
    borderClass: 'border-sky-200',
    buttonClass: 'bg-sky-700 hover:bg-sky-800 text-white'
  },
  importante: {
    label: 'Importante',
    textClass: 'text-amber-800',
    surfaceClass: 'bg-amber-50/80',
    borderClass: 'border-amber-200',
    buttonClass: 'bg-amber-600 hover:bg-amber-700 text-white'
  },
  urgente: {
    label: 'Urgente',
    textClass: 'text-rose-700',
    surfaceClass: 'bg-rose-50/80',
    borderClass: 'border-rose-200',
    buttonClass: 'bg-rose-600 hover:bg-rose-700 text-white'
  }
};

export function hasUnsafePlainTextMarkup(value: string): boolean {
  return /<[^>]*>/.test(value) || /javascript\s*:/i.test(value) || /\bon[a-z]+\s*=/i.test(value);
}

export function isoToDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export function datetimeLocalToIso(val: string): string | null {
  const trimmed = String(val || '').trim();
  if (!trimmed) return null;
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

export function formatPopupDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('es-ES', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function formatPopupTargets(popup: Pick<TeacherPopupConfig, 'todosLosNiveles' | 'paraNivel1' | 'paraNivel2' | 'paraNivel3'>): string {
  if (popup.todosLosNiveles) return 'Todos los alumnos';
  const levels: string[] = [];
  if (popup.paraNivel1) levels.push('Nivel 1');
  if (popup.paraNivel2) levels.push('Nivel 2');
  if (popup.paraNivel3) levels.push('Nivel 3');
  return levels.length > 0 ? levels.join(', ') : 'Sin niveles';
}

export function formatPopupStatus(popup: Pick<TeacherPopupConfig, 'activo' | 'retirado'>): {
  label: string;
  textClass: string;
} {
  if (popup.retirado) {
    return { label: 'Retirado', textClass: 'text-slate-500' };
  }
  if (popup.activo) {
    return { label: 'Activo', textClass: 'text-emerald-700' };
  }
  return { label: 'Inactivo', textClass: 'text-amber-700' };
}

export function validateTeacherPopupForm(
  form: TeacherPopupFormState
): { ok: true; payload: TeacherPopupPayload } | { ok: false; error: string } {
  const titulo = form.titulo.trim();
  if (!titulo) {
    return { ok: false, error: 'El título del aviso es obligatorio.' };
  }
  if (titulo.length > 160) {
    return { ok: false, error: 'El título no puede superar los 160 caracteres.' };
  }
  if (hasUnsafePlainTextMarkup(titulo)) {
    return { ok: false, error: 'El título debe ser texto plano y no puede contener etiquetas ni código HTML.' };
  }

  const mensaje = form.mensaje.trim();
  if (!mensaje) {
    return { ok: false, error: 'El mensaje del aviso es obligatorio.' };
  }
  if (mensaje.length > 5000) {
    return { ok: false, error: 'El mensaje no puede superar los 5.000 caracteres.' };
  }
  if (hasUnsafePlainTextMarkup(mensaje)) {
    return { ok: false, error: 'El mensaje debe ser texto plano y no puede contener etiquetas ni código HTML.' };
  }

  const textoBoton = form.textoBoton.trim() || 'Entendido';
  if (textoBoton.length > 60) {
    return { ok: false, error: 'El texto del botón no puede superar los 60 caracteres.' };
  }
  if (hasUnsafePlainTextMarkup(textoBoton)) {
    return { ok: false, error: 'El texto del botón debe ser texto plano y no puede contener etiquetas ni código HTML.' };
  }

  if (form.tipo !== 'informativo' && form.tipo !== 'importante' && form.tipo !== 'urgente') {
    return { ok: false, error: 'Selecciona un tipo de aviso válido.' };
  }

  const maxRaw = form.maxApariciones.trim();
  const maxApariciones = Number(maxRaw);
  if (!maxRaw || !Number.isInteger(maxApariciones) || maxApariciones < 1 || maxApariciones > 50) {
    return { ok: false, error: 'El número máximo de apariciones debe ser un entero entre 1 y 50.' };
  }

  const todosLosNiveles = Boolean(form.todosLosNiveles);
  const paraNivel1 = todosLosNiveles ? false : Boolean(form.paraNivel1);
  const paraNivel2 = todosLosNiveles ? false : Boolean(form.paraNivel2);
  const paraNivel3 = todosLosNiveles ? false : Boolean(form.paraNivel3);

  if (!todosLosNiveles && !paraNivel1 && !paraNivel2 && !paraNivel3) {
    return {
      ok: false,
      error: 'Selecciona al menos un nivel destinatario o marca «Todos los alumnos».'
    };
  }

  const startRaw = form.fechaInicio.trim();
  const endRaw = form.fechaFin.trim();
  const fechaInicio = startRaw ? datetimeLocalToIso(startRaw) : null;
  const fechaFin = endRaw ? datetimeLocalToIso(endRaw) : null;

  if (startRaw && !fechaInicio) {
    return { ok: false, error: 'La fecha de inicio no es válida.' };
  }
  if (endRaw && !fechaFin) {
    return { ok: false, error: 'La fecha de finalización no es válida.' };
  }
  if (fechaInicio && fechaFin && new Date(fechaFin).getTime() <= new Date(fechaInicio).getTime()) {
    return { ok: false, error: 'La fecha de finalización debe ser posterior a la fecha de inicio.' };
  }

  return {
    ok: true,
    payload: {
      titulo,
      mensaje,
      tipo: form.tipo,
      textoBoton,
      todosLosNiveles,
      paraNivel1,
      paraNivel2,
      paraNivel3,
      maxApariciones,
      fechaInicio,
      fechaFin
    }
  };
}

export function buildPopupPayloadFromConfig(
  popup: TeacherPopupConfig,
  resetCounters: boolean
): TeacherPopupPayload {
  return {
    titulo: popup.titulo,
    mensaje: popup.mensaje,
    tipo: popup.tipo,
    textoBoton: popup.textoBoton || 'Entendido',
    todosLosNiveles: Boolean(popup.todosLosNiveles),
    paraNivel1: popup.todosLosNiveles ? false : Boolean(popup.paraNivel1),
    paraNivel2: popup.todosLosNiveles ? false : Boolean(popup.paraNivel2),
    paraNivel3: popup.todosLosNiveles ? false : Boolean(popup.paraNivel3),
    maxApariciones: Number(popup.maxApariciones || 1),
    fechaInicio: popup.fechaInicio || null,
    fechaFin: popup.fechaFin || null,
    resetCounters
  };
}

export function extractPopupApiError(status: number, data: any, fallback: string): string {
  if (status === 401) {
    return data?.error || 'Tu sesión ha caducado o no es válida. Vuelve a iniciar sesión.';
  }
  if (status === 403) {
    return data?.error || 'Acceso denegado: esta operación está reservada al profesor.';
  }
  if (data && typeof data.error === 'string' && data.error.trim()) {
    return data.error;
  }
  return fallback;
}

interface TeacherPopupsManagementProps {
  currentUser: User;
}

export default function TeacherPopupsManagement({ currentUser }: TeacherPopupsManagementProps) {
  const [popups, setPopups] = useState<TeacherPopupConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [activePanel, setActivePanel] = useState<ActivePanel>('list');
  const [editingPopup, setEditingPopup] = useState<TeacherPopupConfig | null>(null);
  const [form, setForm] = useState<TeacherPopupFormState>(INITIAL_FORM_STATE);
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyPopupId, setBusyPopupId] = useState<string | null>(null);

  // Explicit confirmation dialogs (retire / reset counters)
  const [confirmAction, setConfirmAction] = useState<
    | { type: 'retire'; popup: TeacherPopupConfig }
    | { type: 'reset_counters'; popup: TeacherPopupConfig }
    | null
  >(null);

  // Statistics view state
  const [statsPopup, setStatsPopup] = useState<TeacherPopupConfig | null>(null);
  const [statsVersion, setStatsVersion] = useState<number>(1);
  const [statsCurrentVersion, setStatsCurrentVersion] = useState<number>(1);
  const [statsViews, setStatsViews] = useState<TeacherPopupViewStat[]>([]);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState('');
  const [statsSearch, setStatsSearch] = useState('');
  const [statsSortField, setStatsSortField] = useState<StatsSortField>('ultimaVistaAt');
  const [statsSortDir, setStatsSortDir] = useState<'asc' | 'desc'>('desc');

  const isMountedRef = useRef(true);
  const submitLockRef = useRef(false);
  const actionLockRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const sessionToken = currentUser?.sessionToken;

  const fetchPopups = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await authFetch('/api/teacher/popups', { method: 'GET' }, sessionToken);
      const data = await res.json().catch(() => null);
      if (!isMountedRef.current) return;
      if (!res.ok) {
        setErrorMsg(extractPopupApiError(res.status, data, 'No se pudieron cargar los avisos emergentes.'));
        return;
      }
      setPopups(Array.isArray(data?.popups) ? data.popups : []);
    } catch (err: any) {
      if (!isMountedRef.current) return;
      setErrorMsg(err?.message ? `Error de conexión: ${err.message}` : 'Error de conexión al cargar los avisos.');
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [sessionToken]);

  useEffect(() => {
    void fetchPopups();
  }, [fetchPopups]);

  const fetchStats = useCallback(
    async (popup: TeacherPopupConfig, versionToLoad: number) => {
      setStatsLoading(true);
      setStatsError('');
      try {
        const res = await authFetch(
          `/api/teacher/popups/${encodeURIComponent(popup.id)}/views?version=${encodeURIComponent(String(versionToLoad))}`,
          { method: 'GET' },
          sessionToken
        );
        const data = await res.json().catch(() => null);
        if (!isMountedRef.current) return;
        if (!res.ok) {
          setStatsError(extractPopupApiError(res.status, data, 'No se pudieron consultar las estadísticas del aviso.'));
          setStatsViews([]);
          return;
        }
        setStatsCurrentVersion(Number(data?.currentVersion || popup.version || 1));
        setStatsVersion(Number(data?.queriedVersion || versionToLoad));
        setStatsViews(Array.isArray(data?.views) ? data.views : []);
      } catch (err: any) {
        if (!isMountedRef.current) return;
        setStatsError(err?.message ? `Error de conexión: ${err.message}` : 'Error de conexión al consultar estadísticas.');
        setStatsViews([]);
      } finally {
        if (isMountedRef.current) {
          setStatsLoading(false);
        }
      }
    },
    [sessionToken]
  );

  const openCreateForm = () => {
    setErrorMsg('');
    setSuccessMsg('');
    setFormError('');
    setEditingPopup(null);
    setForm(INITIAL_FORM_STATE);
    setActivePanel('create');
  };

  const openEditForm = (popup: TeacherPopupConfig) => {
    if (popup.retirado) return;
    setErrorMsg('');
    setSuccessMsg('');
    setFormError('');
    setEditingPopup(popup);
    setForm({
      titulo: popup.titulo,
      mensaje: popup.mensaje,
      tipo: popup.tipo,
      textoBoton: popup.textoBoton || 'Entendido',
      todosLosNiveles: Boolean(popup.todosLosNiveles),
      paraNivel1: popup.todosLosNiveles ? false : Boolean(popup.paraNivel1),
      paraNivel2: popup.todosLosNiveles ? false : Boolean(popup.paraNivel2),
      paraNivel3: popup.todosLosNiveles ? false : Boolean(popup.paraNivel3),
      maxApariciones: String(popup.maxApariciones || 1),
      fechaInicio: isoToDatetimeLocal(popup.fechaInicio),
      fechaFin: isoToDatetimeLocal(popup.fechaFin)
    });
    setActivePanel('edit');
  };

  const openStatsPanel = (popup: TeacherPopupConfig) => {
    setErrorMsg('');
    setSuccessMsg('');
    setStatsSearch('');
    setStatsPopup(popup);
    setStatsCurrentVersion(popup.version || 1);
    setStatsVersion(popup.version || 1);
    setActivePanel('stats');
    void fetchStats(popup, popup.version || 1);
  };

  const handleToggleAllLevels = (checked: boolean) => {
    setForm((prev) => ({
      ...prev,
      todosLosNiveles: checked,
      paraNivel1: checked ? false : prev.paraNivel1,
      paraNivel2: checked ? false : prev.paraNivel2,
      paraNivel3: checked ? false : prev.paraNivel3
    }));
  };

  const handleToggleLevel = (levelKey: 'paraNivel1' | 'paraNivel2' | 'paraNivel3', checked: boolean) => {
    setForm((prev) => ({
      ...prev,
      todosLosNiveles: checked ? false : prev.todosLosNiveles,
      [levelKey]: checked
    }));
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;

    setFormError('');
    setErrorMsg('');
    setSuccessMsg('');

    const validation = validateTeacherPopupForm(form);
    if ('error' in validation) {
      setFormError(validation.error);
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);

    try {
      const isEditing = activePanel === 'edit' && editingPopup !== null;
      const url = isEditing
        ? `/api/teacher/popups/${encodeURIComponent(editingPopup.id)}`
        : '/api/teacher/popups';
      const method = isEditing ? 'PUT' : 'POST';
      const bodyPayload: TeacherPopupPayload = isEditing
        ? { ...validation.payload, resetCounters: false }
        : validation.payload;

      const res = await authFetch(
        url,
        {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyPayload)
        },
        sessionToken
      );
      const data = await res.json().catch(() => null);
      if (!isMountedRef.current) return;

      if (!res.ok) {
        setFormError(
          extractPopupApiError(
            res.status,
            data,
            isEditing ? 'No se pudo actualizar el aviso emergente.' : 'No se pudo crear el aviso emergente.'
          )
        );
        return;
      }

      const savedPopup: TeacherPopupConfig | undefined = data?.popup;
      if (savedPopup) {
        setPopups((prev) => {
          if (isEditing) {
            return prev.map((p) => (p.id === savedPopup.id ? savedPopup : p));
          }
          return [savedPopup, ...prev];
        });
      } else {
        await fetchPopups();
      }

      setSuccessMsg(
        isEditing
          ? 'Aviso actualizado correctamente sin reiniciar los contadores de visualización.'
          : 'Aviso creado en estado inactivo. Puedes activarlo cuando quieras que aparezca a los alumnos.'
      );
      setEditingPopup(null);
      setActivePanel('list');
    } catch (err: any) {
      if (!isMountedRef.current) return;
      setFormError(err?.message ? `Error de conexión: ${err.message}` : 'Error de conexión al guardar el aviso.');
    } finally {
      submitLockRef.current = false;
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const handleToggleStatus = async (popup: TeacherPopupConfig) => {
    if (popup.retirado || actionLockRef.current.has(popup.id)) return;
    actionLockRef.current.add(popup.id);
    setBusyPopupId(popup.id);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const nextActive = !popup.activo;
      const res = await authFetch(
        `/api/teacher/popups/${encodeURIComponent(popup.id)}/status`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ activo: nextActive })
        },
        sessionToken
      );
      const data = await res.json().catch(() => null);
      if (!isMountedRef.current) return;
      if (!res.ok) {
        setErrorMsg(extractPopupApiError(res.status, data, 'No se pudo cambiar el estado del aviso.'));
        return;
      }
      if (data?.popup) {
        setPopups((prev) => prev.map((p) => (p.id === popup.id ? data.popup : p)));
      } else {
        await fetchPopups();
      }
      setSuccessMsg(nextActive ? 'Aviso activado correctamente.' : 'Aviso desactivado correctamente.');
    } catch (err: any) {
      if (!isMountedRef.current) return;
      setErrorMsg(err?.message ? `Error de conexión: ${err.message}` : 'Error de conexión al cambiar el estado.');
    } finally {
      actionLockRef.current.delete(popup.id);
      if (isMountedRef.current) {
        setBusyPopupId(null);
      }
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmAction) return;
    const target = confirmAction.popup;
    if (actionLockRef.current.has(target.id)) return;

    actionLockRef.current.add(target.id);
    setBusyPopupId(target.id);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      if (confirmAction.type === 'retire') {
        const res = await authFetch(
          `/api/teacher/popups/${encodeURIComponent(target.id)}/retire`,
          { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) },
          sessionToken
        );
        const data = await res.json().catch(() => null);
        if (!isMountedRef.current) return;
        if (!res.ok) {
          setErrorMsg(extractPopupApiError(res.status, data, 'No se pudo retirar el aviso.'));
          return;
        }
        if (data?.popup) {
          setPopups((prev) => prev.map((p) => (p.id === target.id ? data.popup : p)));
        } else {
          await fetchPopups();
        }
        setSuccessMsg('Aviso retirado definitivamente. Seguirá disponible para consulta histórica.');
      } else {
        const payload = buildPopupPayloadFromConfig(target, true);
        const res = await authFetch(
          `/api/teacher/popups/${encodeURIComponent(target.id)}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          },
          sessionToken
        );
        const data = await res.json().catch(() => null);
        if (!isMountedRef.current) return;
        if (!res.ok) {
          setErrorMsg(extractPopupApiError(res.status, data, 'No se pudieron reiniciar los contadores del aviso.'));
          return;
        }
        const updatedPopup: TeacherPopupConfig | undefined = data?.popup;
        if (updatedPopup) {
          setPopups((prev) => prev.map((p) => (p.id === target.id ? updatedPopup : p)));
          if (statsPopup && statsPopup.id === target.id) {
            setStatsPopup(updatedPopup);
            setStatsCurrentVersion(updatedPopup.version);
            setStatsVersion(updatedPopup.version);
            void fetchStats(updatedPopup, updatedPopup.version);
          }
        } else {
          await fetchPopups();
        }
        setSuccessMsg(
          `Contadores reiniciados correctamente (ahora versión ${updatedPopup?.version ?? target.version + 1}). El histórico de versiones anteriores se conserva.`
        );
      }
      setConfirmAction(null);
    } catch (err: any) {
      if (!isMountedRef.current) return;
      setErrorMsg(err?.message ? `Error de conexión: ${err.message}` : 'Error de conexión al ejecutar la operación.');
    } finally {
      actionLockRef.current.delete(target.id);
      if (isMountedRef.current) {
        setBusyPopupId(null);
      }
    }
  };

  const handleSortStats = (field: StatsSortField) => {
    if (statsSortField === field) {
      setStatsSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setStatsSortField(field);
      setStatsSortDir(field === 'alumnoNombre' ? 'asc' : 'desc');
    }
  };

  const counts = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let retired = 0;
    for (const p of popups) {
      if (p.retirado) retired++;
      else if (p.activo) active++;
      else inactive++;
    }
    return { all: popups.length, active, inactive, retired };
  }, [popups]);

  const filteredPopups = useMemo(() => {
    return popups.filter((p) => {
      if (statusFilter === 'active') return p.activo && !p.retirado;
      if (statusFilter === 'inactive') return !p.activo && !p.retirado;
      if (statusFilter === 'retired') return p.retirado;
      return true;
    });
  }, [popups, statusFilter]);

  const sortedStatsViews = useMemo(() => {
    const query = statsSearch.trim().toLowerCase();
    const filtered = query
      ? statsViews.filter(
          (v) =>
            (v.alumnoNombre || '').toLowerCase().includes(query) ||
            (v.alumnoId || '').toLowerCase().includes(query)
        )
      : statsViews;

    const dir = statsSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (statsSortField) {
        case 'alumnoNombre':
          return (a.alumnoNombre || a.alumnoId).localeCompare(b.alumnoNombre || b.alumnoId, 'es') * dir;
        case 'nivel':
          return ((a.nivel ?? -1) - (b.nivel ?? -1)) * dir;
        case 'vecesMostrado':
          return (a.vecesMostrado - b.vecesMostrado) * dir;
        case 'confirmado':
          return (Number(a.confirmado) - Number(b.confirmado)) * dir;
        case 'primeraVistaAt':
        case 'ultimaVistaAt':
        case 'confirmadoAt': {
          const ta = a[statsSortField] ? new Date(a[statsSortField] as string).getTime() : 0;
          const tb = b[statsSortField] ? new Date(b[statsSortField] as string).getTime() : 0;
          return (ta - tb) * dir;
        }
      }
    });
  }, [statsViews, statsSearch, statsSortField, statsSortDir]);

  const previewMeta = POPUP_TYPE_META[form.tipo];

  const versionOptions = useMemo(() => {
    const maxV = Math.max(1, statsCurrentVersion, statsPopup?.version || 1);
    const arr: number[] = [];
    for (let v = maxV; v >= 1; v--) arr.push(v);
    return arr;
  }, [statsCurrentVersion, statsPopup]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-amber-600 shrink-0" />
            <span>Avisos emergentes</span>
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Configura mensajes que aparecerán a los alumnos al iniciar sesión y consulta su seguimiento.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activePanel === 'list' ? (
            <>
              <button
                type="button"
                onClick={() => void fetchPopups()}
                disabled={loading}
                className="px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                <span>Actualizar</span>
              </button>
              <button
                type="button"
                onClick={openCreateForm}
                className="px-4 py-2 text-sm font-semibold text-white bg-amber-600 rounded-lg hover:bg-amber-700 transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Nuevo aviso</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setActivePanel('list');
                setEditingPopup(null);
                setFormError('');
              }}
              className="px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <X className="w-4 h-4" />
              <span>Volver al listado</span>
            </button>
          )}
        </div>
      </div>

      {/* Feedback banners */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 text-sm"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            aria-label="Cerrar error"
            className="text-rose-600 hover:text-rose-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-sm"
        >
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg('')}
            aria-label="Cerrar mensaje"
            className="text-emerald-600 hover:text-emerald-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* LIST PANEL */}
      {activePanel === 'list' && (
        <div className="space-y-4">
          {/* Interactive status filter tabs */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            {(
              [
                { key: 'all', label: `Todos (${counts.all})` },
                { key: 'active', label: `Activos (${counts.active})` },
                { key: 'inactive', label: `Inactivos (${counts.inactive})` },
                { key: 'retired', label: `Retirados (${counts.retired})` }
              ] as { key: StatusFilter; label: string }[]
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setStatusFilter(opt.key)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                  statusFilter === opt.key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="space-y-3 py-6">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="h-14 rounded-lg bg-slate-100 border border-slate-200/70" />
              ))}
            </div>
          ) : filteredPopups.length === 0 ? (
            <div className="border border-slate-200 rounded-xl p-10 text-center">
              <p className="text-sm font-medium text-slate-700">
                {popups.length === 0
                  ? 'Todavía no hay avisos emergentes configurados.'
                  : 'No hay avisos que coincidan con el filtro seleccionado.'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {popups.length === 0
                  ? 'Crea tu primer aviso para informar a los alumnos al iniciar sesión.'
                  : 'Prueba seleccionando otro estado en el filtro superior.'}
              </p>
              {popups.length === 0 && (
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="mt-4 px-4 py-2 text-sm font-semibold text-white bg-amber-600 rounded-lg hover:bg-amber-700 transition-colors cursor-pointer inline-flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  <span>Crear primer aviso</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden lg:block overflow-x-auto border border-slate-200 rounded-xl">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="py-3 px-4">Título</th>
                      <th className="py-3 px-3">Tipo</th>
                      <th className="py-3 px-3">Estado</th>
                      <th className="py-3 px-3">Destinatarios</th>
                      <th className="py-3 px-3 text-right">Máx. apariciones</th>
                      <th className="py-3 px-3">Vigencia</th>
                      <th className="py-3 px-3">Creado</th>
                      <th className="py-3 px-4 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {filteredPopups.map((popup) => {
                      const typeMeta = POPUP_TYPE_META[popup.tipo] || POPUP_TYPE_META.informativo;
                      const statusMeta = formatPopupStatus(popup);
                      const isBusy = busyPopupId === popup.id;
                      return (
                        <tr
                          key={popup.id}
                          className={`hover:bg-slate-50/70 transition-colors ${popup.retirado ? 'opacity-75' : ''}`}
                        >
                          <td className="py-3 px-4 max-w-[260px]">
                            <div className="font-semibold text-slate-900 truncate" title={popup.titulo}>
                              {popup.titulo}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                              Versión {popup.version}
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className={`text-xs font-semibold ${typeMeta.textClass}`}>
                              {typeMeta.label}
                            </span>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className={`text-xs font-semibold ${statusMeta.textClass}`}>
                              {statusMeta.label}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-700 whitespace-nowrap">
                            {formatPopupTargets(popup)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                            {popup.maxApariciones}
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                            {!popup.fechaInicio && !popup.fechaFin ? (
                              'Sin límite'
                            ) : (
                              <div>
                                <div>Desde: {formatPopupDate(popup.fechaInicio)}</div>
                                <div>Hasta: {formatPopupDate(popup.fechaFin)}</div>
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                            {formatPopupDate(popup.createdAt)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openStatsPanel(popup)}
                                disabled={isBusy}
                                title="Ver estadísticas"
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                              >
                                <BarChart3 className="w-3.5 h-3.5" />
                                <span>Seguimiento</span>
                              </button>
                              {!popup.retirado && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditForm(popup)}
                                    disabled={isBusy}
                                    title="Editar aviso"
                                    aria-label={`Editar ${popup.titulo}`}
                                    className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer disabled:opacity-50"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleStatus(popup)}
                                    disabled={isBusy}
                                    title={popup.activo ? 'Desactivar aviso' : 'Activar aviso'}
                                    aria-label={`${popup.activo ? 'Desactivar' : 'Activar'} ${popup.titulo}`}
                                    className={`p-1.5 border rounded-md cursor-pointer disabled:opacity-50 ${
                                      popup.activo
                                        ? 'text-amber-700 border-amber-200 hover:bg-amber-50'
                                        : 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                                    }`}
                                  >
                                    {popup.activo ? <PowerOff className="w-3.5 h-3.5" /> : <Power className="w-3.5 h-3.5" />}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmAction({ type: 'reset_counters', popup })}
                                    disabled={isBusy}
                                    title="Reiniciar contadores de visualizaciones"
                                    aria-label={`Reiniciar contadores de ${popup.titulo}`}
                                    className="p-1.5 text-sky-700 border border-sky-200 hover:bg-sky-50 rounded-md cursor-pointer disabled:opacity-50"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmAction({ type: 'retire', popup })}
                                    disabled={isBusy}
                                    title="Retirar aviso definitivamente"
                                    aria-label={`Retirar ${popup.titulo}`}
                                    className="p-1.5 text-rose-700 border border-rose-200 hover:bg-rose-50 rounded-md cursor-pointer disabled:opacity-50"
                                  >
                                    <Archive className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile / tablet stacked rows */}
              <div className="lg:hidden divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                {filteredPopups.map((popup) => {
                  const typeMeta = POPUP_TYPE_META[popup.tipo] || POPUP_TYPE_META.informativo;
                  const statusMeta = formatPopupStatus(popup);
                  const isBusy = busyPopupId === popup.id;
                  return (
                    <div key={popup.id} className={`p-4 space-y-3 ${popup.retirado ? 'opacity-75' : ''}`}>
                      <div className="space-y-1">
                        <div className="font-semibold text-slate-900">{popup.titulo}</div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 tabular-nums">
                          <span className={`font-semibold ${typeMeta.textClass}`}>{typeMeta.label}</span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-semibold ${statusMeta.textClass}`}>{statusMeta.label}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatPopupTargets(popup)}</span>
                          <span aria-hidden="true">·</span>
                          <span>Máx. {popup.maxApariciones}</span>
                          <span aria-hidden="true">·</span>
                          <span>v{popup.version}</span>
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {!popup.fechaInicio && !popup.fechaFin
                            ? 'Vigencia: Sin límite'
                            : `Vigencia: ${formatPopupDate(popup.fechaInicio)} — ${formatPopupDate(popup.fechaFin)}`}
                        </div>
                        <div className="text-xs text-slate-400 tabular-nums">
                          Creado: {formatPopupDate(popup.createdAt)}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => openStatsPanel(popup)}
                          disabled={isBusy}
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <BarChart3 className="w-3.5 h-3.5" />
                          <span>Seguimiento</span>
                        </button>
                        {!popup.retirado && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditForm(popup)}
                              disabled={isBusy}
                              className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Editar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleStatus(popup)}
                              disabled={isBusy}
                              className={`px-3 py-1.5 text-xs font-medium border rounded-md cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50 ${
                                popup.activo
                                  ? 'text-amber-700 border-amber-200 hover:bg-amber-50'
                                  : 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                              }`}
                            >
                              {popup.activo ? <PowerOff className="w-3.5 h-3.5" /> : <Power className="w-3.5 h-3.5" />}
                              <span>{popup.activo ? 'Desactivar' : 'Activar'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmAction({ type: 'reset_counters', popup })}
                              disabled={isBusy}
                              className="px-3 py-1.5 text-xs font-medium text-sky-700 border border-sky-200 hover:bg-sky-50 rounded-md cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Reiniciar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmAction({ type: 'retire', popup })}
                              disabled={isBusy}
                              className="px-3 py-1.5 text-xs font-medium text-rose-700 border border-rose-200 hover:bg-rose-50 rounded-md cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>Retirar</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* CREATE / EDIT FORM + LIVE PREVIEW */}
      {(activePanel === 'create' || activePanel === 'edit') && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => void handleSubmitForm(e)}
            noValidate
            className="xl:col-span-7 space-y-6 border border-slate-200 rounded-xl p-5 bg-white"
          >
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {activePanel === 'edit' ? 'Editar aviso emergente' : 'Crear nuevo aviso emergente'}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                {activePanel === 'edit'
                  ? `Guardar cambios conserva el contador actual de visualizaciones (versión ${editingPopup?.version ?? 1}). Para reiniciar contadores usa la acción «Reiniciar contadores» en el listado.`
                  : 'El aviso se creará inactivo para que puedas revisarlo antes de mostrarlo a los alumnos.'}
              </p>
            </div>

            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2 p-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 text-sm"
              >
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {/* Content */}
            <fieldset className="space-y-4 border-t border-slate-100 pt-4">
              <legend className="text-xs font-semibold text-slate-700">Contenido</legend>

              <div>
                <label htmlFor="popup-titulo" className="block text-sm font-medium text-slate-800 mb-1">
                  Título del aviso
                </label>
                <input
                  id="popup-titulo"
                  type="text"
                  maxLength={160}
                  value={form.titulo}
                  onChange={(e) => setForm((prev) => ({ ...prev, titulo: e.target.value }))}
                  placeholder="Ej.: Recordatorio de cierre fiscal"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                <div className="text-[11px] text-slate-400 mt-1 text-right tabular-nums">
                  {form.titulo.length}/160
                </div>
              </div>

              <div>
                <label htmlFor="popup-mensaje" className="block text-sm font-medium text-slate-800 mb-1">
                  Mensaje
                </label>
                <textarea
                  id="popup-mensaje"
                  rows={5}
                  maxLength={5000}
                  value={form.mensaje}
                  onChange={(e) => setForm((prev) => ({ ...prev, mensaje: e.target.value }))}
                  placeholder="Escribe el texto que leerán los alumnos (texto plano, sin etiquetas HTML)."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 resize-y"
                />
                <div className="text-[11px] text-slate-400 mt-1 text-right tabular-nums">
                  {form.mensaje.length}/5000
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="popup-tipo" className="block text-sm font-medium text-slate-800 mb-1">
                    Tipo de aviso
                  </label>
                  <select
                    id="popup-tipo"
                    value={form.tipo}
                    onChange={(e) => setForm((prev) => ({ ...prev, tipo: e.target.value as TeacherPopupType }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="informativo">Informativo</option>
                    <option value="importante">Importante</option>
                    <option value="urgente">Urgente</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="popup-boton" className="block text-sm font-medium text-slate-800 mb-1">
                    Texto del botón de confirmación
                  </label>
                  <input
                    id="popup-boton"
                    type="text"
                    maxLength={60}
                    value={form.textoBoton}
                    onChange={(e) => setForm((prev) => ({ ...prev, textoBoton: e.target.value }))}
                    placeholder="Entendido"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>
            </fieldset>

            {/* Targets */}
            <fieldset className="space-y-3 border-t border-slate-100 pt-4">
              <legend className="text-xs font-semibold text-slate-700">Destinatarios</legend>

              <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={form.todosLosNiveles}
                  onChange={(e) => handleToggleAllLevels(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span className="font-medium">Todos los alumnos (L1, L2 y L3)</span>
              </label>

              <div className="flex flex-wrap gap-5 pl-1 pt-1">
                {(
                  [
                    { key: 'paraNivel1', label: 'Solo nivel 1' },
                    { key: 'paraNivel2', label: 'Solo nivel 2' },
                    { key: 'paraNivel3', label: 'Solo nivel 3' }
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className={`flex items-center gap-2 text-sm cursor-pointer select-none ${
                      form.todosLosNiveles ? 'text-slate-400' : 'text-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={!form.todosLosNiveles && form[item.key]}
                      disabled={form.todosLosNiveles}
                      onChange={(e) => handleToggleLevel(item.key, e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500 disabled:opacity-50"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
              <p className="text-xs text-slate-500">
                La opción «Todos los alumnos» es incompatible con la selección individual de niveles.
              </p>
            </fieldset>

            {/* Max appearances */}
            <fieldset className="space-y-2 border-t border-slate-100 pt-4">
              <legend className="text-xs font-semibold text-slate-700">Número de apariciones</legend>
              <div className="max-w-[180px]">
                <label htmlFor="popup-max" className="block text-sm font-medium text-slate-800 mb-1">
                  Máximo por alumno (1–50)
                </label>
                <input
                  id="popup-max"
                  type="number"
                  min={1}
                  max={50}
                  step={1}
                  value={form.maxApariciones}
                  onChange={(e) => setForm((prev) => ({ ...prev, maxApariciones: e.target.value }))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Indica cuántas veces puede mostrarse el aviso a cada alumno al iniciar sesión (no cuántas veces debe confirmarlo). Pulsar «{form.textoBoton.trim() || 'Entendido'}» no impide que vuelva a aparecer mientras no alcance este máximo.
              </p>
            </fieldset>

            {/* Schedule */}
            <fieldset className="space-y-3 border-t border-slate-100 pt-4">
              <legend className="text-xs font-semibold text-slate-700">Vigencia opcional</legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="popup-inicio" className="block text-sm font-medium text-slate-800 mb-1">
                    Fecha y hora de inicio
                  </label>
                  <input
                    id="popup-inicio"
                    type="datetime-local"
                    value={form.fechaInicio}
                    onChange={(e) => setForm((prev) => ({ ...prev, fechaInicio: e.target.value }))}
                    className="w-full px-3 py-2 text-sm tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label htmlFor="popup-fin" className="block text-sm font-medium text-slate-800 mb-1">
                    Fecha y hora de finalización
                  </label>
                  <input
                    id="popup-fin"
                    type="datetime-local"
                    value={form.fechaFin}
                    onChange={(e) => setForm((prev) => ({ ...prev, fechaFin: e.target.value }))}
                    className="w-full px-3 py-2 text-sm tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>
              <p className="text-xs text-slate-500">
                Si dejas ambos campos vacíos, el aviso no tendrá límite temporal y dependerá únicamente de su estado activo.
              </p>
            </fieldset>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setActivePanel('list');
                  setEditingPopup(null);
                  setFormError('');
                }}
                disabled={isSubmitting}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2 text-sm font-semibold text-white bg-amber-600 rounded-lg hover:bg-amber-700 transition-colors cursor-pointer disabled:opacity-60"
              >
                {isSubmitting
                  ? 'Guardando...'
                  : activePanel === 'edit'
                  ? 'Guardar cambios'
                  : 'Crear aviso'}
              </button>
            </div>
          </form>

          {/* Local Live Preview (ZERO network calls) */}
          <aside className="xl:col-span-5 space-y-3" aria-label="Vista previa del aviso">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="font-semibold flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-slate-500" />
                <span>Vista previa aproximada</span>
              </span>
              <span className="text-slate-400">No registra visualizaciones</span>
            </div>

            <div className={`border rounded-xl p-6 ${previewMeta.borderClass} ${previewMeta.surfaceClass}`}>
              <div className={`inline-flex items-center gap-1.5 text-xs font-semibold mb-3 ${previewMeta.textClass}`}>
                {form.tipo === 'urgente' ? (
                  <AlertTriangle className="w-4 h-4" />
                ) : form.tipo === 'importante' ? (
                  <Clock className="w-4 h-4" />
                ) : (
                  <Info className="w-4 h-4" />
                )}
                <span>Aviso {previewMeta.label.toLowerCase()}</span>
              </div>

              <h4 className="text-lg font-bold text-slate-900 break-words">
                {form.titulo.trim() || 'Título del aviso'}
              </h4>

              <p className="text-sm text-slate-700 mt-3 whitespace-pre-line break-words leading-relaxed">
                {form.mensaje.trim() || 'Aquí aparecerá el contenido del mensaje que verán los alumnos al iniciar sesión.'}
              </p>

              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  aria-disabled="true"
                  onClick={(e) => e.preventDefault()}
                  className={`px-5 py-2 text-sm font-semibold rounded-lg transition-colors cursor-default ${previewMeta.buttonClass}`}
                >
                  {form.textoBoton.trim() || 'Entendido'}
                </button>
              </div>
            </div>

            <div className="text-xs text-slate-500 space-y-1 pt-1">
              <div>
                Destinatarios:{' '}
                <span className="font-medium text-slate-700">
                  {formatPopupTargets({
                    todosLosNiveles: form.todosLosNiveles,
                    paraNivel1: form.paraNivel1,
                    paraNivel2: form.paraNivel2,
                    paraNivel3: form.paraNivel3
                  })}
                </span>
              </div>
              <div className="tabular-nums">
                Máximo por alumno: <span className="font-medium text-slate-700">{form.maxApariciones || '1'}</span>
              </div>
              <div className="tabular-nums">
                Vigencia:{' '}
                <span className="font-medium text-slate-700">
                  {!form.fechaInicio && !form.fechaFin
                    ? 'Sin límite temporal'
                    : `${form.fechaInicio ? formatPopupDate(datetimeLocalToIso(form.fechaInicio)) : 'Inmediato'} — ${
                        form.fechaFin ? formatPopupDate(datetimeLocalToIso(form.fechaFin)) : 'Sin fecha fin'
                      }`}
                </span>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* STATISTICS PANEL */}
      {activePanel === 'stats' && statsPopup && (
        <div className="space-y-4 border border-slate-200 rounded-xl p-5 bg-white">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 break-words">
                Seguimiento: {statsPopup.titulo}
              </h3>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {POPUP_TYPE_META[statsPopup.tipo]?.label || statsPopup.tipo} · {formatPopupStatus(statsPopup).label} ·{' '}
                {formatPopupTargets(statsPopup)} · Máx. {statsPopup.maxApariciones}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <label htmlFor="stats-version-select" className="text-xs font-medium text-slate-600">
                Versión
              </label>
              <select
                id="stats-version-select"
                value={statsVersion}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setStatsVersion(v);
                  void fetchStats(statsPopup, v);
                }}
                className="px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300 rounded-md bg-white"
              >
                {versionOptions.map((v) => (
                  <option key={v} value={v}>
                    v{v} {v === statsCurrentVersion ? '(actual)' : '(histórica)'}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void fetchStats(statsPopup, statsVersion)}
                disabled={statsLoading}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${statsLoading ? 'animate-spin' : ''}`} />
                <span>Actualizar</span>
              </button>

              {!statsPopup.retirado && (
                <button
                  type="button"
                  onClick={() => setConfirmAction({ type: 'reset_counters', popup: statsPopup })}
                  disabled={busyPopupId === statsPopup.id}
                  className="px-3 py-1.5 text-xs font-medium text-sky-700 border border-sky-200 rounded-md hover:bg-sky-50 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reiniciar contadores</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="relative w-full sm:max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={statsSearch}
                onChange={(e) => setStatsSearch(e.target.value)}
                placeholder="Buscar por alumno o ID..."
                className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              {sortedStatsViews.length} {sortedStatsViews.length === 1 ? 'registro' : 'registros'} en versión {statsVersion}
            </div>
          </div>

          {statsError && (
            <div
              role="alert"
              className="flex items-start gap-2 p-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 text-sm"
            >
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{statsError}</span>
            </div>
          )}

          {statsLoading ? (
            <div className="space-y-2 py-4">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="h-10 rounded-md bg-slate-100" />
              ))}
            </div>
          ) : sortedStatsViews.length === 0 ? (
            <div className="border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
              {statsViews.length === 0
                ? 'Ningún alumno ha visualizado todavía esta versión del aviso.'
                : 'No se encontraron alumnos que coincidan con la búsqueda.'}
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600">
                  <tr>
                    {(
                      [
                        { field: 'alumnoNombre', label: 'Alumno', align: 'left' },
                        { field: 'nivel', label: 'Nivel', align: 'left' },
                        { field: 'vecesMostrado', label: 'Visualizaciones', align: 'right' },
                        { field: 'confirmado', label: 'Confirmado', align: 'left' },
                        { field: 'primeraVistaAt', label: 'Primera vista', align: 'left' },
                        { field: 'ultimaVistaAt', label: 'Última vista', align: 'left' },
                        { field: 'confirmadoAt', label: 'Fecha confirmación', align: 'left' }
                      ] as { field: StatsSortField; label: string; align: 'left' | 'right' }[]
                    ).map((col) => (
                      <th
                        key={col.field}
                        className={`py-2.5 px-3 whitespace-nowrap ${col.align === 'right' ? 'text-right' : 'text-left'}`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSortStats(col.field)}
                          className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                        >
                          <span>{col.label}</span>
                          <ArrowUpDown className={`w-3 h-3 ${statsSortField === col.field ? 'text-amber-600' : 'text-slate-400'}`} />
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {sortedStatsViews.map((row) => {
                    const displayName =
                      row.alumnoNombre && row.alumnoNombre.trim()
                        ? row.alumnoNombre
                        : `ID: ${row.alumnoId || 'desconocido'}`;
                    const showFallbackId = !row.alumnoNombre || row.alumnoNombre === row.alumnoId;
                    return (
                      <tr key={`${row.alumnoId}-${row.avisoVersion}`} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">{displayName}</div>
                          {showFallbackId && (
                            <div className="text-[11px] font-mono text-slate-400">{row.alumnoId}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-700 whitespace-nowrap tabular-nums">
                          {row.nivel !== null && row.nivel !== undefined ? `Nivel ${row.nivel}` : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-900 tabular-nums whitespace-nowrap">
                          {row.vecesMostrado}
                        </td>
                        <td className="py-2.5 px-3 text-xs font-semibold whitespace-nowrap">
                          <span className={row.confirmado ? 'text-emerald-700' : 'text-slate-500'}>
                            {row.confirmado ? 'Sí' : 'No'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                          {formatPopupDate(row.primeraVistaAt)}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                          {formatPopupDate(row.ultimaVistaAt)}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600 whitespace-nowrap tabular-nums">
                          {formatPopupDate(row.confirmadoAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Confirmation dialog (Retire / Reset Counters) */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="popup-confirm-title"
        >
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg max-w-md w-full p-6 space-y-4">
            <h3 id="popup-confirm-title" className="text-base font-bold text-slate-900">
              {confirmAction.type === 'retire'
                ? 'Retirar aviso definitivamente'
                : 'Reiniciar contadores de visualización'}
            </h3>

            {confirmAction.type === 'retire' ? (
              <p className="text-sm text-slate-600 leading-relaxed">
                ¿Seguro que deseas retirar <span className="font-semibold text-slate-900">«{confirmAction.popup.titulo}»</span>?
                Esta acción es irreversible: el aviso se desactivará y no podrá volver a activarse, aunque seguirá disponible para consulta histórica.
              </p>
            ) : (
              <p className="text-sm text-slate-600 leading-relaxed">
                ¿Seguro que deseas reiniciar los contadores de{' '}
                <span className="font-semibold text-slate-900">«{confirmAction.popup.titulo}»</span>? Se creará la{' '}
                <span className="font-semibold text-slate-900">versión {confirmAction.popup.version + 1}</span> para que todos los alumnos destinatarios puedan volver a verlo desde cero. Las estadísticas de la versión {confirmAction.popup.version} se conservarán.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                disabled={busyPopupId === confirmAction.popup.id}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmAction()}
                disabled={busyPopupId === confirmAction.popup.id}
                className={`px-4 py-2 text-sm font-semibold text-white rounded-lg cursor-pointer disabled:opacity-60 ${
                  confirmAction.type === 'retire'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-sky-700 hover:bg-sky-800'
                }`}
              >
                {busyPopupId === confirmAction.popup.id
                  ? 'Procesando...'
                  : confirmAction.type === 'retire'
                  ? 'Retirar definitivamente'
                  : 'Reiniciar contadores'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
