/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CourtAttachment, CourtLawsuit } from '../types.js';
import { authFetch, getStoredSessionToken } from './authHeaders.js';

/**
 * Límites de memoria en RAM para la caché LRU de documentos PDF judiciales.
 *
 * Nota sobre el cálculo de memoria:
 * Las cadenas Base64 en motores JavaScript se representan internamente en UTF-16,
 * consumiendo aproximadamente 2 bytes por carácter en el heap (el doble que su
 * tamaño de texto UTF-8/Base64 transmitido por red).
 * Por ello, la contabilidad es conservadora: `estimatedBytes = dataUrl.length * 2`.
 * `MAX_COURT_ATTACHMENTS_CACHE_BYTES` representa 30 MiB de memoria JS estimada.
 */
export const MAX_COURT_ATTACHMENTS_CACHE_ENTRIES = 10;
export const MAX_COURT_ATTACHMENTS_CACHE_BYTES = 30 * 1024 * 1024;

export interface CourtAttachmentsBundle {
  attachments: CourtAttachment[];
  defendantAnswerAttachments?: CourtAttachment[];
}

interface CacheRecord {
  lawsuitId: string;
  bundle: CourtAttachmentsBundle;
  bytes: number;
}

interface InFlightRecord {
  lawsuitId: string;
  promise: Promise<CourtAttachmentsBundle>;
}

let activeAuthScope = '';
let cacheGeneration = 0;
let currentTotalBytes = 0;

// Map en JavaScript conserva el orden de inserción: delete + set implementa LRU O(1)
const attachmentsCache = new Map<string, CacheRecord>();
const inflightRequests = new Map<string, InFlightRecord>();
const lawsuitInvalidationEpochs = new Map<string, number>();

function resolveToken(sessionToken?: string | null): string {
  return (sessionToken && String(sessionToken).trim()) || getStoredSessionToken() || '';
}

function resolveUserId(userId?: string | null): string {
  return userId ? String(userId).trim() : '';
}

function buildAuthScope(sessionToken?: string | null, userId?: string | null): string {
  const token = resolveToken(sessionToken);
  const uid = resolveUserId(userId);
  return `${uid}::${token}`;
}

function isUsableAuthScope(sessionToken?: string | null, userId?: string | null): boolean {
  return Boolean(resolveToken(sessionToken) && resolveUserId(userId));
}

function resetInternalState(): void {
  attachmentsCache.clear();
  inflightRequests.clear();
  lawsuitInvalidationEpochs.clear();
  currentTotalBytes = 0;
  cacheGeneration += 1;
}

/**
 * Comprueba que el ámbito activo (userId + sessionToken) coincide con el solicitado.
 * Si cambia el usuario o el token, vacía la caché y las peticiones en vuelo e
 * incrementa `cacheGeneration` para descartar cualquier respuesta tardía.
 */
export function ensureScopeMatches(
  sessionToken?: string | null,
  userId?: string | null
): { scope: string; generation: number; usable: boolean } {
  const scope = buildAuthScope(sessionToken, userId);
  if (activeAuthScope !== scope) {
    resetInternalState();
    activeAuthScope = scope;
  }
  return {
    scope,
    generation: cacheGeneration,
    usable: isUsableAuthScope(sessionToken, userId),
  };
}

/**
 * Vacía por completo la caché en memoria y las peticiones en curso,
 * incrementando `cacheGeneration` para invalidar respuestas en vuelo previas.
 */
export function clearCourtAttachmentsCache(): void {
  resetInternalState();
  activeAuthScope = '';
}

function buildAttachmentListSignature(list?: CourtAttachment[] | null): string {
  if (!Array.isArray(list)) return 'missing';
  if (list.length === 0) return 'empty';
  return list
    .map((att) => {
      if (!att || typeof att !== 'object') return 'invalid';
      return [
        att.id || '',
        att.size ?? '',
        att.uploadedAt || '',
        att.docType || '',
      ].join(':');
    })
    .join(',');
}

/**
 * Clave compuesta que identifica de forma inequívoca:
 * - Usuario (`userId`)
 * - Procedimiento (`lawsuit.id`)
 * - Versión: `updatedAt`, `defendantAnswered` y metadatos separados de
 *   adjuntos de demanda (`claim=`) y de contestación (`ans=`).
 */
export function buildCourtAttachmentsCacheKey(
  lawsuit: CourtLawsuit,
  userId: string
): string {
  const uid = resolveUserId(userId);
  const claimSig = buildAttachmentListSignature(lawsuit.attachments);
  const answerSig = buildAttachmentListSignature(lawsuit.defendantAnswerAttachments);
  const version = [
    `u=${lawsuit.updatedAt || ''}`,
    `da=${lawsuit.defendantAnswered ? '1' : '0'}`,
    `claim=${claimSig}`,
    `ans=${answerSig}`,
  ].join('|');
  return `${uid}::${lawsuit.id}::${version}`;
}

