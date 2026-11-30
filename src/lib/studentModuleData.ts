/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Infraestructura en memoria de caché modular para los módulos del alumnado.
 *
 * Características:
 * - Aislamiento estricto por usuario, módulo y clave de recurso.
 * - TTL configurable por módulo y por petición.
 * - Deduplicación de peticiones concurrentes para la misma clave.
 * - Control de generación de sesión y épocas de invalidación para evitar que
 *   respuestas tardías de sesiones anteriores o previas a una mutación sobrescriban la caché.
 * - Sin almacenamiento persistente (no usa localStorage, sessionStorage ni IndexedDB)
 *   y sin almacenamiento de tokens ni credenciales.
 */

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

export interface FetchModuleDataOptions<T> {
  userId: string;
  module: StudentModuleName;
  key: string;
  fetcher: () => Promise<T>;
  ttlMs?: number;
  forceRefresh?: boolean;
}

export interface GetCachedModuleDataOptions {
  ttlMs?: number;
  now?: number;
}

interface CacheEntry<T = unknown> {
  userId: string;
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
  ['raw_materials', 30_000],
  ['court', 30_000]
]);

const cacheStore = new Map<string, CacheEntry>();
const inFlightStore = new Map<string, InFlightEntry>();
const moduleInvalidationEpochs = new Map<string, number>();
const keyInvalidationEpochs = new Map<string, number>();

let activeSessionUserId: string | null = null;
let sessionGeneration = 1;

function normalizePart(value: string, label: string): string {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!clean) {
    throw new Error(`[studentModuleData] "${label}" es obligatorio y no puede estar vacío.`);
  }
  return clean;
}

function makeCompositeKey(userId: string, module: string, key: string): string {
  return `${encodeURIComponent(userId)}::${encodeURIComponent(module)}::${encodeURIComponent(key)}`;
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
    // Cambio implícito de usuario: aislar e invalidar la sesión previa inmediatamente
    sessionGeneration += 1;
    cacheStore.clear();
    inFlightStore.clear();
    moduleInvalidationEpochs.clear();
    keyInvalidationEpochs.clear();
    activeSessionUserId = userId;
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
 * Si cambia respecto al usuario anterior, limpia toda la caché y avanza la generación de sesión.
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
 * Devuelve el dato cacheado si existe, pertenece al usuario indicado y no ha caducado.
 */
export function getCachedModuleData<T>(
  module: StudentModuleName,
  key: string,
  userId: string,
  options?: GetCachedModuleDataOptions
): T | undefined {
  const cleanUserId = normalizePart(userId, 'userId');
  const cleanModule = normalizePart(String(module), 'module');
  const cleanKey = normalizePart(key, 'key');

  if (activeSessionUserId !== null && activeSessionUserId !== cleanUserId) {
    return undefined;
  }

  const compositeKey = makeCompositeKey(cleanUserId, cleanModule, cleanKey);
  const entry = cacheStore.get(compositeKey);
  if (!entry) return undefined;

  if (entry.userId !== cleanUserId || entry.module !== cleanModule || entry.key !== cleanKey) {
    return undefined;
  }

  const now = typeof options?.now === 'number' ? options.now : Date.now();
  const effectiveExpiresAt =
    typeof options?.ttlMs === 'number' && Number.isFinite(options.ttlMs) && options.ttlMs >= 0
      ? entry.cachedAt + options.ttlMs
      : entry.expiresAt;

  if (now >= effectiveExpiresAt) {
    cacheStore.delete(compositeKey);
    return undefined;
  }

  return entry.data as T;
}

/**
 * Obtiene datos de un módulo reutilizando caché válida o deduplicando peticiones concurrentes.
 * Propaga cualquier error sin almacenarlo ni ocultarlo tras colecciones vacías.
 */
export async function fetchModuleData<T>(options: FetchModuleDataOptions<T>): Promise<T> {
  const cleanUserId = normalizePart(options.userId, 'userId');
  const cleanModule = normalizePart(String(options.module), 'module');
  const cleanKey = normalizePart(options.key, 'key');

  ensureUserSessionContext(cleanUserId);

  if (!options.forceRefresh) {
    const cached = getCachedModuleData<T>(cleanModule, cleanKey, cleanUserId, {
      ttlMs: options.ttlMs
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
        const now = Date.now();
        cacheStore.set(compositeKey, {
          userId: cleanUserId,
          module: cleanModule,
          key: cleanKey,
          data: result,
          cachedAt: now,
          expiresAt: now + ttlMs
        });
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
  userId?: string
): void {
  const cleanModule = normalizePart(String(module), 'module');
  const cleanKey = normalizePart(key, 'key');
  const targetUserId = userId ? userId.trim() : activeSessionUserId;

  if (targetUserId) {
    const compositeKey = makeCompositeKey(targetUserId, cleanModule, cleanKey);
    keyInvalidationEpochs.set(compositeKey, getKeyEpoch(compositeKey) + 1);
    cacheStore.delete(compositeKey);
    inFlightStore.delete(compositeKey);
    return;
  }

  for (const [cKey, entry] of Array.from(cacheStore.entries())) {
    if (entry.module === cleanModule && entry.key === cleanKey) {
      keyInvalidationEpochs.set(cKey, getKeyEpoch(cKey) + 1);
      cacheStore.delete(cKey);
      inFlightStore.delete(cKey);
    }
  }
}

/**
 * Invalida todas las claves de un módulo sin afectar al resto de módulos.
 */
export function invalidateModule(module: StudentModuleName, userId?: string): void {
  const cleanModule = normalizePart(String(module), 'module');
  const targetUserId = userId ? userId.trim() : activeSessionUserId;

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
    return;
  }

  for (const [cKey, entry] of Array.from(cacheStore.entries())) {
    if (entry.module === cleanModule) {
      const prefix = makeUserModulePrefix(entry.userId, cleanModule);
      moduleInvalidationEpochs.set(prefix, getModuleEpoch(entry.userId, cleanModule) + 1);
      cacheStore.delete(cKey);
      inFlightStore.delete(cKey);
    }
  }
}

/**
 * Limpia completamente toda la caché modular y avanza la generación de sesión (logout / cambio de cuenta).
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
