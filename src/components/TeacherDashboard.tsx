/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Users, Landmark, UserPlus, Coins, History, RotateCcw, 
  Trash2, Search, ArrowUpRight, ArrowDownLeft, 
  X, Plus, Minus, Settings, FileText, CheckCircle2, AlertTriangle, LogOut, KeyRound,
  Download, Upload, Database, RefreshCw, Edit, Edit3, Building2, Wrench, Package, Layers, Truck, Check, XCircle, ShieldCheck, Store,
  Copy, Wallet, Sparkles, Megaphone
} from 'lucide-react';
import { User, Transfer, SystemLog, PropertyAcquisition, MachineryAcquisition, RawMaterialAnnouncement, RawMaterialOrder } from '../types.js';
import TeacherLoanManagement from './TeacherLoanManagement.js';
import TeacherAssetsAndDebtsManagement from './TeacherAssetsAndDebtsManagement.js';
import TeacherDeferredPaymentsVerification from './TeacherDeferredPaymentsVerification.js';
import TeacherScrewdriverListingsManagement from './TeacherScrewdriverListingsManagement.js';
import TeacherPopupsManagement from './TeacherPopupsManagement.js';
import { ChangePasswordModal } from './ChangePasswordModal.js';
import Footer from './Footer.js';
import { formatNumber } from '../lib/formatters.js';

const PLACEHOLDER_TEACHER_IBAN = 'ES000000000000000000';

function normalizeTeacherIban(raw: string): string {
  return String(raw || '').replace(/\s+/g, '').toUpperCase();
}

function formatTeacherIban(raw: string): string {
  const clean = normalizeTeacherIban(raw);
  return clean.replace(/(.{4})/g, '$1 ').trim();
}

function validateTeacherIbanVisual(raw: string): { valid: boolean; normalized: string; error?: string } {
  const normalized = normalizeTeacherIban(raw);
  if (!normalized) {
    return { valid: false, normalized: '', error: 'Introduce un IBAN español válido de 24 caracteres.' };
  }
  if (normalized === PLACEHOLDER_TEACHER_IBAN) {
    return { valid: false, normalized, error: `El IBAN marcador ${PLACEHOLDER_TEACHER_IBAN} no es válido para recibir transferencias.` };
  }
  if (!/^[A-Z0-9]+$/.test(normalized)) {
    return { valid: false, normalized, error: 'El IBAN contiene caracteres no permitidos. Solo se admiten letras y números.' };
  }
  if (!normalized.startsWith('ES')) {
    return { valid: false, normalized, error: 'El IBAN del profesor debe seguir el formato español (comenzar por ES).' };
  }
  if (normalized.length !== 24) {
    return { valid: false, normalized, error: `El IBAN español debe tener 24 caracteres (tiene ${normalized.length}).` };
  }
  if (!/^ES[0-9]{22}$/.test(normalized) || /^ES\d{2}0{20}$/.test(normalized)) {
    return { valid: false, normalized, error: 'Estructura de IBAN español inválida (ES seguido de 22 dígitos).' };
  }
  const rearranged = normalized.slice(4) + normalized.slice(0, 4);
  let remainder = 0;
  for (let i = 0; i < rearranged.length; i++) {
    const code = rearranged.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      remainder = (remainder * 10 + (code - 48)) % 97;
    } else if (code >= 65 && code <= 90) {
      const val = code - 55;
      remainder = (remainder * 10 + Math.floor(val / 10)) % 97;
      remainder = (remainder * 10 + (val % 10)) % 97;
    } else {
      return { valid: false, normalized, error: 'El IBAN contiene caracteres inválidos.' };
    }
  }
  if (remainder !== 1) {
    return { valid: false, normalized, error: 'Dígitos de control incorrectos según la verificación módulo 97 (ISO 13616).' };
  }
  return { valid: true, normalized };
}

type TeacherDashboardTab = 'students' | 'teacher_account' | 'assets' | 'transfers' | 'loans' | 'logs' | 'reset' | 'raw_materials' | 'verification' | 'screwdriver_listings' | 'popups';

interface TeacherDashboardProps {
  currentUser: User;
  initialTab?: TeacherDashboardTab;
  onLogout: () => void;
  onBackToHub?: () => void;
}

const TEACHER_PRODUCT_PRESETS = {
  hierro: {
    materialType: 'hierro' as const,
    title: 'Fragmentos de hierro',
    presentation: 'Pallet de 1.000 kg (Fragmentos)',
    description: 'Materia prima metálica de alta calidad para producción en línea de varilla y punta. Presentación en palet de 1.000 kg.',
    unitWeightKg: 1000,
    isPallet: true,
    defaultPrice: 450
  },
  plastico: {
    materialType: 'plastico' as const,
    title: 'Pellets de plástico',
    presentation: 'Pallet de 1.000 kg (40 sacos de 25 kg)',
    description: 'Polímero plástico en pellets para inyección de mangos. 40 sacos de 25 kg por palet (total 1.000 kg).',
    unitWeightKg: 1000,
    isPallet: true,
    defaultPrice: 380
  },
  epoxi: {
    materialType: 'epoxi' as const,
    title: 'Pegamento epoxi',
    presentation: 'Lata de 5 kg',
    description: 'Resina y pegamento epoxi bicomponente de grado industrial para ensamblaje final. Lata de 5 kg.',
    unitWeightKg: 5,
    isPallet: false,
    defaultPrice: 45
  }
};

type TeacherSyncResource =
  | 'users'
  | 'transfers'
  | 'logs'
  | 'supabaseStatus'
  | 'rmAnnouncements'
  | 'rmOrders'
  | 'teacherAccount';

const ALL_TEACHER_SYNC_RESOURCES: TeacherSyncResource[] = [
  'users',
  'transfers',
  'rmOrders',
  'rmAnnouncements',
  'logs',
  'supabaseStatus',
  'teacherAccount',
];

const TEACHER_RESOURCE_LABELS: Record<TeacherSyncResource, string> = {
  users: 'las cuentas de alumnos',
  transfers: 'las transferencias',
  logs: 'los registros de auditoría',
  supabaseStatus: 'el estado de Supabase',
  rmAnnouncements: 'los anuncios de materias primas',
  rmOrders: 'los pedidos de materias primas',
  teacherAccount: 'la cuenta bancaria del profesor',
};

function createResourceBooleanMap(initialValue: boolean): Record<TeacherSyncResource, boolean> {
  return {
    users: initialValue,
    transfers: initialValue,
    logs: initialValue,
    supabaseStatus: initialValue,
    rmAnnouncements: initialValue,
    rmOrders: initialValue,
    teacherAccount: initialValue,
  };
}

function createResourceNumberMap(initialValue: number): Record<TeacherSyncResource, number> {
  return {
    users: initialValue,
    transfers: initialValue,
    logs: initialValue,
    supabaseStatus: initialValue,
    rmAnnouncements: initialValue,
    rmOrders: initialValue,
    teacherAccount: initialValue,
  };
}

function createResourceErrorMap(): Record<TeacherSyncResource, string | null> {
  return {
    users: null,
    transfers: null,
    logs: null,
    supabaseStatus: null,
    rmAnnouncements: null,
    rmOrders: null,
    teacherAccount: null,
  };
}

function getTabRequiredResources(tab: TeacherDashboardTab): TeacherSyncResource[] {
  switch (tab) {
    case 'students':
    case 'assets':
      return ['users'];
    case 'transfers':
      return ['transfers'];
    case 'raw_materials':
      return ['rmOrders', 'rmAnnouncements', 'users'];
    case 'logs':
      return ['logs'];
    case 'reset':
      return ['supabaseStatus'];
    case 'teacher_account':
      return ['teacherAccount'];
    case 'loans':
    case 'verification':
    case 'screwdriver_listings':
    case 'popups':
      return [];
  }
}

