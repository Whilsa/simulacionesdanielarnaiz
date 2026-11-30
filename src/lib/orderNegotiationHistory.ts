/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { NegotiationHistoryEntry, RawMaterialOrder } from '../types.js';
import { authFetch, getStoredSessionToken } from './authHeaders.js';

let activeAuthScope = '';
const historyCache = new Map<string, NegotiationHistoryEntry[]>();
const inflightRequests = new Map<string, Promise<NegotiationHistoryEntry[]>>();

function resolveAuthScope(sessionToken?: string | null): string {
  const token = (sessionToken && String(sessionToken).trim()) || getStoredSessionToken() || '';
  return token;
}

function ensureScopeMatches(sessionToken?: string | null): string {
  const scope = resolveAuthScope(sessionToken);
  if (activeAuthScope !== scope) {
    historyCache.clear();
    inflightRequests.clear();
    activeAuthScope = scope;
  }
  return scope;
}

export function clearOrderNegotiationHistoryCache(): void {
  historyCache.clear();
  inflightRequests.clear();
  activeAuthScope = '';
}

export function buildOrderNegotiationCacheKey(order: RawMaterialOrder): string {
  const version = [
    order.studentId || '',
    order.sellerId || '',
    order.status || '',
    order.lastTurnUserId || '',
    order.quantity ?? '',
    order.basePrice ?? '',
    order.discountPercentage ?? '',
    order.insuranceFee ?? '',
    order.transportCost ?? '',
    order.transportMethod || '',
    order.totalAmount ?? '',
  ].join('|');
  return `${order.id}::${version}`;
}

export function getCachedOrderNegotiationHistory(
  order?: RawMaterialOrder | null,
  sessionToken?: string | null
): NegotiationHistoryEntry[] | null {
  if (!order) return null;
  if (Array.isArray(order.negotiationHistory)) {
    return order.negotiationHistory;
  }
  ensureScopeMatches(sessionToken);
  const key = buildOrderNegotiationCacheKey(order);
  return historyCache.get(key) ?? null;
}

export function setCachedOrderNegotiationHistory(
  order?: RawMaterialOrder | null,
  history?: NegotiationHistoryEntry[] | null,
  sessionToken?: string | null
): void {
  if (!order || !Array.isArray(history)) return;
  const scope = ensureScopeMatches(sessionToken);
  if (resolveAuthScope(sessionToken) !== scope) return;
  const key = buildOrderNegotiationCacheKey(order);
  historyCache.set(key, history);
}

export async function fetchOrderNegotiationHistoryOnDemand(
  order: RawMaterialOrder,
  sessionToken?: string | null
): Promise<NegotiationHistoryEntry[]> {
  if (Array.isArray(order.negotiationHistory)) {
    return order.negotiationHistory;
  }

  const scope = ensureScopeMatches(sessionToken);
  const key = buildOrderNegotiationCacheKey(order);

  const cached = historyCache.get(key);
  if (cached !== undefined) {
    return cached;
  }

  const inflight = inflightRequests.get(key);
  if (inflight) {
    return inflight;
  }

  const requestPromise = (async () => {
    const res = await authFetch(
      `/api/raw-materials/orders/${encodeURIComponent(order.id)}/negotiation-history`,
      {},
      sessionToken
    );

    const contentType = res.headers.get('content-type') || '';
    const payload = contentType.includes('application/json')
      ? await res.json().catch(() => ({}))
      : {};

    if (!res.ok || !payload?.success || !Array.isArray(payload.negotiationHistory)) {
      throw new Error(
        payload?.error || 'No se pudo cargar el historial completo de negociación.'
      );
    }

    const history: NegotiationHistoryEntry[] = payload.negotiationHistory;

    if (resolveAuthScope(sessionToken) === scope) {
      historyCache.set(key, history);
    }

    return history;
  })().finally(() => {
    inflightRequests.delete(key);
  });

  inflightRequests.set(key, requestPromise);
  return requestPromise;
}
