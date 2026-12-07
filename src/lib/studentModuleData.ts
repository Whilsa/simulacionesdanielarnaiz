/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Infraestructura de caché en dos niveles para los módulos del alumnado y profesorado.
 *
 * Nivel 1 — Caché persistente entre sesiones (localStorage):
 * - Reservada exclusivamente a recursos no sensibles permitidos explícitamente.
 * - Sobrevive al desmontaje de componentes, cierre de sesión y cierre del navegador.
 * - Aislamiento estricto por usuario, rol, nivel y versión de esquema.
 *
 * Nivel 2 — Caché temporal en memoria (RAM):
 * - Para datos privados o altamente dinámicos (mensajes, IBAN, estados vivos, pedidos)
 *   y como espejo rápido en sesión de los datos persistentes.
 * - Deduplicación de peticiones concurrentes para la misma clave.
 * - Control de generación de sesión y épocas de invalidación para descartar
 *   respuestas tardías de sesiones anteriores o previas a una mutación.
 * - Limpieza íntegra de memoria al cerrar sesión, cambiar de usuario o recibir HTTP 401.
 * - Nunca almacena tokens, contraseñas ni credenciales.
 */

import type {
  RawMaterialInventory,
  RawMaterialOrder,
  StudentSessionData,
  TeacherScrewdriverListing,
  Transfer
} from '../types.js';

export type StudentModuleName =
  | 'bank'
  | 'company'
  | 'real_estate'
  | 'machinery'
  | 'jobs'
  | 'electricity'
  | 'telecom'
  | 'office_store'
  | 'vehicles'
  | 'raw_materials'
  | 'court'
  | (string & {});

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length?: number;
  key?(index: number): string | null;
}

export interface CacheScopeContext {
  role?: string;
  level?: number | string;
}

export interface CachedModuleEntry<T = unknown> {
  data: T;
  cachedAt: number;
  expiresAt: number;
  isStale: boolean;
  source: 'memory' | 'persistent';
}

export interface FetchModuleDataOptions<T> {
  userId: string;
  module: StudentModuleName;
  key: string;
  fetcher: () => Promise<T>;
  ttlMs?: number;
  forceRefresh?: boolean;
  persist?: boolean;
  scope?: CacheScopeContext;
  storage?: StorageLike | null;
  serializeForPersistence?: (data: T) => T;
  maxPersistentTtlMs?: number;
  now?: number;
}

export interface GetCachedModuleDataOptions {
  ttlMs?: number;
  staleAfterMs?: number;
  now?: number;
  persist?: boolean;
  scope?: CacheScopeContext;
  storage?: StorageLike | null;
}

export interface SetCachedModuleDataOptions<T> {
  ttlMs?: number;
  now?: number;
  persist?: boolean;
  scope?: CacheScopeContext;
  storage?: StorageLike | null;
  serializeForPersistence?: (data: T) => T;
  maxPersistentTtlMs?: number;
}

export interface InvalidateModuleOptions {
  includePersistent?: boolean;
  storage?: StorageLike | null;
}

interface CacheEntry<T = unknown> {
  userId: string;
  userRole?: string;
  userLevel?: number;
  module: string;
  key: string;
  data: T;
  cachedAt: number;
  expiresAt: number;
}

interface PersistentCachePayload<T = unknown> {
  schemaVersion: number;
  userId: string;
  userRole?: string;
  userLevel?: number;
  module: string;
  key: string;
  data: T;
  cachedAt: number;
  expiresAt: number;
}

interface InFlightEntry<T = unknown> {
  token: symbol;
  promise: Promise<T>;
}

const DEFAULT_CACHE_TTL_MS = 60_000;
export const VEHICLES_MODULE_CACHE_TTL_MS = 60 * 24 * 60 * 60 * 1000; // 60 días (5.184.000.000 ms)