export default function TeacherDashboard({ currentUser, initialTab, onLogout, onBackToHub }: TeacherDashboardProps) {
  const [activeTab, setActiveTab] = useState<TeacherDashboardTab>(initialTab || 'students');
  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);
  const [users, setUsers] = useState<User[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [logs, setLogs] = useState<SystemLog[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  // Raw Materials Teacher Management State
  const [rmAnnouncements, setRmAnnouncements] = useState<RawMaterialAnnouncement[]>([]);
  const [rmOrders, setRmOrders] = useState<RawMaterialOrder[]>([]);
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);
  const [editPriceInput, setEditPriceInput] = useState<string>('');

  // Raw Material Announcement Modal & Deletion State
  const [isAnnModalOpen, setIsAnnModalOpen] = useState(false);
  const [editingAnnFullId, setEditingAnnFullId] = useState<string | null>(null);
  const [annPreset, setAnnPreset] = useState<'hierro' | 'plastico' | 'epoxi' | 'custom'>('hierro');
  const [annTitle, setAnnTitle] = useState('Fragmentos de hierro');
  const [annPresentation, setAnnPresentation] = useState('Pallet de 1.000 kg (Fragmentos)');
  const [annDescription, setAnnDescription] = useState('Materia prima metálica de alta calidad para producción en línea de varilla y punta. Presentación en palet de 1.000 kg.');
  const [annPrice, setAnnPrice] = useState<number | string>(450);
  const [annStock, setAnnStock] = useState<number | string>('ilimitado');
  const [annUnitWeightKg, setAnnUnitWeightKg] = useState<number | string>(1000);
  const [annIsPallet, setAnnIsPallet] = useState(true);
  const [annMaterialType, setAnnMaterialType] = useState<'hierro' | 'plastico' | 'epoxi' | 'producto_final'>('hierro');
  const [annError, setAnnError] = useState('');
  const [isSubmittingAnn, setIsSubmittingAnn] = useState(false);

  // Deletion modal state for raw material announcement
  const [deletingAnn, setDeletingAnn] = useState<RawMaterialAnnouncement | null>(null);
  const [isDeletingAnn, setIsDeletingAnn] = useState(false);
  
  // Create user form state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [newUserUsername, setNewUserUsername] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserInitialBalance, setNewUserInitialBalance] = useState('1000');
  const [newUserLevel, setNewUserLevel] = useState<'1' | '2' | '3'>('1');
  const [createError, setCreateError] = useState('');
  const [createSuccess, setCreateSuccess] = useState('');

  // Balance adjustment modal state
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustAction, setAdjustAction] = useState<'add' | 'subtract' | 'set'>('add');
  const [adjustConcept, setAdjustConcept] = useState('');
  const [adjustError, setAdjustError] = useState('');

  // Edit user state
  const [editUserTarget, setEditUserTarget] = useState<User | null>(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editError, setEditError] = useState('');
  const [editSuccess, setEditSuccess] = useState('');
  const [isEditingUser, setIsEditingUser] = useState(false);

  // Reset simulation state
  const [resetKeepUsers, setResetKeepUsers] = useState(true);
  const [resetDefaultBalance, setResetDefaultBalance] = useState('1000');
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetSuccess, setResetSuccess] = useState('');

  // Password change modal state
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);

  // Delete user state
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [deleteError, setDeleteError] = useState('');

  // Backup and restore state
  const [backupSuccess, setBackupSuccess] = useState('');
  const [backupError, setBackupError] = useState('');
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [isInspectingBackup, setIsInspectingBackup] = useState(false);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);
  const [pendingRestorePayload, setPendingRestorePayload] = useState<any>(null);
  const [pendingRestoreFilename, setPendingRestoreFilename] = useState('');
  const [pendingRestoreSummary, setPendingRestoreSummary] = useState<{
    valid: boolean;
    format: 'v2_supabase_full' | 'legacy_v1_partial' | 'invalid';
    formatLabel: string;
    exportedAt: string | null;
    totalTables: number;
    totalRows: number;
    tableSummaries: Array<{ tableName: string; rowCount: number; empty: boolean; classification: string }>;
    errors: string[];
    warnings: string[];
    integrityVerified: boolean;
  } | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  // Supabase Status State
  const [supabaseStatus, setSupabaseStatus] = useState<{
    connected: boolean;
    cuentasCount?: number;
    movimientosCount?: number;
    dbUrlMasked?: string;
    message?: string;
    error?: string;
  } | null>(null);

  const [supabaseUrlInput, setSupabaseUrlInput] = useState('');
  const [isConnectingSupabase, setIsConnectingSupabase] = useState(false);
  const [supabaseMsg, setSupabaseMsg] = useState('');
  const [supabaseErr, setSupabaseErr] = useState('');

  // Teacher Bank Account (Phase 1)
  const [teacherAccount, setTeacherAccount] = useState<{
    id: string;
    name: string;
    balance: number;
    accountNumber: string;
  }>({
    id: 'profesor-1',
    name: currentUser.name || 'Profesor de Contabilidad',
    balance: Number(currentUser.balance || 0),
    accountNumber: currentUser.accountNumber || PLACEHOLDER_TEACHER_IBAN
  });
  const [teacherMovements, setTeacherMovements] = useState<Transfer[]>([]);
  const [teacherIbanInput, setTeacherIbanInput] = useState<string>(() =>
    formatTeacherIban(currentUser.accountNumber || PLACEHOLDER_TEACHER_IBAN)
  );
  const [teacherIbanPendingConfirm, setTeacherIbanPendingConfirm] = useState(false);
  const [teacherIbanCopied, setTeacherIbanCopied] = useState(false);
  const [teacherIbanError, setTeacherIbanError] = useState('');
  const [teacherIbanSuccess, setTeacherIbanSuccess] = useState('');
  const [isGeneratingTeacherIban, setIsGeneratingTeacherIban] = useState(false);
  const [isSavingTeacherIban, setIsSavingTeacherIban] = useState(false);

  const [loadedResources, setLoadedResources] = useState<Record<TeacherSyncResource, boolean>>(() =>
    createResourceBooleanMap(false)
  );
  const [loadingByResource, setLoadingByResource] = useState<Record<TeacherSyncResource, boolean>>(() =>
    createResourceBooleanMap(false)
  );
  const [errorByResource, setErrorByResource] = useState<Record<TeacherSyncResource, string | null>>(() =>
    createResourceErrorMap()
  );
  const [lastUpdatedByResource, setLastUpdatedByResource] = useState<Record<TeacherSyncResource, number>>(() =>
    createResourceNumberMap(0)
  );
  const isLoadingTeacherAccount = loadingByResource.teacherAccount;

  const activeTabRef = useRef<TeacherDashboardTab>(activeTab);
  activeTabRef.current = activeTab;

  const currentUserRef = useRef<User>(currentUser);
  currentUserRef.current = currentUser;

  const isMountedRef = useRef(true);
  const cacheEpochRef = useRef(0);
  const requestSeqRef = useRef(0);
  const loadedResourcesRef = useRef<Set<TeacherSyncResource>>(new Set());
  const staleResourcesRef = useRef<Set<TeacherSyncResource>>(new Set());
  const inFlightPromisesRef = useRef<Partial<Record<TeacherSyncResource, Promise<void>>>>({});
  const pendingFollowUpRef = useRef<Partial<Record<TeacherSyncResource, { syncTeacherIbanInput?: boolean }>>>({});
  const activeRequestIdRef = useRef<Record<TeacherSyncResource, number>>(createResourceNumberMap(0));
  const resourceEpochRef = useRef<Record<TeacherSyncResource, number>>(createResourceNumberMap(0));

  const getTeacherAuthHeaders = (includeJson = false): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (includeJson) {
      headers['Content-Type'] = 'application/json';
    }
    const token = currentUserRef.current?.sessionToken;
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
      headers['x-session-token'] = token;
    }
    return headers;
  };

  const handleConnectSupabase = async () => {
    if (!supabaseUrlInput.trim()) return;
    setIsConnectingSupabase(true);
    setSupabaseMsg('');
    setSupabaseErr('');
    try {
      const res = await fetch('/api/supabase-connect', {
        method: 'POST',
        headers: getTeacherAuthHeaders(true),
        body: JSON.stringify({ url: supabaseUrlInput.trim() })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setSupabaseMsg(data.message || 'Conectado a Supabase correctamente.');
        await invalidateAllAndRefreshAfterReset();
      } else {
        setSupabaseErr(data.error || 'Error al conectar con Supabase.');
      }
    } catch (e: any) {
      setSupabaseErr('Error de red: ' + (e.message || String(e)));
    } finally {
      setIsConnectingSupabase(false);
    }
  };

  const handleSyncSupabase = async () => {
    setIsConnectingSupabase(true);
    setSupabaseMsg('');
    setSupabaseErr('');
    try {
      const res = await fetch('/api/supabase-sync', {
        method: 'POST',
        headers: getTeacherAuthHeaders()
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setSupabaseMsg(data.message || 'Sincronización completada.');
        await invalidateAllAndRefreshAfterReset();
      } else {
        setSupabaseErr(data.error || 'Error en la sincronización.');
      }
    } catch (e: any) {
      setSupabaseErr('Error de red: ' + (e.message || String(e)));
    } finally {
      setIsConnectingSupabase(false);
    }
  };

  const handleReconcileBalances = async () => {
    setIsConnectingSupabase(true);
    setSupabaseMsg('');
    setSupabaseErr('');
    try {
      const res = await fetch('/api/bank/reconcile', {
        method: 'POST',
        headers: getTeacherAuthHeaders()
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setSupabaseMsg(data.message || 'Conciliación completada.');
        const hadUsersLoaded = loadedResourcesRef.current.has('users');
        invalidateResources(['users', 'transfers', 'teacherAccount', 'logs', 'supabaseStatus'], { clearData: true });
        const targets: TeacherSyncResource[] = hadUsersLoaded ? ['supabaseStatus', 'users'] : ['supabaseStatus'];
        await loadResources(targets, { force: true, queueIfInFlight: true });
      } else {
        setSupabaseErr(data.error || 'Error en la conciliación.');
      }
    } catch (e: any) {
      setSupabaseErr('Error de red: ' + (e.message || String(e)));
    } finally {
      setIsConnectingSupabase(false);
    }
  };

  const clearResourceData = (resource: TeacherSyncResource) => {
    switch (resource) {
      case 'users':
        setUsers([]);
        break;
      case 'transfers':
        setTransfers([]);
        break;
      case 'logs':
        setLogs([]);
        break;
      case 'supabaseStatus':
        setSupabaseStatus(null);
        break;
      case 'rmAnnouncements':
        setRmAnnouncements([]);
        break;
      case 'rmOrders':
        setRmOrders([]);
        break;
      case 'teacherAccount': {
        const fallbackAcc = {
          id: 'profesor-1',
          name: currentUserRef.current?.name || 'Profesor de Contabilidad',
          balance: Number(currentUserRef.current?.balance || 0),
          accountNumber: currentUserRef.current?.accountNumber || PLACEHOLDER_TEACHER_IBAN
        };
        setTeacherAccount(fallbackAcc);
        setTeacherMovements([]);
        break;
      }
    }
  };

  const markResourcesStale = (resources: TeacherSyncResource[]) => {
    resources.forEach((resource) => {
      if (loadedResourcesRef.current.has(resource)) {
        staleResourcesRef.current.add(resource);
      }
    });
  };

  const invalidateResources = (
    resources: TeacherSyncResource[],
    options: { clearData?: boolean } = {}
  ) => {
    const { clearData = false } = options;
    const unique = Array.from(new Set(resources));
    unique.forEach((resource) => {
      resourceEpochRef.current[resource] += 1;
      activeRequestIdRef.current[resource] = ++requestSeqRef.current;
      delete inFlightPromisesRef.current[resource];
      delete pendingFollowUpRef.current[resource];
      loadedResourcesRef.current.delete(resource);
      staleResourcesRef.current.add(resource);
      if (clearData) {
        clearResourceData(resource);
      }
    });
    if (isMountedRef.current) {
      setLoadedResources((prev) => {
        const next = { ...prev };
        unique.forEach((r) => {
          next[r] = false;
        });
        return next;
      });
      setLoadingByResource((prev) => {
        const next = { ...prev };
        unique.forEach((r) => {
          next[r] = false;
        });
        return next;
      });
      setErrorByResource((prev) => {
        const next = { ...prev };
        unique.forEach((r) => {
          next[r] = null;
        });
        return next;
      });
      if (clearData) {
        setLastUpdatedByResource((prev) => {
          const next = { ...prev };
          unique.forEach((r) => {
            next[r] = 0;
          });
          return next;
        });
      }
    }
  };

  const sortTransfersByDateDesc = (items: Transfer[]): Transfer[] => {
    return [...items].sort((a: Transfer, b: Transfer) => {
      const timeA = new Date(a.timestamp || (a as any).fecha || (a as any).date || 0).getTime();
      const timeB = new Date(b.timestamp || (b as any).fecha || (b as any).date || 0).getTime();
      if (timeA !== timeB) {
        return timeB - timeA;
      }
      return String(b.id || '').localeCompare(String(a.id || ''));
    });
  };

  const fetchSingleResource = (
    resource: TeacherSyncResource,
    options: { syncTeacherIbanInput?: boolean } = {}
  ): Promise<void> => {
    const existingPromise = inFlightPromisesRef.current[resource];
    if (existingPromise) {
      return existingPromise;
    }

    const endpointMap: Record<TeacherSyncResource, string> = {
      users: '/api/users?role=teacher',
      transfers: '/api/transfers?role=teacher',
      logs: '/api/logs',
      supabaseStatus: '/api/supabase-status',
      rmAnnouncements: '/api/raw-materials/announcements',
      rmOrders: '/api/raw-materials/orders?studentId=profesor-1',
      teacherAccount: '/api/accounts/profesor-1',
    };

    const startEpoch = cacheEpochRef.current;
    const startResourceEpoch = resourceEpochRef.current[resource];
    const reqId = ++requestSeqRef.current;
    activeRequestIdRef.current[resource] = reqId;
    const authHeaders = getTeacherAuthHeaders();

    if (isMountedRef.current) {
      setLoadingByResource((prev) => ({ ...prev, [resource]: true }));
      setErrorByResource((prev) => ({ ...prev, [resource]: null }));
    }

    const run = (async () => {
      try {
        const res = await fetch(endpointMap[resource], { headers: authHeaders });
        const isCurrent =
          activeRequestIdRef.current[resource] === reqId &&
          cacheEpochRef.current === startEpoch &&
          resourceEpochRef.current[resource] === startResourceEpoch;

        if (!isCurrent || !isMountedRef.current) {
          return;
        }

        if (res.status === 401) {
          window.dispatchEvent(new CustomEvent('auth:unauthorized'));
          return;
        }

        if (!res.ok) {
          let errMsg = `No se pudo actualizar ${TEACHER_RESOURCE_LABELS[resource]} (HTTP ${res.status}).`;
          try {
            const errData = await res.json();
            if (errData?.error) errMsg = String(errData.error);
          } catch {
            // keep default error message
          }
          setErrorByResource((prev) => ({ ...prev, [resource]: errMsg }));
          return;
        }

        const isJson = res.headers.get('content-type')?.includes('application/json');
        if (!isJson) {
          setErrorByResource((prev) => ({
            ...prev,
            [resource]: `Respuesta inválida del servidor al cargar ${TEACHER_RESOURCE_LABELS[resource]}.`
          }));
          return;
        }

        const data = await res.json();
        const stillCurrent =
          activeRequestIdRef.current[resource] === reqId &&
          cacheEpochRef.current === startEpoch &&
          resourceEpochRef.current[resource] === startResourceEpoch;

        if (!stillCurrent || !isMountedRef.current) {
          return;
        }

        switch (resource) {
          case 'users':
            setUsers(Array.isArray(data?.users) ? data.users : []);
            break;
          case 'transfers':
            setTransfers(sortTransfersByDateDesc(Array.isArray(data?.transfers) ? data.transfers : []));
            break;
          case 'logs':
            setLogs(Array.isArray(data?.logs) ? data.logs : []);
            break;
          case 'supabaseStatus':
            setSupabaseStatus(data);
            if (data?.dbUrlMasked) {
              setSupabaseUrlInput((prev) => prev || data.dbUrlMasked);
            }
            break;
          case 'rmAnnouncements':
            setRmAnnouncements(Array.isArray(data?.announcements) ? data.announcements : []);
            break;
          case 'rmOrders':
            setRmOrders(Array.isArray(data?.orders) ? data.orders : []);
            break;
          case 'teacherAccount': {
            if (!data?.account) {
              setErrorByResource((prev) => ({
                ...prev,
                teacherAccount: 'No se recibieron los datos de la cuenta bancaria del profesor.'
              }));
              return;
            }
            const nextAcc = {
              id: String(data.account.id || 'profesor-1'),
              name: String(data.account.name || currentUserRef.current?.name || 'Profesor de Contabilidad'),
              balance: Number(data.account.balance ?? 0),
              accountNumber: String(data.account.accountNumber || PLACEHOLDER_TEACHER_IBAN)
            };
            setTeacherAccount(nextAcc);
            if (options.syncTeacherIbanInput) {
              setTeacherIbanInput(formatTeacherIban(nextAcc.accountNumber));
              setTeacherIbanPendingConfirm(false);
            }
            try {
              const rawStored = localStorage.getItem('bes_sim_user');
              if (rawStored) {
                const parsed = JSON.parse(rawStored);
                if (parsed && (parsed.id === 'profesor-1' || parsed.role === 'teacher')) {
                  localStorage.setItem(
                    'bes_sim_user',
                    JSON.stringify({
                      ...parsed,
                      balance: nextAcc.balance,
                      accountNumber: nextAcc.accountNumber
                    })
                  );
                }
              }
            } catch {
              // ignore storage errors
            }
            setTeacherMovements(
              sortTransfersByDateDesc(Array.isArray(data.account.movements) ? data.account.movements : [])
            );
            break;
          }
        }

        const nowTs = Date.now();
        loadedResourcesRef.current.add(resource);
        staleResourcesRef.current.delete(resource);
        setLoadedResources((prev) => ({ ...prev, [resource]: true }));
        setLastUpdatedByResource((prev) => ({ ...prev, [resource]: nowTs }));
        setErrorByResource((prev) => ({ ...prev, [resource]: null }));
      } catch (err: any) {
        const isCurrent =
          activeRequestIdRef.current[resource] === reqId &&
          cacheEpochRef.current === startEpoch &&
          resourceEpochRef.current[resource] === startResourceEpoch;
        if (!isCurrent || !isMountedRef.current) {
          return;
        }
        console.error(`Error fetching dashboard resource (${resource}):`, err);
        setErrorByResource((prev) => ({
          ...prev,
          [resource]: `Error de conexión al cargar ${TEACHER_RESOURCE_LABELS[resource]}.`
        }));
      } finally {
        const isOwner = activeRequestIdRef.current[resource] === reqId;
        if (isOwner) {
          delete inFlightPromisesRef.current[resource];
          if (isMountedRef.current) {
            setLoadingByResource((prev) => ({ ...prev, [resource]: false }));
          }
          const followUp = pendingFollowUpRef.current[resource];
          delete pendingFollowUpRef.current[resource];
          if (followUp && isMountedRef.current) {
            void fetchSingleResource(resource, followUp);
          }
        }
      }
    })();

    inFlightPromisesRef.current[resource] = run;
    return run;
  };

  const loadResources = async (
    resources: TeacherSyncResource[],
    options: { force?: boolean; queueIfInFlight?: boolean; syncTeacherIbanInput?: boolean } = {}
  ): Promise<void> => {
    const { force = false, queueIfInFlight = false, syncTeacherIbanInput = false } = options;
    if (!isMountedRef.current) return;

    const unique = Array.from(new Set(resources));
    const tasks: Promise<void>[] = [];

    for (const resource of unique) {
      const isInFlight = Boolean(inFlightPromisesRef.current[resource]);
      const isLoaded = loadedResourcesRef.current.has(resource);
      const isStale = staleResourcesRef.current.has(resource);

      if (isInFlight) {
        if (queueIfInFlight) {
          pendingFollowUpRef.current[resource] = { syncTeacherIbanInput };
        }
        tasks.push(inFlightPromisesRef.current[resource]!);
        continue;
      }

      if (force || !isLoaded || isStale) {
        const shouldSyncInput =
          resource === 'teacherAccount'
            ? syncTeacherIbanInput || (!force && (!isLoaded || isStale))
            : false;
        tasks.push(fetchSingleResource(resource, { syncTeacherIbanInput: shouldSyncInput }));
      }
    }

    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
    }
  };

  const invalidateAllAndRefreshAfterReset = async (): Promise<void> => {
    const hadUsersLoaded = loadedResourcesRef.current.has('users');
    const hadCurrentTabResources = getTabRequiredResources(activeTabRef.current);
    cacheEpochRef.current += 1;
    invalidateResources(ALL_TEACHER_SYNC_RESOURCES, { clearData: true });
    const targets = new Set<TeacherSyncResource>(['supabaseStatus', ...hadCurrentTabResources]);
    if (hadUsersLoaded) {
      targets.add('users');
    }
    await loadResources(Array.from(targets), { force: true, queueIfInFlight: true });
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleGenerateTeacherIban = async () => {
    setTeacherIbanError('');
    setTeacherIbanSuccess('');
    setIsGeneratingTeacherIban(true);
    try {
      const res = await fetch('/api/teacher/iban/generate', {
        method: 'POST',
        headers: getTeacherAuthHeaders(true)
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('auth:unauthorized'));
        return;
      }
      const data = await res.json();
      if (!res.ok || !data?.iban) {
        throw new Error(data?.error || 'No se pudo generar un IBAN español válido.');
      }
      setTeacherIbanInput(data.formattedIban || formatTeacherIban(data.iban));
      setTeacherIbanPendingConfirm(true);
    } catch (err: any) {
      setTeacherIbanError(err?.message || 'Error al generar el IBAN.');
    } finally {
      setIsGeneratingTeacherIban(false);
    }
  };

  const handleSaveTeacherIban = async (e: React.FormEvent) => {
    e.preventDefault();
    setTeacherIbanError('');
    setTeacherIbanSuccess('');

    const visualCheck = validateTeacherIbanVisual(teacherIbanInput);
    if (!visualCheck.valid) {
      setTeacherIbanError(visualCheck.error || 'El IBAN introducido no es válido.');
      return;
    }

    setIsSavingTeacherIban(true);
    try {
      const res = await fetch('/api/teacher/iban', {
        method: 'PUT',
        headers: getTeacherAuthHeaders(true),
        body: JSON.stringify({ iban: visualCheck.normalized })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('auth:unauthorized'));
        return;
      }
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'No se pudo guardar el IBAN del profesor.');
      }
      const savedNormalized = String(data.accountNumber || visualCheck.normalized);
      setTeacherAccount(prev => ({
        ...prev,
        accountNumber: savedNormalized,
        balance: data.user?.balance !== undefined ? Number(data.user.balance) : prev.balance
      }));
      setTeacherIbanInput(formatTeacherIban(savedNormalized));
      setTeacherIbanPendingConfirm(false);
      setTeacherIbanSuccess('IBAN del profesor guardado correctamente. Ya puede recibir transferencias de los alumnos.');
      const refreshTargets: TeacherSyncResource[] = ['teacherAccount'];
      if (loadedResourcesRef.current.has('users')) {
        refreshTargets.push('users');
      } else {
        markResourcesStale(['users']);
      }
      await loadResources(refreshTargets, { force: true, queueIfInFlight: true, syncTeacherIbanInput: false });
      setTimeout(() => {
        if (isMountedRef.current) setTeacherIbanSuccess('');
      }, 5000);
    } catch (err: any) {
      setTeacherIbanError(err?.message || 'Error al guardar el IBAN.');
    } finally {
      setIsSavingTeacherIban(false);
    }
  };

  const handleCopyTeacherIban = async () => {
    const clean = normalizeTeacherIban(teacherAccount.accountNumber);
    if (!clean) return;
    try {
      await navigator.clipboard.writeText(clean);
      setTeacherIbanCopied(true);
      setTimeout(() => {
        if (isMountedRef.current) setTeacherIbanCopied(false);
      }, 2000);
    } catch {
      setTeacherIbanError('No se pudo copiar automáticamente al portapapeles.');
    }
  };

  useEffect(() => {
    const required = getTabRequiredResources(activeTab);
    if (required.length > 0) {
      void loadResources(required);
    }
  }, [activeTab]);

  const handleManualExport = async () => {
    setBackupError('');
    setBackupSuccess('');
    setIsExportingBackup(true);
    try {
      const response = await fetch('/api/backup', {
        headers: getTeacherAuthHeaders()
      });
      if (!response.ok) {
        let errMsg = 'Error al generar la copia de seguridad desde Supabase.';
        try {
          const errData = await response.json();
          if (errData?.error) errMsg = errData.error;
        } catch {
          // ignore json parse failure
        }
        setBackupError(errMsg);
        return;
      }

      const contentDisposition = response.headers.get('Content-Disposition') || '';
      const filenameMatch = contentDisposition.match(/filename="?([^";]+)"?/i);
      const fallbackNow = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const fallbackName = `contalab_backup_${fallbackNow.getFullYear()}-${pad(fallbackNow.getMonth() + 1)}-${pad(fallbackNow.getDate())}_${pad(fallbackNow.getHours())}${pad(fallbackNow.getMinutes())}${pad(fallbackNow.getSeconds())}.json`;
      const filename = filenameMatch?.[1] || fallbackName;

      const tablesHeader = response.headers.get('X-Backup-Tables');
      const rowsHeader = response.headers.get('X-Backup-Rows');
      const blob = await response.blob();

      const downloadUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = downloadUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(downloadUrl);

      const summaryDetail = tablesHeader && rowsHeader
        ? ` (${tablesHeader} tablas de Supabase, ${rowsHeader} registros)`
        : '';
      setBackupSuccess(`Copia de seguridad completa descargada: ${filename}${summaryDetail}.`);
    } catch (err: any) {
      setBackupError('Error de red al descargar la copia de seguridad: ' + (err?.message || String(err)));
    } finally {
      setIsExportingBackup(false);
    }
  };

  const handleCancelRestorePreview = () => {
    setPendingRestorePayload(null);
    setPendingRestoreFilename('');
    setPendingRestoreSummary(null);
    if (backupFileInputRef.current) {
      backupFileInputRef.current.value = '';
    }
  };

  const handleManualImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setBackupError('');
    setBackupSuccess('');
    setPendingRestorePayload(null);
    setPendingRestoreSummary(null);
    const file = e.target.files?.[0];
    if (!file) return;

    setPendingRestoreFilename(file.name);
    setIsInspectingBackup(true);

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const content = event.target?.result as string;
        const json = JSON.parse(content);

        const inspectRes = await fetch('/api/backup/inspect', {
          method: 'POST',
          headers: getTeacherAuthHeaders(true),
          body: JSON.stringify(json)
        });
        const summary = await inspectRes.json();
        setPendingRestoreSummary(summary);
        if (summary?.format === 'legacy_v1_partial') {
          setBackupError(
            'Las copias parciales antiguas (formato v1 / memoria) no pueden restaurarse porque borrarían las tablas completas de Supabase. Utiliza exclusivamente una copia completa de Supabase (v2.0).'
          );
        } else if (summary?.valid && summary?.format === 'v2_supabase_full') {
          setPendingRestorePayload(json);
        } else {
          setBackupError(
            (summary?.errors && summary.errors.join(' ')) ||
            'El archivo seleccionado no es una copia de seguridad válida.'
          );
        }
      } catch (err: any) {
        setBackupError('Error al leer o analizar el archivo JSON: ' + (err?.message || String(err)));
      } finally {
        setIsInspectingBackup(false);
      }
    };
    reader.onerror = () => {
      setIsInspectingBackup(false);
      setBackupError('No se pudo leer el archivo seleccionado.');
    };
    reader.readAsText(file);
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestorePayload || !pendingRestoreSummary?.valid || pendingRestoreSummary?.format !== 'v2_supabase_full') return;
    setBackupError('');
    setBackupSuccess('');
    setIsRestoringBackup(true);

    try {
      const response = await fetch('/api/restore', {
        method: 'POST',
        headers: getTeacherAuthHeaders(true),
        body: JSON.stringify(pendingRestorePayload)
      });
      const data = await response.json();
      if (response.ok && data?.success) {
        setBackupSuccess(data.message || 'Copia de seguridad importada y restaurada de forma exitosa.');
        handleCancelRestorePreview();
        await invalidateAllAndRefreshAfterReset();
      } else {
        setBackupError(data?.error || 'Error al restaurar la copia de seguridad en el servidor.');
      }
    } catch (err: any) {
      setBackupError('Error de red al restaurar la copia de seguridad: ' + (err?.message || String(err)));
    } finally {
      setIsRestoringBackup(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError('');
    setCreateSuccess('');

    if (!newUserName.trim() || !newUserUsername.trim() || !newUserPassword.trim()) {
      setCreateError('Todos los campos son obligatorios.');
      return;
    }

    try {
      const response = await fetch('/api/users', {
        method: 'POST',
        headers: getTeacherAuthHeaders(true),
        body: JSON.stringify({
          name: newUserName,
          username: newUserUsername,
          password: newUserPassword,
          initialBalance: Number(newUserInitialBalance) || 0,
          level: Number(newUserLevel) || 1
        }),
      });

      let data: any = {};
      if (response.headers.get('content-type')?.includes('application/json')) {
        try {
          data = await response.json();
        } catch (jsonErr) {
          console.error('Failed to parse JSON response', jsonErr);
        }
      }

      if (!response.ok) {
        throw new Error(data.error || 'Error al crear usuario');
      }

      setCreateSuccess(`¡Cuenta de nivel ${data.user?.level || newUserLevel} creada para ${data.user?.name || ''}!`);
      setNewUserName('');
      setNewUserUsername('');
      setNewUserPassword('');
      setNewUserInitialBalance('1000');
      setNewUserLevel('1');
      
      // Selective refresh
      const staleAfterCreate: TeacherSyncResource[] = ['logs', 'supabaseStatus'];
      if (Number(newUserInitialBalance) > 0) {
        staleAfterCreate.push('transfers');
      }
      markResourcesStale(staleAfterCreate);
      void loadResources(['users'], { force: true, queueIfInFlight: true });
      setTimeout(() => {
        setShowCreateModal(false);
        setCreateSuccess('');
      }, 1500);
    } catch (err: any) {
      setCreateError(err.message || 'Error de red al crear el usuario.');
    }
  };

  const handleAdjustBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdjustError('');

    if (!selectedUser) return;
    if (!adjustAmount || isNaN(Number(adjustAmount)) || Number(adjustAmount) < 0) {
      setAdjustError('Introduce una cantidad válida mayor o igual a cero.');
      return;
    }

    try {
      const response = await fetch(`/api/users/${selectedUser.id}/adjust-balance`, {
        method: 'PUT',
        headers: getTeacherAuthHeaders(true),
        body: JSON.stringify({
          amount: Number(adjustAmount),
          actionType: adjustAction,
          concept: adjustConcept
        }),
      });

      let data: any = {};
      if (response.headers.get('content-type')?.includes('application/json')) {
        try {
          data = await response.json();
        } catch (jsonErr) {
          console.error('Failed to parse JSON response', jsonErr);
        }
      }

      if (!response.ok) {
        throw new Error(data.error || 'Error al ajustar el saldo');
      }

      // Success
      setAdjustAmount('');
      setAdjustConcept('');
      setSelectedUser(null);
      const refreshAfterAdjust: TeacherSyncResource[] = ['users'];
      if (loadedResourcesRef.current.has('transfers')) {
        refreshAfterAdjust.push('transfers');
      } else {
        markResourcesStale(['transfers']);
      }
      markResourcesStale(['logs', 'supabaseStatus']);
      void loadResources(refreshAfterAdjust, { force: true, queueIfInFlight: true });
    } catch (err: any) {
      setAdjustError(err.message || 'Error de red.');
    }
  };

  const handleOpenEditUser = (user: User) => {
    setEditUserTarget(user);
    setEditName(user.name);
    setEditUsername(user.username);
    setEditPassword('');
    setEditError('');
    setEditSuccess('');
  };

  const handleEditUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUserTarget) return;
    setEditError('');
    setEditSuccess('');
    setIsEditingUser(true);

    try {
      const payload: Record<string, string> = {
        name: editName,
        username: editUsername
      };
      if (editPassword.trim()) {
        payload.password = editPassword.trim();
      }

      const res = await fetch(`/api/users/${editUserTarget.id}`, {
        method: 'PUT',
        headers: getTeacherAuthHeaders(true),
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        setEditError(data.error || 'Error al actualizar los datos del alumno');
      } else {
        setEditSuccess('¡Datos del alumno actualizados con éxito!');
        markResourcesStale(['logs']);
        void loadResources(['users'], { force: true, queueIfInFlight: true });
        setTimeout(() => {
          setEditUserTarget(null);
          setEditSuccess('');
        }, 1200);
      }
    } catch (err) {
      setEditError('Error de red al actualizar los datos');
    } finally {
      setIsEditingUser(false);
    }
  };

  const handleUpdateStudentLevel = async (studentId: string, level: number) => {
    try {
      const res = await fetch(`/api/teacher/students/${studentId}/level`, {
        method: 'PUT',
        headers: getTeacherAuthHeaders(true),
        body: JSON.stringify({ level })
      });
      if (res.ok) {
        markResourcesStale(['logs']);
        void loadResources(['users'], { force: true, queueIfInFlight: true });
      }
    } catch (e) {
      console.error('Error updating student level:', e);
    }
  };

  const handleSelectAnnPreset = (key: 'hierro' | 'plastico' | 'epoxi') => {
    setAnnPreset(key);
    const p = TEACHER_PRODUCT_PRESETS[key];
    setAnnTitle(p.title);
    setAnnPresentation(p.presentation);
    setAnnDescription(p.description);
    setAnnPrice(p.defaultPrice);
    setAnnUnitWeightKg(p.unitWeightKg);
    setAnnIsPallet(p.isPallet);
    setAnnMaterialType(p.materialType);
    setAnnError('');
  };

  const handleOpenCreateAnnouncementModal = () => {
    setEditingAnnFullId(null);
    handleSelectAnnPreset('hierro');
    setAnnStock('ilimitado');
    setAnnError('');
    setIsAnnModalOpen(true);
  };

  const handleOpenEditFullAnnouncementModal = (ann: RawMaterialAnnouncement) => {
    setEditingAnnFullId(ann.id);
    setAnnTitle(ann.title || '');
    setAnnPresentation(ann.presentation || 'Pallet');
    setAnnDescription(ann.description || '');
    setAnnPrice(ann.pricePerUnit || 0);
    setAnnStock(ann.stock === undefined || ann.stock === null || ann.stock === 'ilimitado' ? 'ilimitado' : ann.stock);
    setAnnUnitWeightKg(ann.unitWeightKg || 1000);
    setAnnIsPallet(ann.isPallet !== undefined ? ann.isPallet : true);
    setAnnMaterialType((ann.materialType as any) || 'hierro');

    const lower = (ann.title || '').toLowerCase();
    if (lower.includes('hierro')) setAnnPreset('hierro');
    else if (lower.includes('plást') || lower.includes('plast')) setAnnPreset('plastico');
    else if (lower.includes('epoxi')) setAnnPreset('epoxi');
    else setAnnPreset('custom');

    setAnnError('');
    setIsAnnModalOpen(true);
  };

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim()) {
      setAnnError('Debes indicar un título para el anuncio.');
      return;
    }
    const numPrice = Number(annPrice);
    if (isNaN(numPrice) || numPrice <= 0) {
      setAnnError('Debes indicar un precio unitario válido mayor a 0 €.');
      return;
    }

    setIsSubmittingAnn(true);
    setAnnError('');
    try {
      const payload = {
        title: annTitle.trim(),
        presentation: annPresentation.trim(),
        description: annDescription.trim(),
        pricePerUnit: numPrice,
        stock: annStock === '' || annStock === 'ilimitado' ? 'ilimitado' : Number(annStock),
        unitWeightKg: Number(annUnitWeightKg) || 1000,
        isPallet: annIsPallet,
        materialType: annMaterialType,
        sellerId: 'profesor-1',
        sellerName: 'BricoMaster Distribuciones, S.A.',
        durationDays: 'indefinido'
      };

      let res;
      if (editingAnnFullId) {
        res = await fetch(`/api/raw-materials/announcements/${editingAnnFullId}`, {
          method: 'PUT',
          headers: getTeacherAuthHeaders(true),
          body: JSON.stringify(payload)
        });
      } else {
        res = await fetch('/api/raw-materials/announcements', {
          method: 'POST',
          headers: getTeacherAuthHeaders(true),
          body: JSON.stringify(payload)
        });
      }

      if (res.ok) {
        setIsAnnModalOpen(false);
        setEditingAnnFullId(null);
        void loadResources(['rmAnnouncements'], { force: true, queueIfInFlight: true });
      } else {
        const data = await res.json().catch(() => ({}));
        setAnnError(data.error || 'Error al guardar el anuncio.');
      }
    } catch (err) {
      setAnnError('Error de conexión con el servidor.');
    } finally {
      setIsSubmittingAnn(false);
    }
  };

  const handleConfirmDeleteAnnouncement = async () => {
    if (!deletingAnn) return;
    setIsDeletingAnn(true);
    try {
      const res = await fetch(`/api/raw-materials/announcements/${deletingAnn.id}`, {
        method: 'DELETE',
        headers: {
          ...getTeacherAuthHeaders(true),
          'x-user-id': currentUser.id,
          'x-username': currentUser.username || ''
        },
        body: JSON.stringify({
          userId: currentUser.id,
          username: currentUser.username,
          studentId: currentUser.id,
          role: currentUser.role
        })
      });
      if (res.ok) {
        setDeletingAnn(null);
        void loadResources(['rmAnnouncements'], { force: true, queueIfInFlight: true });
      } else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || 'Error al eliminar el anuncio.');
      }
    } catch (err) {
      alert('Error de conexión al eliminar el anuncio.');
    } finally {
      setIsDeletingAnn(false);
    }
  };

  const handleSaveAnnouncementPrice = async (annId: string) => {
    const p = parseFloat(editPriceInput);
    if (isNaN(p) || p < 0) return;
    try {
      const res = await fetch(`/api/teacher/raw-materials/announcements/${annId}`, {
        method: 'PUT',
        headers: getTeacherAuthHeaders(true),
        body: JSON.stringify({ pricePerUnit: p })
      });
      if (res.ok) {
        setEditingAnnId(null);
        setEditPriceInput('');
        void loadResources(['rmAnnouncements'], { force: true, queueIfInFlight: true });
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleApproveOrder = async (orderId: string) => {
    try {
      const res = await fetch(`/api/raw-materials/orders/${orderId}/approve`, {
        method: 'POST',
        headers: getTeacherAuthHeaders(true),
        body: JSON.stringify({ userId: 'profesor-1' })
      });
      if (res.ok) {
        markResourcesStale(['transfers', 'teacherAccount', 'rmAnnouncements', 'supabaseStatus']);
        void loadResources(['rmOrders', 'users'], { force: true, queueIfInFlight: true });
      } else {
        const d = await res.json();
        alert(d.error || 'Error al aprobar solicitud');
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleRejectOrder = async (orderId: string) => {
    try {
      const res = await fetch(`/api/raw-materials/orders/${orderId}/reject`, {
        method: 'POST',
        headers: getTeacherAuthHeaders(true),
        body: JSON.stringify({ userId: 'profesor-1', rejectionReason: 'Rechazado por el profesor' })
      });
      if (res.ok) {
        void loadResources(['rmOrders'], { force: true, queueIfInFlight: true });
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteTarget) return;
    setDeleteError('');

    try {
      const response = await fetch(`/api/users/${deleteTarget.id}`, {
        method: 'DELETE',
        headers: getTeacherAuthHeaders(),
      });

      if (!response.ok) {
        let data: any = {};
        if (response.headers.get('content-type')?.includes('application/json')) {
          try {
            data = await response.json();
          } catch (e) {
            console.error(e);
          }
        }
        throw new Error(data.error || 'Error al eliminar usuario');
      }

      setDeleteTarget(null);
      markResourcesStale(['logs', 'transfers', 'supabaseStatus', 'rmOrders', 'rmAnnouncements']);
      void loadResources(['users'], { force: true, queueIfInFlight: true });
    } catch (err: any) {
      setDeleteError(err.message || 'Error de red al eliminar usuario.');
    }
  };

  const handleResetSimulation = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetSuccess('');

    if (resetConfirmText.toLowerCase() !== 'reiniciar') {
      alert('Por favor, escribe "REINICIAR" para confirmar la operación.');
      return;
    }

    try {
      const response = await fetch('/api/reset-simulation', {
        method: 'POST',
        headers: getTeacherAuthHeaders(true),
        body: JSON.stringify({
          keepUsers: resetKeepUsers,
          defaultBalance: Number(resetDefaultBalance) || 0
        }),
      });

      let data: any = {};
      if (response.headers.get('content-type')?.includes('application/json')) {
        try {
          data = await response.json();
        } catch (jsonErr) {
          console.error('Failed to parse JSON response', jsonErr);
        }
      }

      if (!response.ok) {
        throw new Error(data.error || 'Error al reiniciar la simulación');
      }

      setResetSuccess('¡Simulación restablecida con éxito!');
      setResetConfirmText('');
      await invalidateAllAndRefreshAfterReset();
      setTimeout(() => setResetSuccess(''), 3000);
    } catch (err: any) {
      alert(err.message || 'Error de red.');
    }
  };

  const filteredStudents = users
    .filter(u => u.role === 'student')
    .filter(u => 
      u.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
      u.username.toLowerCase().includes(searchQuery.toLowerCase()) || 
      u.accountNumber.toLowerCase().includes(searchQuery.toLowerCase())
    );

  const totalMoneySupply = users
    .filter(u => u.role === 'student')
    .reduce((sum, u) => sum + u.balance, 0);

  const totalStudents = users.filter(u => u.role === 'student').length;
  const pendingRmOrdersCount = rmOrders.filter(o => (o.status as string) === 'pending' || o.status === 'pendiente').length;

  const formatLastUpdated = (timestamp?: number): string => {
    if (!timestamp) return 'Sin actualizar';
    return `Actualizado a las ${new Date(timestamp).toLocaleTimeString('es-ES')}`;
  };

  const getSectionSyncMeta = (resources: TeacherSyncResource[]) => {
    const isLoading = resources.some((r) => loadingByResource[r]);
    const errors = resources
      .map((r) => errorByResource[r])
      .filter((msg): msg is string => Boolean(msg));
    const timestamps = resources
      .map((r) => lastUpdatedByResource[r])
      .filter((ts): ts is number => ts > 0);
    const lastUpdated = timestamps.length > 0 ? Math.min(...timestamps) : undefined;
    return { isLoading, errors, lastUpdated };
  };

  const renderSectionRefreshControls = (
    resources: TeacherSyncResource[],
    options: { label?: string; syncTeacherIbanInput?: boolean } = {}
  ) => {
    const { label = 'Actualizar datos', syncTeacherIbanInput = false } = options;
    const { isLoading, lastUpdated } = getSectionSyncMeta(resources);
    return (
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="text-[11px] font-medium text-slate-400">
          {isLoading ? 'Actualizando...' : formatLastUpdated(lastUpdated)}
        </span>
        <button
          type="button"
          onClick={() => void loadResources(resources, { force: true, syncTeacherIbanInput })}
          disabled={isLoading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>{label}</span>
        </button>
      </div>
    );
  };

  const renderSectionSyncErrors = (resources: TeacherSyncResource[]) => {
    const { errors } = getSectionSyncMeta(resources);
    if (errors.length === 0) return null;
    return (
      <div className="p-3 bg-rose-50 border border-rose-200/80 rounded-xl text-xs text-rose-800 font-medium flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            {errors.map((err, idx) => (
              <p key={idx}>{err}</p>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadResources(resources, { force: true })}
          className="px-2.5 py-1 bg-white hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-lg text-[11px] font-semibold cursor-pointer self-start sm:self-auto shrink-0"
        >
          Reintentar
        </button>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans">
      {/* Header Bar */}
      <header className="bg-slate-900 text-white sticky top-0 z-10 shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16">
            <div className="flex items-center space-x-3">
              {onBackToHub && (
                <button
                  onClick={onBackToHub}
                  className="p-2 bg-slate-800 hover:bg-slate-700 rounded-xl text-slate-300 hover:text-white transition cursor-pointer"
                  title="Volver al menú principal"
                >
                  <ArrowDownLeft className="w-4 h-4 transform rotate-45" />
                </button>
              )}
              <div className="w-10 h-10 bg-amber-500 rounded-xl flex items-center justify-center">
                <Landmark className="w-6 h-6 text-white" />
              </div>
              <div>
                <span className="font-display font-bold text-lg tracking-tight block">ContaLab</span>
                <span className="text-[10px] text-amber-400 font-semibold tracking-wider uppercase">Banco simulado • Profesor</span>
              </div>
            </div>
            
            <div className="flex items-center space-x-3">
              <div className="hidden md:block text-right">
                <p className="text-sm font-semibold">{currentUser.name}</p>
                <p className="text-xs text-slate-400">Docente principal</p>
              </div>
              <button
                type="button"
                onClick={() => setIsPasswordModalOpen(true)}
                className="flex items-center space-x-1.5 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 px-3 py-2 rounded-xl text-xs font-semibold text-amber-300 hover:text-white transition-all cursor-pointer shadow-xs"
                title="Cambiar contraseña del docente"
              >
                <KeyRound className="w-4 h-4 text-amber-400" />
                <span className="hidden sm:inline">Cambiar contraseña</span>
              </button>
              <button 
                onClick={onLogout}
                className="flex items-center space-x-2 bg-slate-800 hover:bg-slate-700 px-3 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white transition-all cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden sm:inline">Cerrar sesión</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        
        {/* Welcome Section */}
        <div className="mb-8 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold font-display text-slate-900">Control de contabilidad bancaria</h1>
            <p className="text-sm text-slate-500">Supervisa cuentas, audita transferencias y simula flujos de caja en el aula.</p>
          </div>
          
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full md:w-auto">
            <button
              onClick={() => setActiveTab('screwdriver_listings')}
              className={`flex items-center justify-center space-x-2 font-semibold text-sm px-4 py-2.5 rounded-xl border transition-all cursor-pointer ${
                activeTab === 'screwdriver_listings'
                  ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-sm'
                  : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200 shadow-xs'
              }`}
            >
              <Store className="w-4 h-4 text-amber-600" />
              <span>Anuncios destornilladores (Nivel 2)</span>
            </button>
            <button
              onClick={() => setShowCreateModal(true)}
              className="flex items-center justify-center space-x-2 bg-amber-600 hover:bg-amber-700 text-white font-semibold text-sm px-4 py-2.5 rounded-xl shadow-md shadow-amber-100 transition-all cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>Crear cuenta alumno</span>
            </button>
          </div>
        </div>

        {/* Financial Metrics Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 mb-8">
          <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm flex items-center space-x-4">
            <div className="p-3.5 bg-amber-50 text-amber-600 rounded-xl">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Alumnos registrados</p>
              <p className="text-2xl font-bold text-slate-900 font-display mt-0.5">
                {loadedResources.users ? totalStudents : '—'}
              </p>
            </div>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm flex items-center space-x-4">
            <div className="p-3.5 bg-emerald-50 text-emerald-600 rounded-xl">
              <Coins className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Masa monetaria total</p>
              <p className="text-2xl font-bold text-slate-900 font-display mt-0.5 font-mono">
                {loadedResources.users ? `${formatNumber(totalMoneySupply)} €` : '—'}
              </p>
            </div>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm flex items-center space-x-4">
            <div className="p-3.5 bg-purple-50 text-purple-600 rounded-xl">
              <History className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Transferencias hechas</p>
              <p className="text-2xl font-bold text-slate-900 font-display mt-0.5">
                {loadedResources.transfers ? transfers.length : '—'}
              </p>
            </div>
          </div>
        </div>

        {/* Tabs switcher */}
        <div className="flex border-b border-slate-200 mb-6 overflow-x-auto whitespace-nowrap">
          <button 
            onClick={() => setActiveTab('students')}
            className={`py-3 px-4 font-semibold text-sm border-b-2 transition-all flex items-center space-x-2 cursor-pointer ${
              activeTab === 'students' 
                ? 'border-amber-600 text-amber-600 bg-amber-50/20' 
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Cuentas de alumnos</span>
          </button>
          <button 
            onClick={() => setActiveTab('teacher_account')}
            className={`py-3 px-4 font-semibold text-sm border-b-2 transition-all flex items-center space-x-2 cursor-pointer ${
              activeTab === 'teacher_account' 
                ? 'border-amber-600 text-amber-600 bg-amber-50/20' 
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Wallet className="w-4 h-4" />
            <span>Cuenta bancaria del profesor</span>
          </button>
          <button 
            onClick={() => setActiveTab('assets')}
            className={`py-3 px-4 font-semibold text-sm border-b-2 transition-all flex items-center space-x-2 cursor-pointer ${
              activeTab === 'assets' 
                ? 'border-amber-600 text-amber-600 bg-amber-50/20' 
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Activos, deudas y pasivos</span>
          </button>
          <button 
            onClick={() => setActiveTab('raw_materials')}
            className={`py-3 px-4 font-semibold text-sm border-b-2 transition-all flex items-center space-x-2 cursor-pointer ${
              activeTab === 'raw_materials' 
                ? 'border-amber-600 text-amber-600 bg-amber-50/20' 
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Package className="w-4 h-4" />
            <span>Materias primas ({loadedResources.rmOrders ? pendingRmOrdersCount : '—'})</span>
          </button>
          <button 
            onClick={() => setActiveTab('screwdriver_listings')}
            className={`py-3 px-4 font-semibold text-sm border-b-2 transition-all flex items-center space-x-2 cursor-pointer ${
              activeTab === 'screwdriver_listings' 
                ? 'border-amber-600 text-amber-600 bg-amber-50/20' 
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Store className="w-4 h-4" />
            <span>Venta destornilladores (Nivel 2)</span>
          </button>
          <button 
            onClick={() => setActiveTab('transfers')}
            className={`py-3 px-4 font-semibold text-sm border-b-2 transition-all flex items-center space-x-2 cursor-pointer ${
              activeTab === 'transfers' 
                ? 'border-amber-600 text-amber-600 bg-amber-50/20' 
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Libro diario de transferencias</span>
          </button>
          <button 
            onClick={() => setActiveTab('loans')}
            className={`py-3 px-4 font-semibold text-sm border-b-2 transition-all flex items-center space-x-2 cursor-pointer ${
              activeTab === 'loans' 
                ? 'border-amber-600 text-amber-600 bg-amber-50/20' 
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Landmark className="w-4 h-4" />
            <span>Préstamos hipotecarios</span>
          </button>
          <button 
            onClick={() => setActiveTab('logs')}
            className={`py-3 px-4 font-semibold text-sm border-b-2 transition-all flex items-center space-x-2 cursor-pointer ${
              activeTab === 'logs' 
                ? 'border-amber-600 text-amber-600 bg-amber-50/20' 
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>Auditoría de ajustes</span>
          </button>
          <button 
            onClick={() => setActiveTab('verification')}
            className={`py-3 px-4 font-semibold text-sm border-b-2 transition-all flex items-center space-x-2 cursor-pointer ${
              activeTab === 'verification' 
                ? 'border-amber-600 text-amber-600 bg-amber-50/20' 
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Verificación de pagos</span>
          </button>
          <button
            onClick={() => setActiveTab('popups')}
            className={`py-3 px-4 font-semibold text-sm border-b-2 transition-all flex items-center space-x-2 cursor-pointer ${
              activeTab === 'popups'
                ? 'border-amber-600 text-amber-600 bg-amber-50/20'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Megaphone className="w-4 h-4" />
            <span>Avisos emergentes</span>
          </button>
          <button 
            onClick={() => setActiveTab('reset')}
            className={`py-3 px-4 font-semibold text-sm border-b-2 transition-all flex items-center space-x-2 cursor-pointer ${
              activeTab === 'reset' 
                ? 'border-rose-600 text-rose-600 bg-rose-50/20' 
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Database className="w-4 h-4" />
            <span>Copia y reinicio</span>
          </button>
        </div>

        {/* Tab Content Panels */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6">
          <AnimatePresence mode="wait">
            
            {/* STUDENTS LIST TAB */}
            {activeTab === 'students' && (
              <motion.div
                key="students-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
                className="space-y-4"
              >
                <div className="flex flex-col sm:flex-row gap-3 justify-between items-stretch sm:items-center pb-2">
                  <div className="relative rounded-xl shadow-sm flex-1 max-w-md">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <Search className="h-4 w-4 text-slate-400" />
                    </div>
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Buscar por alumno, usuario o IBAN..."
                      className="block w-full pl-9 pr-3 py-2 border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500 rounded-xl text-sm"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="text-xs font-semibold text-slate-400">
                      {!loadedResources.users && loadingByResource.users
                        ? 'Cargando alumnos...'
                        : loadedResources.users
                          ? `Mostrando ${filteredStudents.length} de ${totalStudents} alumnos`
                          : 'Datos aún no cargados'}
                    </div>
                    {renderSectionRefreshControls(['users'])}
                  </div>
                </div>
                {renderSectionSyncErrors(['users'])}

                {filteredStudents.length === 0 ? (
                  <div className="py-12 text-center text-slate-400">
                    <Users className="w-12 h-12 mx-auto mb-3 opacity-30 text-slate-500" />
                    <p className="font-semibold text-slate-600">No se encontraron cuentas de alumnos</p>
                    <p className="text-xs text-slate-400 mt-1">Usa el botón "Crear cuenta de alumno" para empezar la clase.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-100 text-xs font-bold text-slate-400 uppercase tracking-wider">
                          <th className="py-4 px-2">Alumno</th>
                          <th className="py-4 px-2">Clasificación / nivel</th>
                          <th className="py-4 px-2">Detalles de acceso</th>
                          <th className="py-4 px-2">Número de cuenta (IBAN)</th>
                          <th className="py-4 px-2 text-right">Saldo actual</th>
                          <th className="py-4 px-2 text-center">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {filteredStudents.map((student) => (
                          <tr key={student.id} className="hover:bg-slate-50/50 transition-all text-sm text-slate-700">
                            <td className="py-4 px-2">
                              <div>
                                <p className="font-bold text-slate-950 font-display">{student.name}</p>
                                <p className="text-xs text-slate-400">ID: {student.id}</p>
                              </div>
                            </td>
                            <td className="py-4 px-2">
                              <select
                                value={student.level || 1}
                                onChange={(e) => handleUpdateStudentLevel(student.id, Number(e.target.value))}
                                className="bg-slate-100 hover:bg-white text-slate-900 border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-amber-500 cursor-pointer"
                              >
                                <option value={1}>Nivel 1 (Materias primas)</option>
                                <option value={2}>Nivel 2</option>
                                <option value={3}>Nivel 3</option>
                              </select>
                            </td>
                            <td className="py-4 px-2">
                              <div className="space-y-1">
                                <p className="text-xs">
                                  <span className="font-semibold text-slate-400">Usuario:</span>{' '}
                                  <span className="font-mono bg-slate-100 px-1 rounded font-medium text-slate-800">{student.username}</span>
                                </p>
                                <p className="text-[11px] text-slate-400">
                                  Clave protegida (usa «Editar» para restablecer)
                                </p>
                              </div>
                            </td>
                            <td className="py-4 px-2">
                              <span className="font-mono text-xs bg-amber-50/50 text-amber-800 px-2 py-1 rounded-md font-semibold tracking-tight border border-amber-50/50">
                                {student.accountNumber}
                              </span>
                            </td>
                            <td className="py-4 px-2 text-right">
                              <span className="font-mono font-bold text-slate-900 text-base">
                                {formatNumber(student.balance)} €
                              </span>
                            </td>
                            <td className="py-4 px-2">
                              <div className="flex justify-center items-center space-x-2">
                                <button
                                  onClick={() => handleOpenEditUser(student)}
                                  className="flex items-center space-x-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer"
                                  title="Editar nombre, usuario y contraseña"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>Editar</span>
                                </button>
                                <button
                                  onClick={() => setSelectedUser(student)}
                                  className="flex items-center space-x-1 bg-slate-100 hover:bg-amber-50 text-slate-700 hover:text-amber-700 text-xs font-semibold px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer"
                                  title="Añadir o quitar saldo"
                                >
                                  <Coins className="w-3.5 h-3.5" />
                                  <span>Fondos</span>
                                </button>
                                <button
                                  onClick={() => { setDeleteTarget(student); setDeleteError(''); }}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all cursor-pointer"
                                  title="Eliminar cuenta"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </motion.div>
            )}

            {/* TEACHER BANK ACCOUNT TAB */}
            {activeTab === 'teacher_account' && (
              <motion.div
                key="teacher-account-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="space-y-6"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-100">
                  <div>
                    <h3 className="font-display font-bold text-slate-900 text-lg flex items-center gap-2">
                      <Wallet className="w-5 h-5 text-amber-600" />
                      <span>Cuenta bancaria del profesor</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Configura el IBAN español del profesor (<span className="font-mono font-semibold text-slate-700">profesor-1</span>) para recibir transferencias de los alumnos y consultar su saldo y movimientos.
                    </p>
                  </div>
                  <div className="self-start sm:self-auto">
                    {renderSectionRefreshControls(['teacherAccount'], {
                      label: 'Actualizar cuenta',
                      syncTeacherIbanInput: false
                    })}
                  </div>
                </div>
                {renderSectionSyncErrors(['teacherAccount'])}

                {/* Summary Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-gradient-to-br from-slate-900 to-slate-800 text-white rounded-2xl p-5 border border-slate-700 shadow-sm flex flex-col justify-between">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Saldo actual de la cuenta docente</p>
                      <p className="font-mono text-3xl font-extrabold mt-2 text-white">
                        {formatNumber(teacherAccount.balance)} €
                      </p>
                    </div>
                    <p className="text-xs text-slate-400 mt-3">
                      Titular: <span className="text-slate-200 font-semibold">{teacherAccount.name}</span>
                    </p>
                  </div>

                  <div className="bg-amber-50/60 rounded-2xl p-5 border border-amber-200/80 flex flex-col justify-between space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">IBAN actual registrado</p>
                        <p className="font-mono text-base sm:text-lg font-bold text-slate-900 mt-1.5 break-all">
                          {formatTeacherIban(teacherAccount.accountNumber) || PLACEHOLDER_TEACHER_IBAN}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyTeacherIban}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0"
                        title="Copiar IBAN al portapapeles"
                      >
                        {teacherIbanCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copiar IBAN</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div>
                      {normalizeTeacherIban(teacherAccount.accountNumber) === PLACEHOLDER_TEACHER_IBAN ||
                      !validateTeacherIbanVisual(teacherAccount.accountNumber).valid ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 bg-amber-100/80 border border-amber-300 px-2.5 py-1 rounded-lg">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>IBAN marcador no operativo: configura o genera un IBAN español válido para recibir transferencias.</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 bg-emerald-100/80 border border-emerald-200 px-2.5 py-1 rounded-lg">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>IBAN español ISO 13616 válido operativo para recibir transferencias de alumnos.</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* IBAN Configuration Form */}
                <form onSubmit={handleSaveTeacherIban} className="bg-slate-50 rounded-2xl p-5 border border-slate-200 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="font-bold text-slate-900 text-sm">Configurar o generar IBAN español del profesor</h4>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Solo se modifica el IBAN de la cuenta del profesor. No afecta a los IBAN de los alumnos ni altera el saldo ni el historial existente.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-end">
                    <div className="flex-1">
                      <label htmlFor="teacher-iban-input" className="block text-xs font-semibold text-slate-600 mb-1.5">
                        IBAN español (24 caracteres, formato ISO 13616)
                      </label>
                      <input
                        id="teacher-iban-input"
                        type="text"
                        value={teacherIbanInput}
                        onChange={(e) => {
                          setTeacherIbanInput(e.target.value);
                          setTeacherIbanError('');
                          setTeacherIbanSuccess('');
                          setTeacherIbanPendingConfirm(false);
                        }}
                        placeholder="ESXX XXXX XXXX XXXX XXXX XXXX"
                        className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 rounded-xl font-mono text-sm font-semibold text-slate-900 tracking-wide"
                      />
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleGenerateTeacherIban()}
                        disabled={isGeneratingTeacherIban || isSavingTeacherIban}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-800 border border-slate-300 text-xs font-bold rounded-xl transition-colors cursor-pointer"
                      >
                        <Sparkles className="w-4 h-4 text-amber-600" />
                        <span>{isGeneratingTeacherIban ? 'Generando...' : 'Generar IBAN válido'}</span>
                      </button>

                      <button
                        type="submit"
                        disabled={isSavingTeacherIban || isGeneratingTeacherIban}
                        className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 text-xs font-bold rounded-xl shadow-xs transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{isSavingTeacherIban ? 'Guardando...' : 'Guardar IBAN'}</span>
                      </button>
                    </div>
                  </div>

                  {teacherIbanPendingConfirm && (
                    <div className="flex items-start gap-2 text-xs text-amber-900 bg-amber-100/70 border border-amber-300 rounded-xl p-3">
                      <Sparkles className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <span>
                        Se ha generado una propuesta de IBAN español válido (módulo 97). Todavía no está guardada: pulsa <strong>&laquo;Guardar IBAN&raquo;</strong> para aplicarla a tu cuenta.
                      </span>
                    </div>
                  )}

                  {teacherIbanError && (
                    <div className="flex items-start gap-2 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-xl p-3">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{teacherIbanError}</span>
                    </div>
                  )}

                  {teacherIbanSuccess && (
                    <div className="flex items-start gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{teacherIbanSuccess}</span>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Nota: Este IBAN es válido matemáticamente según la norma ISO 13616 (dígitos de control módulo 97) únicamente para la simulación educativa en ContaLab y no corresponde a ninguna cuenta bancaria real.
                  </p>
                </form>

                {/* Teacher Movements History */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="font-display font-bold text-slate-900 text-base">Historial de movimientos del profesor</h4>
                      <p className="text-xs text-slate-500 mt-0.5">Transferencias recibidas y movimientos asociados a la cuenta bancaria del profesor.</p>
                    </div>
                    <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
                      {teacherMovements.length} {teacherMovements.length === 1 ? 'movimiento' : 'movimientos'}
                    </span>
                  </div>

                  {isLoadingTeacherAccount && teacherMovements.length === 0 ? (
                    <div className="py-10 text-center text-slate-400 text-sm">
                      Cargando movimientos de la cuenta docente...
                    </div>
                  ) : teacherMovements.length === 0 ? (
                    <div className="py-10 text-center text-slate-400">
                      <History className="w-10 h-10 mx-auto mb-2.5 opacity-30 text-slate-500" />
                      <p className="font-semibold text-slate-600 text-sm">Aún no hay movimientos registrados en la cuenta del profesor</p>
                      <p className="text-xs text-slate-400 mt-1">Cuando los alumnos envíen transferencias a tu IBAN aparecerán aquí de inmediato.</p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-100 text-xs font-bold text-slate-400 uppercase tracking-wider">
                            <th className="py-3 px-2">Fecha y hora</th>
                            <th className="py-3 px-2">Tipo</th>
                            <th className="py-3 px-2">Contraparte</th>
                            <th className="py-3 px-2">Concepto</th>
                            <th className="py-3 px-2 text-right">Importe</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {teacherMovements.map((tx) => {
                            const txType = String((tx as any).type || (tx as any).tipo || '').toUpperCase();
                            const isIncoming =
                              txType === 'TRANSFER_IN' ||
                              txType === 'DEPOSIT' ||
                              txType === 'ADMIN_CREDIT' ||
                              (txType !== 'TRANSFER_OUT' && tx.receiverId === 'profesor-1');
                            const counterpartName = isIncoming
                              ? tx.senderName || tx.senderId || 'Alumno'
                              : tx.receiverName || tx.receiverId || 'Destinatario';
                            const counterpartAccount = isIncoming ? tx.senderAccount : tx.receiverAccount;
                            return (
                              <tr key={tx.id} className="hover:bg-slate-50/60 transition-colors text-sm text-slate-700">
                                <td className="py-3.5 px-2 whitespace-nowrap text-xs text-slate-400 font-mono">
                                  {new Date(tx.timestamp || (tx as any).fecha || (tx as any).date || Date.now()).toLocaleString('es-ES')}
                                </td>
                                <td className="py-3.5 px-2 whitespace-nowrap">
                                  {isIncoming ? (
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                                      <ArrowDownLeft className="w-3.5 h-3.5" />
                                      <span>Ingreso</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-md">
                                      <ArrowUpRight className="w-3.5 h-3.5" />
                                      <span>Cargo</span>
                                    </span>
                                  )}
                                </td>
                                <td className="py-3.5 px-2">
                                  <div>
                                    <span className="font-semibold text-slate-900">{counterpartName}</span>
                                    {counterpartAccount && (
                                      <span className="block font-mono text-[11px] text-slate-400 tracking-tight">
                                        {formatTeacherIban(counterpartAccount)}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-3.5 px-2 max-w-xs truncate text-slate-600" title={tx.concept}>
                                  {tx.concept || 'Transferencia bancaria'}
                                </td>
                                <td
                                  className={`py-3.5 px-2 text-right font-mono font-bold whitespace-nowrap ${
                                    isIncoming ? 'text-emerald-600' : 'text-rose-600'
                                  }`}
                                >
                                  {isIncoming ? '+' : '-'}{formatNumber(Math.abs(Number(tx.amount || 0)))} €
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {/* ACTIVOS Y PASIVOS MANAGEMENT TAB */}
            {activeTab === 'assets' && (
              <motion.div
                key="assets-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
              >
                <TeacherAssetsAndDebtsManagement students={users.filter(u => u.role === 'student')} />
              </motion.div>
            )}

            {/* RAW MATERIALS MANAGEMENT TAB */}
            {activeTab === 'raw_materials' && (
              <motion.div
                key="raw-materials-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="space-y-8"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <p className="text-xs text-slate-500">
                    Gestión de anuncios oficiales y solicitudes de compra de nivel 1 bajo demanda.
                  </p>
                  {renderSectionRefreshControls(['rmOrders', 'rmAnnouncements'])}
                </div>
                {renderSectionSyncErrors(['rmOrders', 'rmAnnouncements'])}
                {/* Section A: Catalog & Pricing */}
                {(() => {
                  const officialAnnouncements = rmAnnouncements.filter(a => !a.isDesTornillo && a.materialType !== 'producto_final' && (a.sellerLevel === 'official' || a.sellerId === 'proveedor-materia-prima' || a.sellerId === 'profesor-1' || !a.sellerId));
                  return (
                    <div className="bg-slate-50 rounded-xl p-5 border border-slate-200">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
                        <div>
                          <h3 className="font-bold text-slate-900 text-lg flex items-center gap-2">
                            <Package className="w-5 h-5 text-amber-600" />
                            <span>Publicación de anuncios y precios de materias primas</span>
                          </h3>
                          <p className="text-xs text-slate-500 mt-0.5">
                            El profesor puede crear, editar y eliminar los anuncios de materias primas disponibles para los alumnos de nivel 1.
                          </p>
                        </div>
                        <button
                          onClick={handleOpenCreateAnnouncementModal}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-600 active:bg-amber-700 text-slate-950 text-xs font-bold rounded-xl shadow-xs transition-colors cursor-pointer shrink-0"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Publicar nuevo anuncio</span>
                        </button>
                      </div>

                      {officialAnnouncements.length === 0 ? (
                        <div className="py-12 text-center text-slate-400 bg-white rounded-xl border border-slate-200">
                          <Package className="w-12 h-12 mx-auto mb-3 opacity-30 text-slate-500" />
                          <p className="text-sm font-semibold text-slate-700">No hay anuncios de materias primas publicados</p>
                          <p className="text-xs text-slate-400 mt-1">Haz clic en &ldquo;Publicar nuevo anuncio&rdquo; para ofertar suministros a los alumnos.</p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                          {officialAnnouncements.map((ann) => (
                        <div key={ann.id} className="bg-white rounded-xl p-4 border border-slate-200 shadow-sm flex flex-col justify-between space-y-3">
                          <div className="space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <h4 className="font-bold text-slate-900 text-sm leading-snug">{ann.title || ann.materialName}</h4>
                                <p className="text-xs text-slate-500 font-medium">{ann.presentation}</p>
                              </div>
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                                {ann.unit || (ann.isPallet ? 'Pallet' : 'Unidad')}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium">
                              {ann.materialType !== 'producto_final' && !ann.title?.toLowerCase().includes('destornillador') && (
                                <>
                                  <span className="bg-slate-100 px-2 py-0.5 rounded text-slate-600 font-mono">
                                    {ann.unitWeightKg ? `${ann.unitWeightKg} kg` : '1.000 kg'}
                                  </span>
                                  <span>•</span>
                                </>
                              )}
                              <span className="font-mono font-bold text-slate-600">
                                Stock: {ann.stock === undefined || ann.stock === null || ann.stock === 'ilimitado' ? 'Ilimitado' : `${ann.stock} u.`}
                              </span>
                            </div>

                            <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">{ann.description}</p>
                          </div>

                          <div className="pt-3 border-t border-slate-100 flex flex-col gap-2.5">
                            <div className="flex items-center justify-between">
                              <div>
                                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Precio unitario</span>
                                {editingAnnId === ann.id ? (
                                  <div className="flex items-center gap-1.5 mt-1">
                                    <input
                                      type="number"
                                      step="0.01"
                                      value={editPriceInput}
                                      onChange={(e) => setEditPriceInput(e.target.value)}
                                      className="w-24 px-2 py-1 bg-slate-50 border border-slate-300 rounded text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-amber-500"
                                      autoFocus
                                    />
                                    <span className="text-xs font-bold text-slate-600">€</span>
                                  </div>
                                ) : (
                                  <span className="text-lg font-bold font-mono text-emerald-700">
                                    {Number(ann.pricePerUnit ?? 0).toLocaleString('es-ES', { minimumFractionDigits: 2 })} €
                                  </span>
                                )}
                              </div>

                              {editingAnnId === ann.id ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    onClick={() => handleSaveAnnouncementPrice(ann.id)}
                                    className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                                  >
                                    Guardar
                                  </button>
                                  <button
                                    onClick={() => setEditingAnnId(null)}
                                    className="px-2 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              ) : null}
                            </div>

                            <div className="flex items-center gap-2 pt-1 border-t border-slate-50">
                              <button
                                onClick={() => handleOpenEditFullAnnouncementModal(ann)}
                                className="flex-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                                title="Editar todos los campos del anuncio"
                              >
                                <Edit3 className="w-3.5 h-3.5 text-slate-600" />
                                <span>Editar</span>
                              </button>
                              <button
                                onClick={() => {
                                  setEditingAnnId(ann.id);
                                  setEditPriceInput(String(ann.pricePerUnit ?? 0));
                                }}
                                className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1"
                                title="Editar precio rápidamente"
                              >
                                <Coins className="w-3.5 h-3.5 text-amber-700" />
                                <span>Precio</span>
                              </button>
                              <button
                                onClick={() => setDeletingAnn(ann)}
                                className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center justify-center"
                                title="Eliminar anuncio"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                  );
                })()}

                {/* Section B: Purchase Orders Approval */}
                <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-slate-900 text-lg flex items-center gap-2">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                        <span>Solicitudes de compra de alumnos (nivel 1)</span>
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Al aprobar una solicitud, se descontará automáticamente el importe del saldo bancario del alumno y la materia prima pasará a su inventario.
                      </p>
                    </div>
                    <span className="px-3 py-1 bg-amber-100 text-amber-800 text-xs font-bold rounded-full border border-amber-200">
                      {loadedResources.rmOrders ? `${pendingRmOrdersCount} pendientes` : '— pendientes'}
                    </span>
                  </div>

                  {rmOrders.length === 0 ? (
                    <div className="py-8 text-center text-slate-400 bg-white rounded-xl border border-slate-200">
                      <Package className="w-10 h-10 mx-auto mb-2 opacity-30 text-slate-500" />
                      <p className="text-sm font-semibold text-slate-600">No hay solicitudes de compra registradas</p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto bg-white rounded-xl border border-slate-200">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 font-bold bg-slate-100 uppercase tracking-wider">
                            <th className="py-3 px-3">Alumno</th>
                            <th className="py-3 px-3">Materia prima</th>
                            <th className="py-3 px-3 text-center">Cantidad</th>
                            <th className="py-3 px-3 text-right">Precio total</th>
                            <th className="py-3 px-3 text-center">Estado</th>
                            <th className="py-3 px-3 text-center">Acciones</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {rmOrders.map((ord) => {
                            const student = users.find(u => u.id === ord.studentId);
                            const ann = rmAnnouncements.find(a => a.id === ord.announcementId);
                            const orderAny = ord as any;
                            const orderDateRaw = ord.requestedAt || orderAny.createdAt;
                            const orderDateFormatted = orderDateRaw
                              ? new Date(orderDateRaw).toLocaleString('es-ES')
                              : 'Sin fecha';
                            const orderMaterial = ord.materialTitle || orderAny.materialName || ann?.title || 'Materia prima';
                            const orderUnit = orderAny.unit || (ann as any)?.unit || (ann?.isPallet ? 'Pallet' : 'u.');
                            const orderTotal = Number(ord.totalAmount ?? orderAny.totalPrice ?? 0);
                            const statusStr = String(ord.status || '');
                            const isPending = statusStr === 'pending' || statusStr === 'pendiente';
                            const isApproved = statusStr === 'approved' || statusStr === 'aprobado';
                            const isRejected = statusStr === 'rejected' || statusStr === 'rechazado';
                            return (
                              <tr key={ord.id} className="hover:bg-slate-50">
                                <td className="py-3 px-3">
                                  <div className="font-bold text-slate-900">{ord.studentName}</div>
                                  <div className="text-[11px] text-slate-400">
                                    Nivel: {student?.level || 1} • {orderDateFormatted}
                                  </div>
                                </td>
                                <td className="py-3 px-3">
                                  <div className="font-semibold text-slate-800">{orderMaterial}</div>
                                  <div className="text-[11px] text-slate-500">{ann?.presentation || ''}</div>
                                </td>
                                <td className="py-3 px-3 text-center font-bold font-mono text-slate-800">
                                  {ord.quantity ?? 0} {orderUnit}
                                </td>
                                <td className="py-3 px-3 text-right font-bold font-mono text-emerald-700">
                                  {orderTotal.toLocaleString('es-ES', { minimumFractionDigits: 2 })} €
                                </td>
                                <td className="py-3 px-3 text-center">
                                  {isPending && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                      Pendiente
                                    </span>
                                  )}
                                  {isApproved && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                      Aprobada
                                    </span>
                                  )}
                                  {isRejected && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                                      Rechazada
                                    </span>
                                  )}
                                  {!isPending && !isApproved && !isRejected && statusStr && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200 capitalize">
                                      {statusStr.replace(/_/g, ' ')}
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 px-3 text-center">
                                  {isPending ? (
                                    <div className="flex justify-center gap-1.5">
                                      <button
                                        onClick={() => handleApproveOrder(ord.id)}
                                        className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-bold transition-colors flex items-center gap-1 cursor-pointer"
                                        title="Aprobar y cobrar"
                                      >
                                        <Check className="w-3.5 h-3.5" />
                                        <span>Aprobar</span>
                                      </button>
                                      <button
                                        onClick={() => handleRejectOrder(ord.id)}
                                        className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded font-bold transition-colors flex items-center gap-1 cursor-pointer"
                                        title="Rechazar solicitud"
                                      >
                                        <XCircle className="w-3.5 h-3.5" />
                                        <span>Rechazar</span>
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="text-slate-400 text-[11px]">Procesada</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Section C: Anuncios publicados por alumnos (Nivel 3 — El Des-Tornillo) */}
                {(() => {
                  const studentLevel3Announcements = rmAnnouncements.filter(a => a.isDesTornillo || a.sellerLevel === 3 || Number(a.sellerLevel) === 3 || a.materialType === 'producto_final');
                  return (
                    <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                          <h3 className="font-bold text-slate-900 text-lg flex items-center gap-2">
                            <Store className="w-5 h-5 text-amber-600" />
                            <span>Anuncios publicados por alumnos (Nivel 3 — El Des-Tornillo)</span>
                          </h3>
                          <p className="text-xs text-slate-500 mt-0.5">
                            El profesor desde su cuenta pupdaniel puede supervisar y eliminar los anuncios de productos finales ofertados por los alumnos de nivel 3.
                          </p>
                        </div>
                        <span className="px-3 py-1 bg-amber-100 text-amber-800 text-xs font-bold rounded-full border border-amber-200 shrink-0">
                          {studentLevel3Announcements.length} {studentLevel3Announcements.length === 1 ? 'anuncio' : 'anuncios'} de alumnos
                        </span>
                      </div>

                      {studentLevel3Announcements.length === 0 ? (
                        <div className="py-8 text-center text-slate-400 bg-white rounded-xl border border-slate-200">
                          <Store className="w-10 h-10 mx-auto mb-2 opacity-30 text-slate-500" />
                          <p className="text-sm font-semibold text-slate-600">No hay anuncios de alumnos de nivel 3 publicados actualmente</p>
                          <p className="text-xs text-slate-400 mt-1">Los anuncios que publiquen los alumnos en El Des-Tornillo aparecerán aquí.</p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                          {studentLevel3Announcements.map((ann) => (
                            <div key={ann.id} className="bg-white rounded-xl p-4 border border-slate-200 shadow-sm flex flex-col justify-between space-y-3">
                              <div className="space-y-2">
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <h4 className="font-bold text-slate-900 text-sm leading-snug">{ann.title}</h4>
                                    <div className="flex items-center gap-1.5 mt-0.5 text-xs text-slate-500 font-medium">
                                      <span>Vendedor:</span>
                                      <strong className="text-slate-800">{ann.sellerName || 'Alumno'}</strong>
                                      <span className="px-1.5 py-0.2 bg-amber-100 text-amber-800 rounded text-[10px] font-bold">Nivel 3</span>
                                    </div>
                                  </div>
                                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-amber-500/10 text-amber-800 border border-amber-500/20 shrink-0">
                                    El Des-Tornillo
                                  </span>
                                </div>

                                <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium">
                                  <span className="font-mono font-bold text-slate-600">
                                    Stock: {ann.stock === undefined || ann.stock === null || ann.stock === 'ilimitado' ? 'Ilimitado' : `${ann.stock} u.`}
                                  </span>
                                  <span>•</span>
                                  <span>{ann.presentation || 'Unidades'}</span>
                                </div>

                                {ann.description && (
                                  <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">{ann.description}</p>
                                )}
                              </div>

                              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                                <div>
                                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Precio unitario</span>
                                  <span className="text-lg font-bold font-mono text-emerald-700">
                                    {Number(ann.pricePerUnit ?? 0).toLocaleString('es-ES', { minimumFractionDigits: 2 })} €
                                  </span>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => setDeletingAnn(ann)}
                                  className="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 hover:text-rose-800 border border-rose-200 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5"
                                  title="Eliminar anuncio del alumno"
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                                  <span>Eliminar</span>
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </motion.div>
            )}

            {/* TRANSFERS LEDGER TAB */}
            {activeTab === 'transfers' && (
              <motion.div
                key="transfers-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="font-display font-bold text-slate-800 text-base">Libro diario de asientos de transferencia</h3>
                    <span className="text-xs font-semibold text-slate-400 bg-slate-100 px-2.5 py-1 rounded-full">
                      {loadedResources.transfers
                        ? `${transfers.length} ${transfers.length === 1 ? 'operación' : 'operaciones'}`
                        : '—'}
                    </span>
                  </div>
                  {renderSectionRefreshControls(['transfers'])}
                </div>
                {renderSectionSyncErrors(['transfers'])}

                {transfers.length === 0 ? (
                  <div className="py-12 text-center text-slate-400">
                    <History className="w-12 h-12 mx-auto mb-3 opacity-30 text-slate-500" />
                    <p className="font-semibold text-slate-600">Aún no se han realizado transferencias</p>
                    <p className="text-xs text-slate-400 mt-1">Los movimientos de los alumnos aparecerán en este diario mercantil de manera inmediata.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-100 text-xs font-bold text-slate-400 uppercase tracking-wider">
                          <th className="py-3 px-2">Fecha y hora</th>
                          <th className="py-3 px-2">Emisor (debe)</th>
                          <th className="py-3 px-2">Receptor (haber)</th>
                          <th className="py-3 px-2">Concepto contable</th>
                          <th className="py-3 px-2 text-right">Importe</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {transfers.map((tx) => (
                          <tr key={tx.id} className="hover:bg-slate-50/50 transition-all text-sm text-slate-700">
                            <td className="py-4 px-2 whitespace-nowrap text-xs text-slate-400 font-mono">
                              {new Date(tx.timestamp).toLocaleString('es-ES')}
                            </td>
                            <td className="py-4 px-2">
                              <div>
                                <span className="font-semibold text-slate-900">{tx.senderName}</span>
                                <span className="block font-mono text-[10px] text-slate-400 tracking-tight">{tx.senderAccount}</span>
                              </div>
                            </td>
                            <td className="py-4 px-2">
                              <div>
                                <span className="font-semibold text-slate-900">{tx.receiverName}</span>
                                <span className="block font-mono text-[10px] text-slate-400 tracking-tight">{tx.receiverAccount}</span>
                              </div>
                            </td>
                            <td className="py-4 px-2 max-w-xs truncate text-slate-600" title={tx.concept}>
                              {tx.concept}
                            </td>
                            <td className="py-4 px-2 text-right font-mono font-bold text-rose-600 whitespace-nowrap">
                              {formatNumber(tx.amount)} €
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </motion.div>
            )}

            {/* AUDIT LOGS TAB */}
            {activeTab === 'logs' && (
              <motion.div
                key="logs-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2">
                  <div>
                    <h3 className="font-display font-bold text-slate-800 text-base">Registro de acciones del banco central (profesor)</h3>
                    <p className="text-xs text-slate-400">Historial de auditoría inmutable de creaciones, eliminaciones y regulaciones de capital.</p>
                  </div>
                  {renderSectionRefreshControls(['logs'])}
                </div>
                {renderSectionSyncErrors(['logs'])}

                {logs.length === 0 ? (
                  <div className="py-12 text-center text-slate-400">
                    <FileText className="w-12 h-12 mx-auto mb-3 opacity-30 text-slate-500" />
                    <p className="font-semibold text-slate-600">No hay registros de auditoría todavía</p>
                  </div>
                ) : (
                  <div className="space-y-3 max-h-[500px] overflow-y-auto pr-2">
                    {logs.map((log) => (
                      <div key={log.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 flex items-start space-x-3 text-xs text-slate-600">
                        <span className="font-mono text-slate-400 mt-0.5 shrink-0">
                          {new Date(log.timestamp).toLocaleTimeString('es-ES')}
                        </span>
                        
                        <div className="flex-1">
                          <div className="flex items-center space-x-2 mb-1">
                            <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${
                              log.action === 'BALANCE_ADJUSTMENT' ? 'bg-amber-100 text-amber-800' :
                              log.action === 'CREATE_USER' ? 'bg-emerald-100 text-emerald-800' :
                              log.action === 'DELETE_USER' ? 'bg-rose-100 text-rose-800' : 'bg-slate-200 text-slate-800'
                            }`}>
                              {log.action}
                            </span>
                          </div>
                          <p className="text-slate-800 font-medium text-sm leading-relaxed">{log.details}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            )}

            {/* LOANS MANAGEMENT TAB */}
            {activeTab === 'loans' && (
              <motion.div
                key="loans-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
              >
                <TeacherLoanManagement />
              </motion.div>
            )}

            {/* RESET SIMULATION TAB */}
            {activeTab === 'reset' && (
              <motion.div
                key="reset-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="max-w-xl mx-auto py-4 space-y-6"
              >
                {/* TEACHER CREDENTIALS & SECURITY */}
                <div className="bg-white rounded-2xl p-6 border border-slate-200/60 shadow-sm space-y-3 animate-fade-in">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center space-x-3 text-slate-800">
                      <div className="p-2.5 bg-amber-50 text-amber-700 rounded-xl">
                        <KeyRound className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold font-display text-slate-900">Seguridad de la cuenta docente</h4>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Usuario: <strong className="text-slate-800">{currentUser.username || 'pupdaniel'}</strong> • {currentUser.name}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                      <button
                        type="button"
                        onClick={() => setActiveTab('teacher_account')}
                        className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs rounded-xl transition-all flex items-center justify-center space-x-1.5 cursor-pointer"
                      >
                        <Wallet className="w-4 h-4 text-amber-600" />
                        <span>Cuenta bancaria del profesor</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsPasswordModalOpen(true)}
                        className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs rounded-xl transition-all flex items-center justify-center space-x-1.5 cursor-pointer shadow-xs"
                      >
                        <KeyRound className="w-4 h-4" />
                        <span>Cambiar contraseña</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* BACKUP & RESTORE SECTION */}
                <div className="bg-white rounded-2xl p-6 border border-slate-200/60 shadow-sm space-y-5 animate-fade-in">
                  <div className="flex items-center space-x-3 text-slate-800">
                    <div className="p-2.5 bg-amber-50 text-amber-600 rounded-xl">
                      <Database className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold font-display text-slate-900">Copias de seguridad y salvaguarda</h4>
                      <p className="text-xs text-slate-500 mt-0.5">Guarda los datos del simulador en Google Drive o descárgalos localmente.</p>
                    </div>
                  </div>

                  {backupSuccess && (
                    <div className="bg-emerald-50 border-l-4 border-emerald-500 p-3.5 rounded-r-xl flex items-center space-x-2.5 text-xs text-emerald-800 font-semibold animate-fade-in">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                      <span>{backupSuccess}</span>
                    </div>
                  )}

                  {backupError && (
                    <div className="bg-rose-50 border-l-4 border-rose-500 p-3.5 rounded-r-xl flex items-center space-x-2.5 text-xs text-rose-800 font-semibold animate-fade-in">
                      <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                      <span>{backupError}</span>
                    </div>
                  )}

                  {/* Supabase Database Connection Block */}
                  <div className="p-5 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-4">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center space-x-2.5">
                        <div className={`p-2 rounded-xl ${supabaseStatus?.connected ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'}`}>
                          <Database className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-bold text-slate-800 block">Base de datos PostgreSQL (Supabase)</span>
                          <span className="text-[10px] text-slate-500 block">
                            {supabaseStatus?.connected 
                              ? `Conectado: ${supabaseStatus.dbUrlMasked || 'DATABASE_URL'}`
                              : 'Ingresa tu DATABASE_URL de Supabase para conectar y crear las tablas.'}
                          </span>
                        </div>
                      </div>

                      {supabaseStatus?.connected ? (
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold text-emerald-700 bg-emerald-100/80 rounded-lg">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                            Conectado
                          </span>
                          <button
                            type="button"
                            disabled={isConnectingSupabase}
                            onClick={handleSyncSupabase}
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all flex items-center space-x-1 cursor-pointer shadow-xs disabled:opacity-50"
                            title="Sincronizar tablas locales y remotas"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${isConnectingSupabase ? 'animate-spin' : ''}`} />
                            <span>Sincronizar tablas</span>
                          </button>
                          <button
                            type="button"
                            disabled={isConnectingSupabase}
                            onClick={handleReconcileBalances}
                            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl transition-all flex items-center space-x-1 cursor-pointer shadow-xs disabled:opacity-50"
                            title="Comprobar y cuadrar matemáticamente los saldos con todos los movimientos contables registrados"
                          >
                            <Coins className="w-3.5 h-3.5" />
                            <span>Conciliar saldos</span>
                          </button>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold text-amber-700 bg-amber-100/80 rounded-lg">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                          {loadedResources.supabaseStatus ? 'Sin conexión' : 'Sin comprobar'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-end">
                      {renderSectionRefreshControls(['supabaseStatus'])}
                    </div>
                    {renderSectionSyncErrors(['supabaseStatus'])}

                    {/* Messages */}
                    {supabaseMsg && (
                      <div className="p-3 bg-emerald-50 border border-emerald-200/80 rounded-xl text-xs text-emerald-800 font-medium flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{supabaseMsg}</span>
                      </div>
                    )}

                    {(supabaseErr || (supabaseStatus && !supabaseStatus.connected && supabaseStatus.error)) && (
                      <div className="p-3 bg-rose-50 border border-rose-200/80 rounded-xl text-xs text-rose-800 font-medium flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                        <span>{supabaseErr || supabaseStatus?.error || 'No se pudo establecer conexión con Supabase.'}</span>
                      </div>
                    )}

                    {/* Connection Form */}
                    <div className="bg-white p-4 rounded-xl border border-slate-200/60 shadow-xs space-y-3">
                      <label className="block text-xs font-semibold text-slate-700">
                        {supabaseStatus?.connected ? 'Actualizar URL de conexión (DATABASE_URL):' : 'URL de conexión PostgreSQL / Supabase (DATABASE_URL):'}
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={supabaseUrlInput}
                          onChange={(e) => setSupabaseUrlInput(e.target.value)}
                          placeholder="postgresql://postgres:[PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres"
                          className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                        />
                        <button
                          type="button"
                          disabled={isConnectingSupabase || !supabaseUrlInput.trim()}
                          onClick={handleConnectSupabase}
                          className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition-all flex items-center justify-center space-x-1.5 cursor-pointer shadow-xs disabled:opacity-50 shrink-0"
                        >
                          <Database className="w-3.5 h-3.5 text-amber-400" />
                          <span>{isConnectingSupabase ? 'Conectando...' : 'Conectar y crear tablas'}</span>
                        </button>
                      </div>

                      <div className="pt-2 border-t border-slate-100">
                        <p className="text-xs font-semibold text-slate-700 mb-2">Tablas automáticas en Supabase:</p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-between">
                            <div>
                              <span className="font-mono text-slate-700 font-bold block">cuentas</span>
                              <span className="text-[10px] text-slate-400">id, alumno, saldo</span>
                            </div>
                            <span className="text-slate-600 font-mono text-[11px] font-bold">
                              {supabaseStatus?.cuentasCount !== undefined ? `${supabaseStatus.cuentasCount} registros` : '-'}
                            </span>
                          </div>
                          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-between">
                            <div>
                              <span className="font-mono text-slate-700 font-bold block">movimientos</span>
                              <span className="text-[10px] text-slate-400">id, cuenta_id, tipo, importe, fecha, concepto</span>
                            </div>
                            <span className="text-slate-600 font-mono text-[11px] font-bold">
                              {supabaseStatus?.movimientosCount !== undefined ? `${supabaseStatus.movimientosCount} registros` : '-'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {(isExportingBackup || isInspectingBackup || isRestoringBackup) && (
                    <div className="bg-amber-50 border-l-4 border-amber-500 p-3.5 rounded-r-xl flex items-center space-x-2.5 text-xs text-amber-900 font-semibold animate-fade-in">
                      <RefreshCw className="w-4 h-4 text-amber-600 shrink-0 animate-spin" />
                      <span>
                        {isExportingBackup
                          ? 'Generando instantánea de solo lectura desde PostgreSQL/Supabase...'
                          : isInspectingBackup
                            ? 'Validando estructura, inventario e integridad de la copia seleccionada...'
                            : 'Restaurando copia de seguridad de forma atómica en PostgreSQL/Supabase...'}
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Export Card */}
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 flex flex-col justify-between">
                      <div>
                        <span className="text-xs font-bold text-slate-700 block mb-1">Exportar copia completa</span>
                        <span className="text-[11px] text-slate-400 leading-relaxed block mb-4">
                          Descarga un archivo JSON directamente desde Supabase con todas las tablas y registros de negocio de ContaLab.
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={isExportingBackup || isRestoringBackup}
                        onClick={handleManualExport}
                        className="w-full py-2 px-3 bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs rounded-lg transition-all flex items-center justify-center space-x-1.5 shadow-sm cursor-pointer disabled:opacity-50"
                      >
                        {isExportingBackup ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                        <span>{isExportingBackup ? 'Generando JSON...' : 'Descargar JSON'}</span>
                      </button>
                    </div>

                    {/* Import Card */}
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 flex flex-col justify-between">
                      <div>
                        <span className="text-xs font-bold text-slate-700 block mb-1">Importar copia</span>
                        <span className="text-[11px] text-slate-400 leading-relaxed block mb-4">
                          Selecciona un archivo JSON de copia de seguridad para revisar su resumen y confirmar la restauración en Supabase.
                        </span>
                      </div>
                      <label className={`w-full py-2 px-3 bg-slate-800 hover:bg-slate-900 text-white font-semibold text-xs rounded-lg transition-all flex items-center justify-center space-x-1.5 shadow-sm text-center ${isRestoringBackup || isExportingBackup ? 'opacity-50 pointer-events-none' : 'cursor-pointer'}`}>
                        <Upload className="w-3.5 h-3.5" />
                        <span>{isInspectingBackup ? 'Analizando archivo...' : 'Subir copia JSON'}</span>
                        <input
                          ref={backupFileInputRef}
                          type="file"
                          accept=".json"
                          disabled={isRestoringBackup || isExportingBackup}
                          onChange={handleManualImport}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Pre-restore summary & explicit confirmation */}
                  {pendingRestoreSummary && (
                    <div className={`p-4 rounded-xl border space-y-3 animate-fade-in ${
                      !pendingRestoreSummary.valid
                        ? 'bg-rose-50/70 border-rose-200'
                        : pendingRestoreSummary.format === 'legacy_v1_partial'
                          ? 'bg-amber-50/70 border-amber-200'
                          : 'bg-emerald-50/50 border-emerald-200'
                    }`}>
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div>
                          <span className="text-xs font-bold text-slate-900 block">
                            Resumen de la copia seleccionada: <span className="font-mono">{pendingRestoreFilename}</span>
                          </span>
                          <span className="text-[11px] text-slate-600 block mt-0.5">
                            Formato: <strong>{pendingRestoreSummary.formatLabel}</strong> • Fecha:{' '}
                            <strong>
                              {pendingRestoreSummary.exportedAt
                                ? new Date(pendingRestoreSummary.exportedAt).toLocaleString('es-ES')
                                : 'No especificada (formato antiguo)'}
                            </strong>
                          </span>
                        </div>
                        <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700">
                          {pendingRestoreSummary.totalTables} tablas • {pendingRestoreSummary.totalRows} registros
                        </span>
                      </div>

                      {pendingRestoreSummary.warnings.length > 0 && (
                        <div className="p-2.5 rounded-lg bg-amber-100/80 border border-amber-300 text-[11px] text-amber-900 space-y-1">
                          {pendingRestoreSummary.warnings.map((w, idx) => (
                            <p key={idx}>{w}</p>
                          ))}
                        </div>
                      )}

                      {pendingRestoreSummary.tableSummaries.length > 0 && (
                        <div className="max-h-44 overflow-y-auto bg-white rounded-lg border border-slate-200 p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                          {pendingRestoreSummary.tableSummaries.map((t) => (
                            <div key={t.tableName} className="flex items-center justify-between px-2 py-1 rounded bg-slate-50">
                              <span className="font-mono text-slate-700 truncate mr-2" title={t.tableName}>{t.tableName}</span>
                              <span className={`font-mono font-bold shrink-0 ${t.empty ? 'text-slate-400' : 'text-slate-800'}`}>
                                {t.rowCount}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isRestoringBackup}
                          onClick={handleCancelRestorePreview}
                          className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-semibold text-xs rounded-lg cursor-pointer disabled:opacity-50"
                        >
                          Cancelar
                        </button>
                        {pendingRestoreSummary.valid && pendingRestoreSummary.format === 'v2_supabase_full' && (
                          <button
                            type="button"
                            disabled={isRestoringBackup}
                            onClick={handleConfirmRestore}
                            className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {isRestoringBackup ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                            <span>{isRestoringBackup ? 'Restaurando...' : 'Confirmar y restaurar copia'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="bg-rose-50 border-l-4 border-rose-500 p-4 rounded-r-xl">
                  <div className="flex space-x-3">
                    <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0" />
                    <div>
                      <h4 className="text-sm font-bold text-rose-900 font-display">Zona de peligro: reinicio contable</h4>
                      <p className="text-xs text-rose-700 mt-1 leading-relaxed">
                        Esta acción permite reiniciar los balances y limpiar el libro diario de transferencias para comenzar una nueva práctica mercantil o una clase diferente.
                      </p>
                    </div>
                  </div>
                </div>

                <form onSubmit={handleResetSimulation} className="space-y-6">
                  {resetSuccess && (
                    <div className="bg-emerald-50 border-l-4 border-emerald-500 p-4 rounded-r-xl flex items-center space-x-3">
                      <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                      <span className="text-sm text-emerald-800 font-semibold">{resetSuccess}</span>
                    </div>
                  )}

                  <div className="bg-slate-50 rounded-2xl p-6 border border-slate-100 space-y-4">
                    <h4 className="text-sm font-bold text-slate-800">Opciones de reinicio</h4>
                    
                    <div className="space-y-3">
                      <label className="flex items-start space-x-3 cursor-pointer">
                        <input
                          type="radio"
                          checked={resetKeepUsers === true}
                          onChange={() => setResetKeepUsers(true)}
                          className="mt-1 text-blue-600 focus:ring-blue-500"
                        />
                        <div>
                          <span className="text-sm font-semibold text-slate-800 block">Mantener alumnos y restablecer saldos</span>
                          <span className="text-xs text-slate-400 block mt-0.5">Mantiene las cuentas y claves de los alumnos, pero borra su historial y establece sus saldos al valor predefinido.</span>
                        </div>
                      </label>

                      <label className="flex items-start space-x-3 cursor-pointer">
                        <input
                          type="radio"
                          checked={resetKeepUsers === false}
                          onChange={() => setResetKeepUsers(false)}
                          className="mt-1 text-rose-600 focus:ring-rose-500"
                        />
                        <div>
                          <span className="text-sm font-semibold text-slate-800 block">Eliminar todo (cero absoluto)</span>
                          <span className="text-xs text-slate-400 block mt-0.5">Elimina todas las cuentas de alumnos, claves, movimientos y registros guardados en la app y en Supabase para empezar de cero sin cuentas predeterminadas.</span>
                        </div>
                      </label>
                    </div>

                    <div className="border-t border-slate-200/50 pt-4 mt-4">
                      <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
                        Saldo inicial por defecto para alumnos
                      </label>
                      <div className="relative rounded-xl max-w-[200px]">
                        <input
                          type="number"
                          value={resetDefaultBalance}
                          onChange={(e) => setResetDefaultBalance(e.target.value)}
                          min="0"
                          required
                          className="block w-full pr-10 py-2 border border-slate-200 bg-white rounded-xl text-sm font-mono text-slate-900"
                        />
                        <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-slate-400 text-sm font-mono">
                          €
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      Escribe <code className="font-mono bg-slate-100 px-1 border rounded text-rose-600 font-bold">reiniciar</code> para confirmar:
                    </label>
                    <input
                      type="text"
                      value={resetConfirmText}
                      onChange={(e) => setResetConfirmText(e.target.value)}
                      required
                      placeholder="Reiniciar"
                      className="block w-full py-2.5 px-3 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-rose-500 focus:outline-none focus:border-rose-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={resetConfirmText.toLowerCase() !== 'reiniciar'}
                    className="w-full flex justify-center items-center py-3 px-4 rounded-xl text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-md shadow-rose-100 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4 mr-2" />
                    <span>Ejecutar reinicio del simulador</span>
                  </button>
                </form>
              </motion.div>
            )}

            {/* VERIFICATION TAB */}
            {activeTab === 'verification' && (
              <motion.div
                key="verification-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
              >
                <TeacherDeferredPaymentsVerification />
              </motion.div>
            )}

            {/* SCREWDRIVER LISTINGS TAB (LEVEL 2 EXCLUSIVE) */}
            {activeTab === 'screwdriver_listings' && (
              <motion.div
                key="screwdriver-listings-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
              >
                <TeacherScrewdriverListingsManagement currentUser={currentUser} />
              </motion.div>
            )}

            {/* TEACHER POPUPS TAB */}
            {activeTab === 'popups' && (
              <motion.div
                key="popups-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
              >
                <TeacherPopupsManagement currentUser={currentUser} />
              </motion.div>
            )}

          </AnimatePresence>
        </div>
      </main>

      <Footer />

      {/* CREATE STUDENT MODAL */}
      <AnimatePresence>
        {showCreateModal && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl border border-slate-100 shadow-2xl max-w-md w-full overflow-hidden"
            >
              <div className="bg-slate-900 text-white px-6 py-4 flex justify-between items-center">
                <h3 className="font-display font-bold text-base flex items-center">
                  <UserPlus className="w-5 h-5 mr-2 text-amber-400" />
                  Nueva cuenta de alumno
                </h3>
                <button 
                  onClick={() => setShowCreateModal(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleCreateUser} className="p-6 space-y-4">
                {createError && (
                  <div className="bg-rose-50 border-l-4 border-rose-500 p-3 rounded-r-lg text-xs font-semibold text-rose-700">
                    {createError}
                  </div>
                )}
                {createSuccess && (
                  <div className="bg-emerald-50 border-l-4 border-emerald-500 p-3 rounded-r-lg text-xs font-semibold text-emerald-700">
                    {createSuccess}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Nombre completo del alumno</label>
                  <input
                    type="text"
                    required
                    value={newUserName}
                    onChange={(e) => setNewUserName(e.target.value)}
                    placeholder="Ej. Daniel Arnaiz"
                    className="block w-full px-3 py-2 border border-slate-200 rounded-xl bg-slate-50 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Usuario de acceso</label>
                    <input
                      type="text"
                      required
                      value={newUserUsername}
                      onChange={(e) => setNewUserUsername(e.target.value)}
                      placeholder="Ej. daniel"
                      className="block w-full px-3 py-2 border border-slate-200 rounded-xl bg-slate-50 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Contraseña</label>
                    <input
                      type="text"
                      required
                      value={newUserPassword}
                      onChange={(e) => setNewUserPassword(e.target.value)}
                      placeholder="Ej. 123"
                      className="block w-full px-3 py-2 border border-slate-200 rounded-xl bg-slate-50 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500 font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Nivel de la cuenta del alumno</label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setNewUserLevel('1')}
                      className={`py-2 px-3 text-xs font-bold rounded-xl border flex flex-col items-center justify-center space-y-0.5 transition-all cursor-pointer ${
                        newUserLevel === '1'
                          ? 'border-amber-600 bg-amber-50 text-amber-800 ring-2 ring-amber-500/20'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span>Nivel 1</span>
                      <span className="text-[10px] text-slate-400 font-normal">Inicial</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewUserLevel('2')}
                      className={`py-2 px-3 text-xs font-bold rounded-xl border flex flex-col items-center justify-center space-y-0.5 transition-all cursor-pointer ${
                        newUserLevel === '2'
                          ? 'border-amber-600 bg-amber-50 text-amber-800 ring-2 ring-amber-500/20'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span>Nivel 2</span>
                      <span className="text-[10px] text-slate-400 font-normal">Intermedio</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewUserLevel('3')}
                      className={`py-2 px-3 text-xs font-bold rounded-xl border flex flex-col items-center justify-center space-y-0.5 transition-all cursor-pointer ${
                        newUserLevel === '3'
                          ? 'border-amber-600 bg-amber-50 text-amber-800 ring-2 ring-amber-500/20'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span>Nivel 3</span>
                      <span className="text-[10px] text-slate-400 font-normal">Avanzado</span>
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">
                    Indica las capacidades operativas del alumno (Nivel 1: Venta de producto final y compras a Nivel 1).
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Saldo de apertura (€)</label>
                  <input
                    type="number"
                    value={newUserInitialBalance}
                    onChange={(e) => setNewUserInitialBalance(e.target.value)}
                    min="0"
                    placeholder="1000"
                    className="block w-full px-3 py-2 border border-slate-200 rounded-xl bg-slate-50 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500 font-mono"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    Número de cuenta (IBAN) simulado de la UE se generará de manera automática.
                  </p>
                </div>

                <div className="pt-2 flex space-x-3">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-md transition-colors cursor-pointer"
                  >
                    Crear cuenta
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ADJUST FUNDS MODAL */}
      <AnimatePresence>
        {selectedUser && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl border border-slate-100 shadow-2xl max-w-md w-full overflow-hidden"
            >
              <div className="bg-slate-900 text-white px-6 py-4 flex justify-between items-center">
                <h3 className="font-display font-bold text-base flex items-center">
                  <Coins className="w-5 h-5 mr-2 text-amber-400" />
                  Regular fondos de alumno
                </h3>
                <button 
                  onClick={() => setSelectedUser(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleAdjustBalance} className="p-6 space-y-4">
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100 flex justify-between items-center">
                  <div>
                    <p className="text-xs font-bold text-slate-400 uppercase">Alumno</p>
                    <p className="font-bold text-slate-800 font-display text-sm">{selectedUser.name}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-bold text-slate-400 uppercase">Saldo actual</p>
                    <p className="font-mono font-bold text-slate-900 text-base">{formatNumber(selectedUser.balance)} €</p>
                  </div>
                </div>

                {adjustError && (
                  <div className="bg-rose-50 border-l-4 border-rose-500 p-3 rounded-r-lg text-xs font-semibold text-rose-700">
                    {adjustError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Acción contable</label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setAdjustAction('add')}
                      className={`py-2 px-3 text-xs font-bold rounded-xl border flex flex-col items-center justify-center space-y-1 transition-all cursor-pointer ${
                        adjustAction === 'add' 
                          ? 'border-amber-600 bg-amber-50 text-amber-700' 
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Plus className="w-4 h-4" />
                      <span>Añadir (+)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjustAction('subtract')}
                      className={`py-2 px-3 text-xs font-bold rounded-xl border flex flex-col items-center justify-center space-y-1 transition-all cursor-pointer ${
                        adjustAction === 'subtract' 
                          ? 'border-rose-600 bg-rose-50 text-rose-700' 
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Minus className="w-4 h-4" />
                      <span>Quitar (-)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjustAction('set')}
                      className={`py-2 px-3 text-xs font-bold rounded-xl border flex flex-col items-center justify-center space-y-1 transition-all cursor-pointer ${
                        adjustAction === 'set' 
                          ? 'border-slate-900 bg-slate-900 text-white' 
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Settings className="w-4 h-4" />
                      <span>Fijar (=)</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Importe en euros (€)</label>
                  <div className="relative rounded-xl">
                    <input
                      type="number"
                      required
                      value={adjustAmount}
                      onChange={(e) => setAdjustAmount(e.target.value)}
                      min="0"
                      placeholder="0.00"
                      className="block w-full py-2.5 px-3 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                    />
                    <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-slate-400 font-mono text-sm">
                      €
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Concepto de la transacción forzada</label>
                  <input
                    type="text"
                    value={adjustConcept}
                    onChange={(e) => setAdjustConcept(e.target.value)}
                    placeholder="Ej. Corrección de saldo por el profesor, ajuste de evaluación..."
                    className="block w-full py-2.5 px-3 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    Este concepto aparecerá registrado en el libro diario de transferencias del alumno.
                  </p>
                </div>

                <div className="pt-2 flex space-x-3">
                  <button
                    type="button"
                    onClick={() => setSelectedUser(null)}
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-md transition-colors cursor-pointer"
                  >
                    Guardar ajuste
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* EDIT STUDENT DETAILS MODAL */}
      <AnimatePresence>
        {editUserTarget && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl border border-slate-100 shadow-2xl max-w-md w-full overflow-hidden"
            >
              <div className="bg-slate-900 text-white px-6 py-4 flex justify-between items-center">
                <h3 className="font-display font-bold text-base flex items-center">
                  <Edit3 className="w-5 h-5 mr-2 text-amber-400" />
                  Editar datos de alumno
                </h3>
                <button 
                  onClick={() => setEditUserTarget(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleEditUserSubmit} className="p-6 space-y-4">
                {editError && (
                  <div className="bg-rose-50 border-l-4 border-rose-500 p-3 rounded-r-lg text-xs font-semibold text-rose-700">
                    {editError}
                  </div>
                )}
                {editSuccess && (
                  <div className="bg-emerald-50 border-l-4 border-emerald-500 p-3 rounded-r-lg text-xs font-semibold text-emerald-700">
                    {editSuccess}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Nombre completo</label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="block w-full py-2.5 px-3 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Usuario de acceso</label>
                  <input
                    type="text"
                    required
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value)}
                    className="block w-full py-2.5 px-3 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Nueva contraseña (opcional)</label>
                  <input
                    type="password"
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    placeholder="Dejar en blanco para mantener la contraseña actual"
                    className="block w-full py-2.5 px-3 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    Por seguridad no se muestra la clave actual. Rellena este campo solo si deseas asignar o restablecer una nueva contraseña.
                  </p>
                </div>

                <div className="pt-2 flex space-x-3">
                  <button
                    type="button"
                    onClick={() => setEditUserTarget(null)}
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isEditingUser}
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isEditingUser ? 'Guardando...' : 'Guardar cambios'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* DELETE CONFIRMATION MODAL */}
      <AnimatePresence>
        {deleteTarget && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl border border-slate-100 shadow-2xl max-w-md w-full overflow-hidden"
            >
              <div className="bg-rose-950 text-white px-6 py-4 flex justify-between items-center">
                <h3 className="font-display font-bold text-base flex items-center">
                  <AlertTriangle className="w-5 h-5 mr-2 text-rose-400" />
                  Confirmar eliminación de cuenta
                </h3>
                <button 
                  onClick={() => setDeleteTarget(null)}
                  className="p-1 rounded-lg text-rose-300 hover:text-white hover:bg-rose-900 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="bg-rose-50 border-l-4 border-rose-500 p-4 rounded-r-xl space-y-2">
                  <h4 className="text-xs font-bold text-rose-800 uppercase tracking-wider">¡Atención! Operación irreversible</h4>
                  <p className="text-xs text-rose-700 leading-relaxed">
                    Estás a punto de eliminar permanentemente la cuenta de <strong className="font-bold">{deleteTarget.name}</strong>. Se destruirá su saldo disponible de <strong className="font-bold">{formatNumber(deleteTarget.balance)} €</strong> y no podrá volver a iniciar sesión.
                  </p>
                </div>

                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100/80 text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-medium">Nombre:</span>
                    <span className="font-bold text-slate-800">{deleteTarget.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-medium">Usuario:</span>
                    <span className="font-mono bg-slate-100 px-1 rounded text-slate-700">{deleteTarget.username}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-medium">IBAN:</span>
                    <span className="font-mono bg-slate-100 px-1 rounded text-slate-700">{deleteTarget.accountNumber}</span>
                  </div>
                </div>

                {deleteError && (
                  <div className="bg-rose-50 border-l-4 border-rose-500 p-3 rounded-r-lg text-xs font-semibold text-rose-700">
                    {deleteError}
                  </div>
                )}

                <p className="text-[11px] text-slate-400 leading-normal italic text-center">
                  Para mantener la integridad mercantil, el registro de las transferencias emitidas o recibidas por este alumno no se eliminará del libro diario de operaciones.
                </p>

                <div className="pt-2 flex space-x-3">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteUser}
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-md transition-colors cursor-pointer"
                  >
                    Sí, eliminar cuenta
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ADJUST FUNDS MODAL */}
      <AnimatePresence>
        {selectedUser && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl shadow-xl border border-slate-100 max-w-md w-full overflow-hidden"
            >
              <div className="bg-slate-900 text-white px-6 py-4 flex justify-between items-center">
                <h3 className="font-display font-bold text-base flex items-center">
                  <Coins className="w-5 h-5 mr-2 text-amber-400" />
                  Regular fondos de alumno
                </h3>
                <button 
                  onClick={() => setSelectedUser(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleAdjustBalance} className="p-6 space-y-4">
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100 flex justify-between items-center">
                  <div>
                    <p className="text-xs font-bold text-slate-400 uppercase">Alumno</p>
                    <p className="font-bold text-slate-800 font-display text-sm">{selectedUser.name}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-bold text-slate-400 uppercase">Saldo actual</p>
                    <p className="font-mono font-bold text-slate-900 text-base">{formatNumber(selectedUser.balance)} €</p>
                  </div>
                </div>

                {adjustError && (
                  <div className="bg-rose-50 border-l-4 border-rose-500 p-3 rounded-r-lg text-xs font-semibold text-rose-700">
                    {adjustError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Acción contable</label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setAdjustAction('add')}
                      className={`py-2 px-3 text-xs font-bold rounded-xl border flex flex-col items-center justify-center space-y-1 transition-all cursor-pointer ${
                        adjustAction === 'add' 
                          ? 'border-amber-600 bg-amber-50 text-amber-700' 
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Plus className="w-4 h-4" />
                      <span>Añadir (+)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjustAction('subtract')}
                      className={`py-2 px-3 text-xs font-bold rounded-xl border flex flex-col items-center justify-center space-y-1 transition-all cursor-pointer ${
                        adjustAction === 'subtract' 
                          ? 'border-rose-600 bg-rose-50 text-rose-700' 
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Minus className="w-4 h-4" />
                      <span>Quitar (-)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjustAction('set')}
                      className={`py-2 px-3 text-xs font-bold rounded-xl border flex flex-col items-center justify-center space-y-1 transition-all cursor-pointer ${
                        adjustAction === 'set' 
                          ? 'border-slate-900 bg-slate-900 text-white' 
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Settings className="w-4 h-4" />
                      <span>Fijar (=)</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Importe en euros (€)</label>
                  <div className="relative rounded-xl">
                    <input
                      type="number"
                      required
                      value={adjustAmount}
                      onChange={(e) => setAdjustAmount(e.target.value)}
                      min="0"
                      placeholder="0.00"
                      className="block w-full py-2.5 px-3 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                    />
                    <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-slate-400 font-mono text-sm">
                      €
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Concepto de la transacción forzada</label>
                  <input
                    type="text"
                    value={adjustConcept}
                    onChange={(e) => setAdjustConcept(e.target.value)}
                    placeholder="Ej. Corrección de saldo por el profesor, ajuste de evaluación..."
                    className="block w-full py-2.5 px-3 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    Este concepto aparecerá registrado en el libro diario de transferencias del alumno.
                  </p>
                </div>

                <div className="pt-2 flex space-x-3">
                  <button
                    type="button"
                    onClick={() => setSelectedUser(null)}
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-md transition-colors cursor-pointer"
                  >
                    Guardar ajuste
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* EDIT STUDENT DETAILS MODAL */}
      <AnimatePresence>
        {editUserTarget && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl border border-slate-100 shadow-2xl max-w-md w-full overflow-hidden"
            >
              <div className="bg-slate-900 text-white px-6 py-4 flex justify-between items-center">
                <h3 className="font-display font-bold text-base flex items-center">
                  <Edit3 className="w-5 h-5 mr-2 text-amber-400" />
                  Editar datos de alumno
                </h3>
                <button 
                  onClick={() => setEditUserTarget(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleEditUserSubmit} className="p-6 space-y-4">
                {editError && (
                  <div className="bg-rose-50 border-l-4 border-rose-500 p-3 rounded-r-lg text-xs font-semibold text-rose-700">
                    {editError}
                  </div>
                )}
                {editSuccess && (
                  <div className="bg-emerald-50 border-l-4 border-emerald-500 p-3 rounded-r-lg text-xs font-semibold text-emerald-700">
                    {editSuccess}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Nombre completo</label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="block w-full py-2.5 px-3 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Usuario de acceso</label>
                  <input
                    type="text"
                    required
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value)}
                    className="block w-full py-2.5 px-3 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Nueva contraseña (opcional)</label>
                  <input
                    type="password"
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    placeholder="Dejar en blanco para mantener la contraseña actual"
                    className="block w-full py-2.5 px-3 border border-slate-200 rounded-xl text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    Por seguridad no se muestra la clave actual. Rellena este campo solo si deseas asignar o restablecer una nueva contraseña.
                  </p>
                </div>

                <div className="pt-2 flex space-x-3">
                  <button
                    type="button"
                    onClick={() => setEditUserTarget(null)}
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isEditingUser}
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isEditingUser ? 'Guardando...' : 'Guardar cambios'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* DELETE CONFIRMATION MODAL */}
      <AnimatePresence>
        {deleteTarget && (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl border border-slate-100 shadow-2xl max-w-md w-full overflow-hidden"
            >
              <div className="bg-rose-950 text-white px-6 py-4 flex justify-between items-center">
                <h3 className="font-display font-bold text-base flex items-center">
                  <AlertTriangle className="w-5 h-5 mr-2 text-rose-400" />
                  Confirmar eliminación de cuenta
                </h3>
                <button 
                  onClick={() => setDeleteTarget(null)}
                  className="p-1 rounded-lg text-rose-300 hover:text-white hover:bg-rose-900 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="bg-rose-50 border-l-4 border-rose-500 p-4 rounded-r-xl space-y-2">
                  <h4 className="text-xs font-bold text-rose-800 uppercase tracking-wider">¡Atención! Operación irreversible</h4>
                  <p className="text-xs text-rose-700 leading-relaxed">
                    Estás a punto de eliminar permanentemente la cuenta de <strong className="font-bold">{deleteTarget.name}</strong>. Se destruirá su saldo disponible de <strong className="font-bold">{formatNumber(deleteTarget.balance)} €</strong> y no podrá volver a iniciar sesión.
                  </p>
                </div>

                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100/80 text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-medium">Nombre:</span>
                    <span className="font-bold text-slate-800">{deleteTarget.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-medium">Usuario:</span>
                    <span className="font-mono bg-slate-100 px-1 rounded text-slate-700">{deleteTarget.username}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-medium">IBAN:</span>
                    <span className="font-mono bg-slate-100 px-1 rounded text-slate-700">{deleteTarget.accountNumber}</span>
                  </div>
                </div>

                {deleteError && (
                  <div className="bg-rose-50 border-l-4 border-rose-500 p-3 rounded-r-lg text-xs font-semibold text-rose-700">
                    {deleteError}
                  </div>
                )}

                <p className="text-[11px] text-slate-400 leading-normal italic text-center">
                  Para mantener la integridad mercantil, el registro de las transferencias emitidas o recibidas por este alumno no se eliminará del libro diario de operaciones.
                </p>

                <div className="pt-2 flex space-x-3">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteUser}
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-md transition-colors cursor-pointer"
                  >
                    Sí, eliminar cuenta
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>


      {/* RAW MATERIALS ANNOUNCEMENT CREATE / EDIT MODAL */}
      <AnimatePresence>
        {isAnnModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200 my-8"
            >
              <div className="bg-slate-900 px-6 py-4 flex items-center justify-between border-b border-slate-800">
                <div className="flex items-center space-x-2">
                  <Package className="w-5 h-5 text-amber-400" />
                  <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                    {editingAnnFullId ? 'Editar anuncio de suministro' : 'Publicar nuevo anuncio de materia prima'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAnnModalOpen(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveAnnouncement} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
                {/* Preset Selector */}
                <div>
                  <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider block mb-2">
                    Plantillas rápidas:
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['hierro', 'plastico', 'epoxi'] as const).map((key) => {
                      const preset = TEACHER_PRODUCT_PRESETS[key];
                      const isSelected = annPreset === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => handleSelectAnnPreset(key)}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-500/20'
                              : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <div className="text-xs font-bold text-slate-900 leading-snug">{preset.title}</div>
                          <div className="text-[10px] text-slate-500 mt-0.5">{preset.presentation}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Title */}
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Título del suministro *
                  </label>
                  <input
                    type="text"
                    required
                    value={annTitle}
                    onChange={(e) => {
                      setAnnTitle(e.target.value);
                      setAnnPreset('custom');
                    }}
                    placeholder="Ej. Fragmentos de hierro"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 bg-white"
                  />
                </div>

                {/* Presentation & Material Type */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">
                      Presentación *
                    </label>
                    <input
                      type="text"
                      required
                      value={annPresentation}
                      onChange={(e) => setAnnPresentation(e.target.value)}
                      placeholder="Ej. Pallet de 1.000 kg"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">
                      Tipo de material
                    </label>
                    <select
                      value={annMaterialType}
                      onChange={(e) => setAnnMaterialType(e.target.value as any)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 bg-white"
                    >
                      <option value="hierro">Fragmentos de hierro (Materia prima)</option>
                      <option value="plastico">Pellets de plástico (Inyección mangos)</option>
                      <option value="epoxi">Pegamento epoxi (Lata pegamento)</option>
                      <option value="producto_final">Otro / Producto terminado</option>
                    </select>
                  </div>
                </div>

                {/* Price and Stock */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">
                      Precio unitario (€) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={annPrice}
                      onChange={(e) => setAnnPrice(e.target.value)}
                      placeholder="450.00"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono font-bold text-emerald-700 focus:outline-none focus:ring-2 focus:ring-amber-500 bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">
                      Stock inicial (u. o &ldquo;ilimitado&rdquo;)
                    </label>
                    <input
                      type="text"
                      value={annStock}
                      onChange={(e) => setAnnStock(e.target.value)}
                      placeholder="ilimitado o número"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 bg-white"
                    />
                  </div>
                </div>

                {/* Unit Weight and IsPallet */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">
                      Peso unitario (kg)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={annUnitWeightKg}
                      onChange={(e) => setAnnUnitWeightKg(e.target.value)}
                      placeholder="1000"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 bg-white"
                    />
                  </div>
                  <div className="flex flex-col justify-end">
                    <label className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-100">
                      <input
                        type="checkbox"
                        checked={annIsPallet}
                        onChange={(e) => setAnnIsPallet(e.target.checked)}
                        className="rounded text-amber-600 focus:ring-amber-500"
                      />
                      <span className="text-xs font-semibold text-slate-700">Ocupa espacio de palet en nave</span>
                    </label>
                  </div>
                </div>

                {/* Description */}
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Descripción del producto
                  </label>
                  <textarea
                    rows={3}
                    value={annDescription}
                    onChange={(e) => setAnnDescription(e.target.value)}
                    placeholder="Detalles sobre especificaciones técnicas, empaque, etc."
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500 bg-white"
                  />
                </div>

                {annError && (
                  <div className="bg-rose-50 border-l-4 border-rose-500 p-3 rounded-r-lg text-xs font-semibold text-rose-700">
                    {annError}
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 flex space-x-3">
                  <button
                    type="button"
                    onClick={() => setIsAnnModalOpen(false)}
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingAnn}
                    className="flex-1 py-2.5 text-center text-xs font-bold text-slate-950 bg-amber-500 hover:bg-amber-600 rounded-xl shadow-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isSubmittingAnn ? 'Guardando...' : editingAnnFullId ? 'Actualizar anuncio' : 'Publicar anuncio'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* DELETE ANNOUNCEMENT CONFIRMATION MODAL */}
      <AnimatePresence>
        {deletingAnn && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200"
            >
              <div className="bg-rose-600 px-6 py-4 flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <AlertTriangle className="w-5 h-5 text-white" />
                  <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                    {deletingAnn.isDesTornillo || deletingAnn.sellerLevel === 3 || Number(deletingAnn.sellerLevel) === 3
                      ? 'Eliminar anuncio de alumno (Nivel 3)'
                      : 'Eliminar anuncio de suministro'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setDeletingAnn(null)}
                  className="p-1 rounded-lg text-rose-200 hover:text-white hover:bg-rose-700 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <p className="text-sm text-slate-700 font-medium">
                  {deletingAnn.isDesTornillo || deletingAnn.sellerLevel === 3 || Number(deletingAnn.sellerLevel) === 3
                    ? `¿Estás seguro de que deseas eliminar este anuncio publicado por el alumno ${deletingAnn.sellerName || 'de nivel 3'}? El producto se retirará inmediatamente del catálogo El Des-Tornillo.`
                    : '¿Estás seguro de que deseas eliminar este anuncio de materia prima? Los alumnos de nivel 1 ya no podrán comprar este ítem en el mercado.'}
                </p>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1 text-xs">
                  <div className="font-bold text-slate-900">{deletingAnn.title || deletingAnn.materialName}</div>
                  {deletingAnn.sellerName && (
                    <div className="text-slate-600">Vendedor: <strong className="text-slate-800">{deletingAnn.sellerName}</strong> (Nivel {deletingAnn.sellerLevel || 3})</div>
                  )}
                  <div className="text-slate-500">{deletingAnn.presentation}</div>
                  <div className="font-mono font-bold text-emerald-700">{Number(deletingAnn.pricePerUnit ?? 0).toLocaleString('es-ES', { minimumFractionDigits: 2 })} € / ud</div>
                </div>

                <div className="pt-2 flex space-x-3">
                  <button
                    type="button"
                    onClick={() => setDeletingAnn(null)}
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDeleteAnnouncement}
                    disabled={isDeletingAnn}
                    className="flex-1 py-2.5 text-center text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isDeletingAnn ? 'Eliminando...' : 'Sí, eliminar anuncio'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ChangePasswordModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
        currentUser={currentUser}
      />
    </div>
  );
}