function estimateAttachmentsBytes(bundle: CourtAttachmentsBundle): number {
  const seen = new Set<CourtAttachment>();
  let totalChars = 0;

  const accumulate = (list?: CourtAttachment[]) => {
    if (!Array.isArray(list)) return;
    for (const att of list) {
      if (!att || typeof att !== 'object' || seen.has(att)) continue;
      seen.add(att);
      if (typeof att.dataUrl === 'string') {
        totalChars += att.dataUrl.length;
      }
    }
  };

  accumulate(bundle.attachments);
  accumulate(bundle.defendantAnswerAttachments);

  // Estimación conservadora de memoria JavaScript (UTF-16: 2 bytes por carácter)
  return totalChars * 2;
}

function isValidAttachmentItem(att: unknown): att is CourtAttachment {
  if (!att || typeof att !== 'object') return false;
  const candidate = att as Record<string, unknown>;
  if (typeof candidate.name !== 'string') return false;
  if (candidate.id !== undefined && typeof candidate.id !== 'string') return false;
  if (candidate.size !== undefined && (typeof candidate.size !== 'number' || !Number.isFinite(candidate.size))) {
    return false;
  }
  if (typeof candidate.dataUrl !== 'string') return false;
  if (
    candidate.dataUrl !== '' &&
    !candidate.dataUrl.startsWith('data:') &&
    !candidate.dataUrl.startsWith('blob:')
  ) {
    return false;
  }
  return true;
}

function isValidAttachmentsPayload(payload: unknown, expectedLawsuitId: string): payload is {
  success: true;
  lawsuitId?: string;
  attachments: CourtAttachment[];
  defendantAnswerAttachments?: CourtAttachment[];
} {
  if (!payload || typeof payload !== 'object') return false;
  const p = payload as Record<string, unknown>;
  if (p.success !== true) return false;
  if (p.lawsuitId !== undefined && String(p.lawsuitId) !== String(expectedLawsuitId)) {
    return false;
  }
  if (!Array.isArray(p.attachments) || !p.attachments.every(isValidAttachmentItem)) {
    return false;
  }
  if (p.defendantAnswerAttachments !== undefined) {
    if (
      !Array.isArray(p.defendantAnswerAttachments) ||
      !p.defendantAnswerAttachments.every(isValidAttachmentItem)
    ) {
      return false;
    }
  }
  return true;
}

function cloneBundle(bundle: CourtAttachmentsBundle): CourtAttachmentsBundle {
  return {
    attachments: bundle.attachments.map((att) => ({ ...att })),
    ...(bundle.defendantAnswerAttachments !== undefined
      ? {
          defendantAnswerAttachments: bundle.defendantAnswerAttachments.map((att) => ({
            ...att,
          })),
        }
      : {}),
  };
}

function touchLru(key: string, record: CacheRecord): void {
  attachmentsCache.delete(key);
  attachmentsCache.set(key, record);
}

function writeCacheEntry(key: string, lawsuitId: string, bundle: CourtAttachmentsBundle): void {
  const bytes = estimateAttachmentsBytes(bundle);

  // Si una única entrada supera por sí sola los 30 MiB de memoria JS estimada,
  // se entrega al consumidor pero NO se almacena ni expulsa entradas válidas existentes.
  if (bytes > MAX_COURT_ATTACHMENTS_CACHE_BYTES) {
    return;
  }

  const existing = attachmentsCache.get(key);
  if (existing) {
    attachmentsCache.delete(key);
    currentTotalBytes -= existing.bytes;
  }

  while (
    attachmentsCache.size > 0 &&
    (attachmentsCache.size >= MAX_COURT_ATTACHMENTS_CACHE_ENTRIES ||
      currentTotalBytes + bytes > MAX_COURT_ATTACHMENTS_CACHE_BYTES)
  ) {
    const oldestKey = attachmentsCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = attachmentsCache.get(oldestKey);
    attachmentsCache.delete(oldestKey);
    if (oldest) {
      currentTotalBytes -= oldest.bytes;
    }
  }

  attachmentsCache.set(key, {
    lawsuitId,
    bundle,
    bytes,
  });
  currentTotalBytes += bytes;
}

/**
 * Invalida las entradas y peticiones en vuelo de un expediente concreto,
 * o de toda la caché si no se indica `lawsuitId`.
 */
export function invalidateCourtAttachments(lawsuitId?: string): void {
  if (!lawsuitId) {
    clearCourtAttachmentsCache();
    return;
  }
  const targetId = String(lawsuitId).trim();
  if (!targetId) return;

  lawsuitInvalidationEpochs.set(
    targetId,
    (lawsuitInvalidationEpochs.get(targetId) || 0) + 1
  );

  for (const [key, record] of attachmentsCache.entries()) {
    if (record.lawsuitId === targetId) {
      attachmentsCache.delete(key);
      currentTotalBytes -= record.bytes;
    }
  }

  for (const [key, record] of inflightRequests.entries()) {
    if (record.lawsuitId === targetId) {
      inflightRequests.delete(key);
    }
  }
}