// Políticas diferenciadas por recurso para Mercado (Nivel 1 persistente y Nivel 2 memoria)
export const MARKET_STABLE_PERSISTENT_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 días
export const MARKET_SHARED_PERSISTENT_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 días
export const MARKET_ANNOUNCEMENTS_REVALIDATE_AFTER_MS = 5 * 60 * 1000; // 5 minutos (SWR conservador)
export const MARKET_SCREWDRIVER_LISTINGS_REVALIDATE_AFTER_MS = 10 * 60 * 1000; // 10 minutos (SWR conservador)
export const MARKET_COMPANY_PROFILES_REVALIDATE_AFTER_MS = 7 * 24 * 60 * 60 * 1000; // 7 días (o actualización manual/mutación)
export const MARKET_TRADING_PARTNERS_DYNAMIC_TTL_MS = 60 * 1000; // 60 segundos solo en memoria
export const MARKET_MESSAGES_MEMORY_TTL_MS = 15 * 60 * 1000; // 15 minutos solo en memoria
export const MARKET_MESSAGES_REVALIDATE_AFTER_MS = 15 * 1000; // 15 segundos solo en memoria al abrir conversación
export const MARKET_OWN_IBAN_MEMORY_TTL_MS = 60 * 60 * 1000; // 1 hora solo en memoria
export const MARKET_TEACHER_ORDERS_MEMORY_TTL_MS = 60 * 1000; // 60 segundos solo en memoria

export const PERSISTENT_MODULE_CACHE_SCHEMA_VERSION = 1;
export const PERSISTENT_MODULE_CACHE_KEY_PREFIX = 'contalab_module_cache_v1_';
export const MAX_PERSISTENT_MODULE_CACHE_TTL_MS = 60 * 24 * 60 * 60 * 1000; // 60 días máx.

// Lista blanca estricta de recursos autorizados a persistir en Nivel 1 (localStorage).
// Cualquier dato privado (mensajes, IBAN, saldos, facturas, pagarés, pedidos) queda excluido por diseño.
const PERSISTENT_RESOURCE_ALLOWLIST = new Map<string, ReadonlySet<string>>([
  [
    'raw_materials',
    new Set<string>([
      'announcements',
      'company_profiles',
      'screwdriver_listings',
      'trading_partners_stable'
    ])
  ]
]);

const SENSITIVE_KEY_MARKERS = [
  'message',
  'chat',
  'iban',
  'balance',
  'saldo',
  'invoice',
  'factura',
  'promissory',
  'pagare',
  'order',
  'pedido',
  'token',
  'password',
  'secret'
];

const defaultModuleTtls = new Map<string, number>([
  ['bank', 30_000],
  ['company', 45_000],
  ['real_estate', 60_000],
  ['machinery', 60_000],
  ['jobs', 45_000],
  ['electricity', 60_000],
  ['telecom', 60_000],
  ['office_store', 60_000],
  ['vehicles', VEHICLES_MODULE_CACHE_TTL_MS],
  ['raw_materials', MARKET_SHARED_PERSISTENT_TTL_MS],
  ['court', 30_000]
]);

const cacheStore = new Map<string, CacheEntry>();
const inFlightStore = new Map<string, InFlightEntry>();
const moduleInvalidationEpochs = new Map<string, number>();
const keyInvalidationEpochs = new Map<string, number>();

let activeSessionUserId: string | null = null;
let sessionGeneration = 1;

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function normalizePart(value: string, label: string): string {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!clean) {
    throw new Error(`[studentModuleData] "${label}" es obligatorio y no puede estar vacío.`);
  }
  return clean;
}

function normalizeScope(scope?: CacheScopeContext): { userRole?: string; userLevel?: number } {
  if (!scope) return {};
  const role = scope.role ? String(scope.role).trim().toLowerCase() : undefined;
  let userLevel: number | undefined;
  if (role === 'teacher') {
    userLevel = 0;
  } else if (scope.level !== undefined && scope.level !== null && scope.level !== '') {
    const parsed = Number(scope.level);
    if (Number.isFinite(parsed) && parsed > 0) {
      userLevel = parsed;
    }
  }
  return {
    ...(role ? { userRole: role } : {}),
    ...(userLevel !== undefined ? { userLevel } : {})
  };
}

function doesEntryMatchScope(
  entry: { userRole?: string; userLevel?: number },
  scope?: CacheScopeContext
): boolean {
  if (!scope) return true;
  const normalized = normalizeScope(scope);
  if (normalized.userRole !== undefined) {
    if (!entry.userRole || entry.userRole !== normalized.userRole) {
      return false;
    }
  }
  if (normalized.userLevel !== undefined) {
    if (entry.userLevel === undefined || Number(entry.userLevel) !== Number(normalized.userLevel)) {
      return false;
    }
  }
  return true;
}

export function isPersistenceAllowedForResource(module: StudentModuleName, key: string): boolean {
  const cleanModule = typeof module === 'string' ? module.trim() : '';
  const cleanKey = typeof key === 'string' ? key.trim() : '';
  if (!cleanModule || !cleanKey) return false;
  const lowerKey = cleanKey.toLowerCase();
  if (SENSITIVE_KEY_MARKERS.some((marker) => lowerKey.includes(marker))) {
    return false;
  }
  const allowedKeys = PERSISTENT_RESOURCE_ALLOWLIST.get(cleanModule);
  return Boolean(allowedKeys && allowedKeys.has(cleanKey));
}

