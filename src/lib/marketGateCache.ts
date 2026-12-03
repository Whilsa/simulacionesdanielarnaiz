/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { HubMarketGate } from '../components/MainHub.js';

export const MARKET_GATE_CACHE_TTL_MS = 60 * 24 * 60 * 60 * 1000; // 60 days
export const MARKET_GATE_CACHE_KEY_PREFIX = 'contalab_market_gate_cache_v1_';

export interface MarketGateCacheMeta {
  serverInstanceId?: string;
  revision: number;
  level: number;
  computedAt?: number;
  expiresAt?: number;
}

export interface MarketGateCacheEntry {
  userId: string;
  level: number;
  canAccessMarket: true;
  marketGate: HubMarketGate;
  createdAt: number;
  expiresAt: number;
  serverInstanceId?: string;
  revision: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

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

export function getMarketGateCacheKey(userId: string): string {
  return `${MARKET_GATE_CACHE_KEY_PREFIX}${encodeURIComponent(String(userId).trim())}`;
}

function isValidPositiveMarketGate(gate: any): gate is HubMarketGate {
  if (!gate || typeof gate !== 'object' || Array.isArray(gate)) return false;
  return (
    gate.canAccessMarket === true &&
    typeof gate.hasTelecomContract === 'boolean' &&
    typeof gate.hasOfficeDevice === 'boolean' &&
    typeof gate.hasWarehouse === 'boolean' &&
    typeof gate.hasElectricityInWarehouse === 'boolean' &&
    typeof gate.hasForklift === 'boolean' &&
    typeof gate.hasWarehouseWorker === 'boolean'
  );
}

export function clearMarketGateCacheForUser(
  userId: string | null | undefined,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!userId || !storage) return;
  const cleanId = String(userId).trim();
  if (!cleanId) return;
  try {
    storage.removeItem(getMarketGateCacheKey(cleanId));
  } catch {
    // Ignore storage unavailability
  }
}

export function readValidMarketGateCache(
  userId: string | null | undefined,
  expectedLevel: number,
  now: number = Date.now(),
  storage: StorageLike | null = getDefaultStorage()
): MarketGateCacheEntry | null {
  if (!userId || !storage) return null;
  const cleanId = String(userId).trim();
  if (!cleanId) return null;

  const normalizedLevel = Number(expectedLevel || 1);
  if (!Number.isFinite(normalizedLevel) || normalizedLevel < 1) return null;

  const key = getMarketGateCacheKey(cleanId);
  let raw: string | null = null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }

  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      clearMarketGateCacheForUser(cleanId, storage);
      return null;
    }

    if (String(parsed.userId || '').trim() !== cleanId) {
      clearMarketGateCacheForUser(cleanId, storage);
      return null;
    }

    if (Number(parsed.level) !== normalizedLevel) {
      clearMarketGateCacheForUser(cleanId, storage);
      return null;
    }

    if (parsed.canAccessMarket !== true || !isValidPositiveMarketGate(parsed.marketGate)) {
      clearMarketGateCacheForUser(cleanId, storage);
      return null;
    }

    const serverInstanceId = typeof parsed.serverInstanceId === 'string' && parsed.serverInstanceId.trim()
      ? parsed.serverInstanceId.trim()
      : undefined;
    const revision = Number(parsed.revision);
    const createdAt = Number(parsed.createdAt);
    const expiresAt = Number(parsed.expiresAt);

    if (
      !Number.isInteger(revision) ||
      revision <= 0 ||
      !Number.isFinite(createdAt) ||
      !Number.isFinite(expiresAt) ||
      expiresAt <= createdAt ||
      expiresAt - createdAt > MARKET_GATE_CACHE_TTL_MS ||
      now >= expiresAt ||
      now < createdAt - 60_000
    ) {
      clearMarketGateCacheForUser(cleanId, storage);
      return null;
    }

    return {
      userId: cleanId,
      level: normalizedLevel,
      canAccessMarket: true,
      marketGate: {
        canAccessMarket: true,
        hasTelecomContract: parsed.marketGate.hasTelecomContract,
        hasOfficeDevice: parsed.marketGate.hasOfficeDevice,
        hasWarehouse: parsed.marketGate.hasWarehouse,
        hasElectricityInWarehouse: parsed.marketGate.hasElectricityInWarehouse,
        hasForklift: parsed.marketGate.hasForklift,
        hasWarehouseWorker: parsed.marketGate.hasWarehouseWorker
      },
      createdAt,
      expiresAt,
      ...(serverInstanceId ? { serverInstanceId } : {}),
      revision
    };
  } catch {
    clearMarketGateCacheForUser(cleanId, storage);
    return null;
  }
}