/**
 * Consulta una entrada válida en la caché en memoria para el usuario y versión
 * actual del expediente. Si hay acierto, actualiza su posición LRU y devuelve
 * una copia superficial para proteger las estructuras internas.
 */
export function getCachedCourtAttachments(
  lawsuit?: CourtLawsuit | null,
  sessionToken?: string | null,
  userId?: string | null
): CourtAttachmentsBundle | null {
  if (!lawsuit || !lawsuit.id) return null;
  const { usable } = ensureScopeMatches(sessionToken, userId);
  if (!usable) return null;

  const key = buildCourtAttachmentsCacheKey(lawsuit, resolveUserId(userId));
  const record = attachmentsCache.get(key);
  if (!record) return null;

  touchLru(key, record);
  return cloneBundle(record.bundle);
}

/**
 * Obtiene los documentos PDF adjuntos de un procedimiento judicial bajo demanda,
 * reutilizando la caché LRU en memoria o deduplicando peticiones simultáneas.
 *
 * Nunca almacena errores ni respuestas parciales/inválidas, y protege frente a
 * respuestas tardías mediante `cacheGeneration`, ámbito de sesión y época por
 * expediente.
 */
export async function fetchCourtAttachmentsOnDemand(
  lawsuit: CourtLawsuit,
  options: {
    sessionToken?: string | null;
    userId?: string | null;
    force?: boolean;
  } = {}
): Promise<CourtAttachmentsBundle> {
  const targetId = String(lawsuit.id || '').trim();
  const uid = resolveUserId(options.userId);
  const { scope: reqScope, generation: reqGeneration, usable } = ensureScopeMatches(
    options.sessionToken,
    uid
  );
  const key = buildCourtAttachmentsCacheKey(lawsuit, uid);
  const force = Boolean(options.force);

  if (force) {
    invalidateCourtAttachments(targetId);
  } else if (usable) {
    const cached = attachmentsCache.get(key);
    if (cached) {
      touchLru(key, cached);
      return cloneBundle(cached.bundle);
    }

    const existingInflight = inflightRequests.get(key);
    if (existingInflight) {
      return existingInflight.promise.then((bundle) => cloneBundle(bundle));
    }
  }

  const reqLawsuitEpoch = lawsuitInvalidationEpochs.get(targetId) || 0;

  const promise = (async (): Promise<CourtAttachmentsBundle> => {
    const res = await authFetch(
      `/api/court/lawsuits/${encodeURIComponent(targetId)}/attachments`,
      {},
      options.sessionToken
    );
    const contentType = res.headers.get('content-type') || '';
    const payload: unknown = contentType.includes('application/json')
      ? await res.json().catch(() => null)
      : null;

    if (!res.ok) {
      const errMsg =
        payload && typeof payload === 'object' && typeof (payload as any).error === 'string'
          ? (payload as any).error
          : 'No se pudieron descargar los documentos adjuntos del expediente.';
      throw new Error(errMsg);
    }

    if (!isValidAttachmentsPayload(payload, targetId)) {
      throw new Error(
        payload && typeof payload === 'object' && typeof (payload as any).error === 'string'
          ? (payload as any).error
          : 'La respuesta de documentos adjuntos del expediente no es válida o está incompleta.'
      );
    }

    const bundle: CourtAttachmentsBundle = {
      attachments: payload.attachments.map((att) => ({ ...att })),
      ...(payload.defendantAnswerAttachments !== undefined
        ? {
            defendantAnswerAttachments: payload.defendantAnswerAttachments.map((att) => ({
              ...att,
            })),
          }
        : {}),
    };

    // Protección frente a respuestas tardías: solo almacenar si la sesión,
    // el usuario, la generación y la época del expediente no han cambiado.
    const currentScope = buildAuthScope(options.sessionToken, uid);
    const currentLawsuitEpoch = lawsuitInvalidationEpochs.get(targetId) || 0;
    if (
      usable &&
      reqGeneration === cacheGeneration &&
      reqScope === activeAuthScope &&
      currentScope === reqScope &&
      currentLawsuitEpoch === reqLawsuitEpoch
    ) {
      writeCacheEntry(key, targetId, bundle);
    }

    return bundle;
  })();

  let inflightEntry: InFlightRecord | null = null;
  if (usable) {
    inflightEntry = { lawsuitId: targetId, promise };
    inflightRequests.set(key, inflightEntry);

    const clearInflight = () => {
      if (inflightEntry && inflightRequests.get(key) === inflightEntry) {
        inflightRequests.delete(key);
      }
    };
    promise.then(clearInflight, clearInflight);
  }

  return promise.then((bundle) => cloneBundle(bundle));
}