function makeCompositeKey(userId: string, module: string, key: string): string {
  return `${encodeURIComponent(userId)}::${encodeURIComponent(module)}::${encodeURIComponent(key)}`;
}

function makePersistentStorageKey(userId: string, module: string, key: string): string {
  return `${PERSISTENT_MODULE_CACHE_KEY_PREFIX}${makeCompositeKey(userId, module, key)}`;
}

function makeUserModulePrefix(userId: string, module: string): string {
  return `${encodeURIComponent(userId)}::${encodeURIComponent(module)}::`;
}

function getModuleEpoch(userId: string, module: string): number {
  return moduleInvalidationEpochs.get(makeUserModulePrefix(userId, module)) || 0;
}

function getKeyEpoch(compositeKey: string): number {
  return keyInvalidationEpochs.get(compositeKey) || 0;
}

function resolveTtlMs(module: string, ttlMs?: number): number {
  if (typeof ttlMs === 'number' && Number.isFinite(ttlMs) && ttlMs >= 0) {
    return ttlMs;
  }
  const configured = defaultModuleTtls.get(module);
  return typeof configured === 'number' ? configured : DEFAULT_CACHE_TTL_MS;
}

function ensureUserSessionContext(userId: string): void {
  if (activeSessionUserId === null) {
    activeSessionUserId = userId;
    return;
  }
  if (activeSessionUserId !== userId) {
    // Cambio implícito de usuario: aislar e invalidar la sesión en memoria inmediatamente
    sessionGeneration += 1;
    cacheStore.clear();
    inFlightStore.clear();
    moduleInvalidationEpochs.clear();
    keyInvalidationEpochs.clear();
    activeSessionUserId = userId;
  }
}

function removePersistentKey(
  userId: string,
  module: string,
  key: string,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(makePersistentStorageKey(userId, module, key));
  } catch {
    // Ignorar errores de almacenamiento
  }
}

function readPersistentEntry<T>(
  cleanUserId: string,
  cleanModule: string,
  cleanKey: string,
  options?: {
    ttlMs?: number;
    now?: number;
    scope?: CacheScopeContext;
    storage?: StorageLike | null;
  }
): CacheEntry<T> | undefined {
  if (!isPersistenceAllowedForResource(cleanModule, cleanKey)) {
    return undefined;
  }
  const storage = options?.storage !== undefined ? options.storage : getDefaultStorage();
  if (!storage) return undefined;

  const storageKey = makePersistentStorageKey(cleanUserId, cleanModule, cleanKey);
  let raw: string | null = null;
  try {
    raw = storage.getItem(storageKey);
  } catch {
    return undefined;
  }
  if (!raw) return undefined;

  try {
    const parsed = JSON.parse(raw) as PersistentCachePayload<T> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      removePersistentKey(cleanUserId, cleanModule, cleanKey, storage);
      return undefined;
    }

    if (
      parsed.schemaVersion !== PERSISTENT_MODULE_CACHE_SCHEMA_VERSION ||
      String(parsed.userId || '').trim() !== cleanUserId ||
      String(parsed.module || '').trim() !== cleanModule ||
      String(parsed.key || '').trim() !== cleanKey
    ) {
      removePersistentKey(cleanUserId, cleanModule, cleanKey, storage);
      return undefined;
    }

    if (!doesEntryMatchScope({ userRole: parsed.userRole, userLevel: parsed.userLevel }, options?.scope)) {
      removePersistentKey(cleanUserId, cleanModule, cleanKey, storage);
      return undefined;
    }

    const cachedAt = Number(parsed.cachedAt);
    const storedExpiresAt = Number(parsed.expiresAt);
    const now = typeof options?.now === 'number' ? options.now : Date.now();
    const effectiveExpiresAt =
      typeof options?.ttlMs === 'number' && Number.isFinite(options.ttlMs) && options.ttlMs >= 0
        ? Math.min(storedExpiresAt, cachedAt + options.ttlMs)
        : storedExpiresAt;

    if (
      !Number.isFinite(cachedAt) ||
      !Number.isFinite(storedExpiresAt) ||
      storedExpiresAt <= cachedAt ||
      storedExpiresAt - cachedAt > MAX_PERSISTENT_MODULE_CACHE_TTL_MS ||
      now >= effectiveExpiresAt ||
      now < cachedAt - 60_000 ||
      parsed.data === undefined
    ) {
      removePersistentKey(cleanUserId, cleanModule, cleanKey, storage);
      return undefined;
    }

    return {
      userId: cleanUserId,
      userRole: parsed.userRole,
      userLevel: parsed.userLevel,
      module: cleanModule,
      key: cleanKey,
      data: parsed.data,
      cachedAt,
      expiresAt: effectiveExpiresAt
    };
  } catch {
    removePersistentKey(cleanUserId, cleanModule, cleanKey, storage);
    return undefined;
  }
}