export function writePositiveMarketGateCache(
  params: {
    userId: string;
    level: number;
    marketGate: HubMarketGate | null | undefined;
    serverInstanceId?: string | null;
    revision?: number | null;
    now?: number;
  },
  storage: StorageLike | null = getDefaultStorage()
): MarketGateCacheEntry | null {
  const cleanId = String(params.userId || '').trim();
  if (!cleanId) return null;

  if (!isValidPositiveMarketGate(params.marketGate)) {
    clearMarketGateCacheForUser(cleanId, storage);
    return null;
  }

  const normalizedLevel = Number(params.level || 1);
  const serverInstanceId = typeof params.serverInstanceId === 'string' && params.serverInstanceId.trim()
    ? params.serverInstanceId.trim()
    : undefined;
  const revision = Number(params.revision);
  const now = typeof params.now === 'number' && Number.isFinite(params.now) ? params.now : Date.now();

  if (
    !Number.isFinite(normalizedLevel) ||
    normalizedLevel < 1 ||
    !Number.isInteger(revision) ||
    revision <= 0
  ) {
    return null;
  }

  const entry: MarketGateCacheEntry = {
    userId: cleanId,
    level: normalizedLevel,
    canAccessMarket: true,
    marketGate: {
      canAccessMarket: true,
      hasTelecomContract: params.marketGate.hasTelecomContract,
      hasOfficeDevice: params.marketGate.hasOfficeDevice,
      hasWarehouse: params.marketGate.hasWarehouse,
      hasElectricityInWarehouse: params.marketGate.hasElectricityInWarehouse,
      hasForklift: params.marketGate.hasForklift,
      hasWarehouseWorker: params.marketGate.hasWarehouseWorker
    },
    createdAt: now,
    expiresAt: now + MARKET_GATE_CACHE_TTL_MS,
    ...(serverInstanceId ? { serverInstanceId } : {}),
    revision
  };

  if (storage) {
    try {
      storage.setItem(getMarketGateCacheKey(cleanId), JSON.stringify(entry));
    } catch {
      // Ignore storage quota / unavailability errors gracefully
    }
  }

  return entry;
}

export function buildMarketGateCacheHeaders(
  cached: MarketGateCacheEntry | null
): Record<string, string> {
  if (!cached) return {};
  const headers: Record<string, string> = {
    'x-market-gate-revision': String(cached.revision),
    'x-market-gate-level': String(cached.level)
  };
  if (cached.serverInstanceId) {
    headers['x-market-gate-instance'] = cached.serverInstanceId;
  }
  return headers;
}

export const HUB_SESSION_REUSE_TTL_MS = 5 * 60 * 1000;

export const MARKET_PREREQ_MUTATING_MODULES = new Set<string>([
  'real_estate',
  'jobs',
  'company',
  'electricity',
  'telecom',
  'office_store',
  'vehicles'
]);

export interface HubBootstrapSessionSnapshot {
  userId: string;
  level: number;
  fetchedAt: number;
  hasValidGate: boolean;
}

export function shouldReuseHubBootstrapOnReturn(params: {
  prevModule: string;
  userId: string;
  userLevel: number;
  sessionSnapshot: HubBootstrapSessionSnapshot | null;
  currentBootstrap: { userId: string; marketGate: HubMarketGate | null } | null;
  now?: number;
  ttlMs?: number;
}): boolean {
  const {
    prevModule,
    userId,
    userLevel,
    sessionSnapshot,
    currentBootstrap,
    now = Date.now(),
    ttlMs = HUB_SESSION_REUSE_TTL_MS
  } = params;

  if (!prevModule || prevModule === 'hub') return false;
  if (MARKET_PREREQ_MUTATING_MODULES.has(prevModule)) return false;
  if (!sessionSnapshot || !currentBootstrap) return false;
  if (sessionSnapshot.userId !== userId || currentBootstrap.userId !== userId) return false;
  if (Number(sessionSnapshot.level) !== Number(userLevel)) return false;
  if (!sessionSnapshot.hasValidGate || !currentBootstrap.marketGate) return false;
  if (!Number.isFinite(sessionSnapshot.fetchedAt) || now - sessionSnapshot.fetchedAt >= ttlMs || now < sessionSnapshot.fetchedAt - 5000) {
    return false;
  }
  return true;
}