function writePersistentEntry<T>(
  entry: CacheEntry<T>,
  options?: {
    serializeForPersistence?: (data: T) => T;
    maxPersistentTtlMs?: number;
    storage?: StorageLike | null;
  }
): void {
  if (!isPersistenceAllowedForResource(entry.module, entry.key)) {
    return;
  }
  const storage = options?.storage !== undefined ? options.storage : getDefaultStorage();
  if (!storage) return;

  const safeMaxTtl = Math.min(
    MAX_PERSISTENT_MODULE_CACHE_TTL_MS,
    typeof options?.maxPersistentTtlMs === 'number' && Number.isFinite(options.maxPersistentTtlMs) && options.maxPersistentTtlMs > 0
      ? options.maxPersistentTtlMs
      : MAX_PERSISTENT_MODULE_CACHE_TTL_MS
  );
  const clampedExpiresAt = Math.min(entry.expiresAt, entry.cachedAt + safeMaxTtl);
  if (clampedExpiresAt <= entry.cachedAt) return;

  let persistedData = entry.data;
  if (typeof options?.serializeForPersistence === 'function') {
    try {
      persistedData = options.serializeForPersistence(entry.data);
    } catch {
      return;
    }
  }

  const payload: PersistentCachePayload<T> = {
    schemaVersion: PERSISTENT_MODULE_CACHE_SCHEMA_VERSION,
    userId: entry.userId,
    ...(entry.userRole !== undefined ? { userRole: entry.userRole } : {}),
    ...(entry.userLevel !== undefined ? { userLevel: entry.userLevel } : {}),
    module: entry.module,
    key: entry.key,
    data: persistedData,
    cachedAt: entry.cachedAt,
    expiresAt: clampedExpiresAt
  };

  try {
    const serialized = JSON.stringify(payload);
    if (serialized.includes('"sessionToken"') || serialized.includes('"password"')) {
      return;
    }
    storage.setItem(makePersistentStorageKey(entry.userId, entry.module, entry.key), serialized);
  } catch {
    // Ignorar error de cuota o almacenamiento bloqueado sin interrumpir el uso en memoria
  }
}

/**
 * Configura el tiempo de validez predeterminado (ms) para un módulo concreto.
 */
export function setModuleCacheTtl(module: StudentModuleName, ttlMs: number): void {
  const cleanModule = normalizePart(String(module), 'module');
  if (typeof ttlMs !== 'number' || !Number.isFinite(ttlMs) || ttlMs < 0) {
    throw new Error(`[studentModuleData] ttlMs inválido para el módulo "${cleanModule}".`);
  }
  defaultModuleTtls.set(cleanModule, ttlMs);
}

/**
 * Obtiene el tiempo de validez predeterminado (ms) configurado para un módulo.
 */
export function getModuleCacheTtl(module: StudentModuleName): number {
  const cleanModule = normalizePart(String(module), 'module');
  return resolveTtlMs(cleanModule);
}

/**
 * Establece explícitamente el usuario activo de la caché.
 * Si cambia respecto al usuario anterior, limpia la caché en memoria y avanza la generación de sesión.
 */
export function setActiveModuleCacheUser(userId: string | null): void {
  const cleanUserId = userId ? String(userId).trim() : null;
  if (cleanUserId === activeSessionUserId) {
    return;
  }
  sessionGeneration += 1;
  cacheStore.clear();
  inFlightStore.clear();
  moduleInvalidationEpochs.clear();
  keyInvalidationEpochs.clear();
  activeSessionUserId = cleanUserId || null;
}

/**
 * Devuelve la entrada cacheada completa (con metadatos de frescura y origen) si existe,
 * pertenece al usuario y alcance indicados, y no ha caducado.
 */
export function getCachedModuleEntry<T>(
  module: StudentModuleName,
  key: string,
  userId: string,
  options?: GetCachedModuleDataOptions
): CachedModuleEntry<T> | undefined {
  const cleanUserId = normalizePart(userId, 'userId');
  const cleanModule = normalizePart(String(module), 'module');
  const cleanKey = normalizePart(key, 'key');

  if (activeSessionUserId !== null && activeSessionUserId !== cleanUserId) {
    return undefined;
  }

  const now = typeof options?.now === 'number' ? options.now : Date.now();
  const staleAfterMs =
    typeof options?.staleAfterMs === 'number' && Number.isFinite(options.staleAfterMs) && options.staleAfterMs >= 0
      ? options.staleAfterMs
      : undefined;

  const compositeKey = makeCompositeKey(cleanUserId, cleanModule, cleanKey);
  const entry = cacheStore.get(compositeKey);
  if (entry) {
    if (
      entry.userId !== cleanUserId ||
      entry.module !== cleanModule ||
      entry.key !== cleanKey ||
      !doesEntryMatchScope(entry, options?.scope)
    ) {
      cacheStore.delete(compositeKey);
    } else {
      const effectiveExpiresAt =
        typeof options?.ttlMs === 'number' && Number.isFinite(options.ttlMs) && options.ttlMs >= 0
          ? entry.cachedAt + options.ttlMs
          : entry.expiresAt;

      if (now >= effectiveExpiresAt) {
        cacheStore.delete(compositeKey);
        if (options?.persist) {
          removePersistentKey(cleanUserId, cleanModule, cleanKey, options.storage);
        }
      } else {
        return {
          data: entry.data as T,
          cachedAt: entry.cachedAt,
          expiresAt: effectiveExpiresAt,
          isStale: staleAfterMs !== undefined ? now - entry.cachedAt >= staleAfterMs : false,
          source: 'memory'
        };
      }
    }
  }

  if (options?.persist && isPersistenceAllowedForResource(cleanModule, cleanKey)) {
    const persistentEntry = readPersistentEntry<T>(cleanUserId, cleanModule, cleanKey, {
      ttlMs: options.ttlMs,
      now,
      scope: options.scope,
      storage: options.storage
    });
    if (persistentEntry) {
      // Promover a Nivel 2 RAM para accesos inmediatos dentro de la sesión
      cacheStore.set(compositeKey, persistentEntry);
      return {
        data: persistentEntry.data,
        cachedAt: persistentEntry.cachedAt,
        expiresAt: persistentEntry.expiresAt,
        isStale: staleAfterMs !== undefined ? now - persistentEntry.cachedAt >= staleAfterMs : false,
        source: 'persistent'
      };
    }
  }

  return undefined;
}

/**
 * Devuelve el dato cacheado si existe, pertenece al usuario indicado y no ha caducado.
 */
export function getCachedModuleData<T>(
  module: StudentModuleName,
  key: string,
  userId: string,
  options?: GetCachedModuleDataOptions
): T | undefined {
  return getCachedModuleEntry<T>(module, key, userId, options)?.data;
}

/**
 * Escribe directamente un dato en Nivel 2 (memoria) y, si es seguro y se solicita, en Nivel 1 (persistente).
 */
export function setCachedModuleData<T>(
  module: StudentModuleName,
  key: string,
  userId: string,
  data: T,
  options?: SetCachedModuleDataOptions<T>
): CachedModuleEntry<T> {
  const cleanUserId = normalizePart(userId, 'userId');
  const cleanModule = normalizePart(String(module), 'module');
  const cleanKey = normalizePart(key, 'key');

  ensureUserSessionContext(cleanUserId);

  const now = typeof options?.now === 'number' && Number.isFinite(options.now) ? options.now : Date.now();
  const ttlMs = resolveTtlMs(cleanModule, options?.ttlMs);
  const normalizedScope = normalizeScope(options?.scope);
  const compositeKey = makeCompositeKey(cleanUserId, cleanModule, cleanKey);

  const entry: CacheEntry<T> = {
    userId: cleanUserId,
    ...(normalizedScope.userRole !== undefined ? { userRole: normalizedScope.userRole } : {}),
    ...(normalizedScope.userLevel !== undefined ? { userLevel: normalizedScope.userLevel } : {}),
    module: cleanModule,
    key: cleanKey,
    data,
    cachedAt: now,
    expiresAt: now + ttlMs
  };

  if (ttlMs > 0) {
    cacheStore.set(compositeKey, entry);
    if (options?.persist && isPersistenceAllowedForResource(cleanModule, cleanKey)) {
      writePersistentEntry(entry, {
        serializeForPersistence: options.serializeForPersistence,
        maxPersistentTtlMs: options.maxPersistentTtlMs,
        storage: options.storage
      });
    }
  }

  return {
    data,
    cachedAt: entry.cachedAt,
    expiresAt: entry.expiresAt,
    isStale: false,
    source: 'memory'
  };
}

/**
 * Obtiene datos de un módulo reutilizando caché válida (Nivel 2 y opcionalmente Nivel 1)
 * o deduplicando peticiones concurrentes.
 * Propaga cualquier error sin destruir una copia válida previamente almacenada.
 */
export async function fetchModuleData<T>(options: FetchModuleDataOptions<T>): Promise<T> {
  const cleanUserId = normalizePart(options.userId, 'userId');
  const cleanModule = normalizePart(String(options.module), 'module');
  const cleanKey = normalizePart(options.key, 'key');

  ensureUserSessionContext(cleanUserId);

  if (!options.forceRefresh) {
    const cached = getCachedModuleData<T>(cleanModule, cleanKey, cleanUserId, {
      ttlMs: options.ttlMs,
      now: options.now,
      persist: options.persist,
      scope: options.scope,
      storage: options.storage
    });
    if (cached !== undefined) {
      return cached;
    }
  }

  const compositeKey = makeCompositeKey(cleanUserId, cleanModule, cleanKey);

  if (!options.forceRefresh) {
    const existingInFlight = inFlightStore.get(compositeKey);
    if (existingInFlight) {
      return existingInFlight.promise as Promise<T>;
    }
  }

  const requestToken = Symbol('module-fetch');
  const capturedGeneration = sessionGeneration;
  const capturedModuleEpoch = getModuleEpoch(cleanUserId, cleanModule);
  const capturedKeyEpoch = getKeyEpoch(compositeKey);
  const ttlMs = resolveTtlMs(cleanModule, options.ttlMs);
  const normalizedScope = normalizeScope(options.scope);

  const promise = (async (): Promise<T> => {
    try {
      const result = await options.fetcher();

      const isSameSession =
        capturedGeneration === sessionGeneration &&
        activeSessionUserId === cleanUserId;
      const isNotInvalidated =
        capturedModuleEpoch === getModuleEpoch(cleanUserId, cleanModule) &&
        capturedKeyEpoch === getKeyEpoch(compositeKey);

      if (isSameSession && isNotInvalidated && ttlMs > 0) {
        const now = typeof options.now === 'number' && Number.isFinite(options.now) ? options.now : Date.now();
        const entry: CacheEntry<T> = {
          userId: cleanUserId,
          ...(normalizedScope.userRole !== undefined ? { userRole: normalizedScope.userRole } : {}),
          ...(normalizedScope.userLevel !== undefined ? { userLevel: normalizedScope.userLevel } : {}),
          module: cleanModule,
          key: cleanKey,
          data: result,
          cachedAt: now,
          expiresAt: now + ttlMs
        };
        cacheStore.set(compositeKey, entry);

        if (options.persist && isPersistenceAllowedForResource(cleanModule, cleanKey)) {
          writePersistentEntry(entry, {
            serializeForPersistence: options.serializeForPersistence,
            maxPersistentTtlMs: options.maxPersistentTtlMs,
            storage: options.storage
          });
        }
      }

      return result;
    } finally {
      const currentInFlight = inFlightStore.get(compositeKey);
      if (currentInFlight && currentInFlight.token === requestToken) {
        inFlightStore.delete(compositeKey);
      }
    }
  })();

  inFlightStore.set(compositeKey, { token: requestToken, promise });
  return promise;
}

/**
 * Invalida una clave concreta de un módulo (y descarta peticiones previas en curso para esa clave).
 */
export function invalidateModuleData(
  module: StudentModuleName,
  key: string,
  userId?: string,
  options?: InvalidateModuleOptions
): void {
  const cleanModule = normalizePart(String(module), 'module');
  const cleanKey = normalizePart(key, 'key');
  const targetUserId = userId ? userId.trim() : activeSessionUserId;
  const includePersistent = options?.includePersistent !== false;
  const storage = options?.storage !== undefined ? options.storage : getDefaultStorage();

  if (targetUserId) {
    const compositeKey = makeCompositeKey(targetUserId, cleanModule, cleanKey);
    keyInvalidationEpochs.set(compositeKey, getKeyEpoch(compositeKey) + 1);
    cacheStore.delete(compositeKey);
    inFlightStore.delete(compositeKey);
    if (includePersistent) {
      removePersistentKey(targetUserId, cleanModule, cleanKey, storage);
    }
    return;
  }

  for (const [cKey, entry] of Array.from(cacheStore.entries())) {
    if (entry.module === cleanModule && entry.key === cleanKey) {
      keyInvalidationEpochs.set(cKey, getKeyEpoch(cKey) + 1);
      cacheStore.delete(cKey);
      inFlightStore.delete(cKey);
      if (includePersistent) {
        removePersistentKey(entry.userId, cleanModule, cleanKey, storage);
      }
    }
  }
}

/**
 * Invalida todas las claves de un módulo sin afectar al resto de módulos.
 */
export function invalidateModule(
  module: StudentModuleName,
  userId?: string,
  options?: InvalidateModuleOptions
): void {
  const cleanModule = normalizePart(String(module), 'module');
  const targetUserId = userId ? userId.trim() : activeSessionUserId;
  const includePersistent = options?.includePersistent !== false;
  const storage = options?.storage !== undefined ? options.storage : getDefaultStorage();

  if (targetUserId) {
    const prefix = makeUserModulePrefix(targetUserId, cleanModule);
    moduleInvalidationEpochs.set(prefix, getModuleEpoch(targetUserId, cleanModule) + 1);
    for (const cKey of Array.from(cacheStore.keys())) {
      if (cKey.startsWith(prefix)) {
        cacheStore.delete(cKey);
      }
    }
    for (const cKey of Array.from(inFlightStore.keys())) {
      if (cKey.startsWith(prefix)) {
        inFlightStore.delete(cKey);
      }
    }
    if (includePersistent && storage) {
      const allowedKeys = PERSISTENT_RESOURCE_ALLOWLIST.get(cleanModule);
      if (allowedKeys) {
        for (const pKey of allowedKeys) {
          removePersistentKey(targetUserId, cleanModule, pKey, storage);
        }
      }
    }
    return;
  }

  for (const [cKey, entry] of Array.from(cacheStore.entries())) {
    if (entry.module === cleanModule) {
      const prefix = makeUserModulePrefix(entry.userId, cleanModule);
      moduleInvalidationEpochs.set(prefix, getModuleEpoch(entry.userId, cleanModule) + 1);
      cacheStore.delete(cKey);
      inFlightStore.delete(cKey);
      if (includePersistent) {
        removePersistentKey(entry.userId, cleanModule, entry.key, storage);
      }
    }
  }
}

/**
 * Limpia explícitamente las entradas persistentes de Nivel 1 en el navegador
 * (por ejemplo, limpieza manual o purga total para un usuario concreto).
 */
export function clearPersistentModuleCache(
  userId?: string | null,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  const cleanUserId = userId ? String(userId).trim() : null;
  const userPrefix = cleanUserId
    ? `${PERSISTENT_MODULE_CACHE_KEY_PREFIX}${encodeURIComponent(cleanUserId)}::`
    : PERSISTENT_MODULE_CACHE_KEY_PREFIX;

  try {
    if (typeof storage.length === 'number' && typeof storage.key === 'function') {
      const keysToDelete: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k && k.startsWith(userPrefix)) {
          keysToDelete.push(k);
        }
      }
      for (const k of keysToDelete) {
        storage.removeItem(k);
      }
      return;
    }

    if (cleanUserId) {
      for (const [mod, allowedKeys] of PERSISTENT_RESOURCE_ALLOWLIST.entries()) {
        for (const key of allowedKeys) {
          removePersistentKey(cleanUserId, mod, key, storage);
        }
      }
    }
  } catch {
    // Ignorar errores de almacenamiento
  }
}

/**
 * Limpia completamente toda la caché en memoria (Nivel 2) y avanza la generación de sesión
 * (logout, cambio de cuenta o HTTP 401), preservando las entradas persistentes seguras de Nivel 1
 * particionadas por usuario/rol/nivel.
 */
export function clearStudentModuleCache(): void {
  sessionGeneration += 1;
  activeSessionUserId = null;
  cacheStore.clear();
  inFlightStore.clear();
  moduleInvalidationEpochs.clear();
  keyInvalidationEpochs.clear();
}

/**
 * Diagnóstico de solo lectura para pruebas y depuración interna.
 */
export function getModuleCacheStats(): {
  entries: number;
  inFlight: number;
  sessionGeneration: number;
  activeUserId: string | null;
} {
  return {
    entries: cacheStore.size,
    inFlight: inFlightStore.size,
    sessionGeneration,
    activeUserId: activeSessionUserId
  };
}

/**
 * Helpers puros de actualización dirigida (Fase M2) para evitar llamadas
 * innecesarias a refreshSession() tras mutaciones locales o del Mercado.
 */
export function upsertRawMaterialOrderInList(
  orders: ReadonlyArray<RawMaterialOrder> | null | undefined,
  nextOrder: RawMaterialOrder | null | undefined
): RawMaterialOrder[] {
  const baseList = Array.isArray(orders) ? [...orders] : [];
  if (!nextOrder || !nextOrder.id) {
    return baseList;
  }

  const existingIndex = baseList.findIndex((item) => item.id === nextOrder.id);
  if (existingIndex >= 0) {
    baseList[existingIndex] = {
      ...baseList[existingIndex],
      ...nextOrder
    };
    return baseList;
  }

  return [nextOrder, ...baseList];
}

export function prependTransferInList(
  transfers: ReadonlyArray<Transfer> | null | undefined,
  nextTransfer: Transfer | null | undefined
): Transfer[] {
  const baseList = Array.isArray(transfers) ? [...transfers] : [];
  if (!nextTransfer || !nextTransfer.id) {
    return baseList;
  }

  const existingIndex = baseList.findIndex((item) => item.id === nextTransfer.id);
  if (existingIndex >= 0) {
    baseList[existingIndex] = {
      ...baseList[existingIndex],
      ...nextTransfer
    };
    return baseList;
  }

  return [nextTransfer, ...baseList];
}

export interface TargetedMarketSessionPatch {
  order?: RawMaterialOrder | null;
  orders?: ReadonlyArray<RawMaterialOrder> | null;
  inventory?: RawMaterialInventory | null;
  newBalance?: number;
  transfer?: Transfer | null;
  transfers?: ReadonlyArray<Transfer> | null;
}

export function applyTargetedMarketSessionUpdate(
  session: StudentSessionData,
  patch: TargetedMarketSessionPatch
): StudentSessionData {
  if (!patch || typeof patch !== 'object') {
    return session;
  }

  let nextSession: StudentSessionData = session;

  const orderItems: RawMaterialOrder[] = [];
  if (patch.order && patch.order.id) {
    orderItems.push(patch.order);
  }
  if (Array.isArray(patch.orders)) {
    for (const item of patch.orders) {
      if (item && item.id) {
        orderItems.push(item);
      }
    }
  }
  if (orderItems.length > 0) {
    let nextOrders = nextSession.rawMaterialOrders;
    for (let i = orderItems.length - 1; i >= 0; i--) {
      nextOrders = upsertRawMaterialOrderInList(nextOrders, orderItems[i]);
    }
    nextSession = {
      ...nextSession,
      rawMaterialOrders: nextOrders
    };
  }

  if (patch.inventory !== undefined) {
    nextSession = {
      ...nextSession,
      inventory: patch.inventory
    };
  }

  if (typeof patch.newBalance === 'number' && Number.isFinite(patch.newBalance)) {
    nextSession = {
      ...nextSession,
      user: {
        ...nextSession.user,
        balance: patch.newBalance
      }
    };
  }

  const transferItems: Transfer[] = [];
  if (patch.transfer && patch.transfer.id) {
    transferItems.push(patch.transfer);
  }
  if (Array.isArray(patch.transfers)) {
    for (const item of patch.transfers) {
      if (item && item.id) {
        transferItems.push(item);
      }
    }
  }
  if (transferItems.length > 0) {
    let nextTransfers = nextSession.transfers;
    for (let i = transferItems.length - 1; i >= 0; i--) {
      nextTransfers = prependTransferInList(nextTransfers, transferItems[i]);
    }
    nextSession = {
      ...nextSession,
      transfers: nextTransfers
    };
  }

  return nextSession;
}

export function updateScrewdriverListingStockInList(
  listings: ReadonlyArray<TeacherScrewdriverListing> | null | undefined,
  listingId: string,
  remainingStock: number
): TeacherScrewdriverListing[] {
  const baseList = Array.isArray(listings) ? [...listings] : [];
  if (!listingId || typeof remainingStock !== 'number' || !Number.isFinite(remainingStock)) {
    return baseList;
  }
  const safeRemaining = Math.max(0, remainingStock);
  return baseList.map((item) =>
    item.id === listingId
      ? {
          ...item,
          remainingQuantity: safeRemaining
        }
      : item
  );
}
