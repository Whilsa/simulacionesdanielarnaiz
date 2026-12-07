/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ContaLab — Email Notifications Persistence, Quotas, Deduplication & Brevo Integration.
 * Keeps email preferences and send quotas isolated in PostgreSQL (never in db.json or shared responses).
 */

import type { PgPoolLike } from './supabaseBackup.js';

export const USER_EMAIL_DAILY_CAP = 2;
export const USER_EMAIL_COOLDOWN_MS = 5 * 60 * 60 * 1000; // 5 real hours
export const DEFAULT_GLOBAL_DAILY_CAP = 250;
export const DEFAULT_BREVO_TIMEOUT_MS = 6000;
export const BREVO_TRANSACTIONAL_API_URL = 'https://api.brevo.com/v3/smtp/email';

export type DirectMessageNotificationType = 'text' | 'invoice' | 'promissory_note';

export interface EmailNotificationConfig {
  enabled: boolean;
  apiKey: string;
  senderEmail: string;
  senderName: string;
  dailyGlobalCap: number;
  timeoutMs: number;
}

export interface EmailPreferencesRecord {
  email: string | null;
  notificaciones_activas: boolean;
  updated_at: string | null;
}

export interface EmailPreferencesValidationResult {
  ok: true;
  email: string | null;
  notificaciones_activas: boolean;
  error?: undefined;
}

export interface EmailPreferencesValidationError {
  ok: false;
  error: string;
  email?: undefined;
  notificaciones_activas?: undefined;
}

export interface BrevoSendRequest {
  senderEmail: string;
  senderName: string;
  recipientEmail: string;
  subject: string;
  textContent: string;
  htmlContent: string;
  apiKey: string;
  timeoutMs: number;
}

export interface BrevoSendOutcome {
  outcome: 'sent' | 'definitive_failure' | 'ambiguous_failure';
  providerStatus: number | null;
  errorCode?: string;
}

export type BrevoTransportFn = (request: BrevoSendRequest) => Promise<BrevoSendOutcome>;

export interface DirectMessageEmailDispatchParams {
  pool: PgPoolLike | null | undefined;
  messageId: string;
  senderId: string;
  senderName: string;
  recipientId: string;
  messageType: DirectMessageNotificationType;
  isManualAction: boolean;
  now?: Date;
  brevoTransport?: BrevoTransportFn;
}

export interface DirectMessageEmailDispatchResult {
  status:
    | 'sent'
    | 'failed'
    | 'skipped_disabled'
    | 'skipped_cooldown_5h'
    | 'skipped_daily_cap'
    | 'skipped_global_cap'
    | 'skipped_duplicate'
    | 'skipped_self'
    | 'skipped_ineligible'
    | 'skipped_no_db';
  quotaReleased?: boolean;
  providerStatus?: number | null;
}

const pendingEmailDispatches = new Set<Promise<DirectMessageEmailDispatchResult>>();

export function trackEmailDispatchPromise(
  promise: Promise<DirectMessageEmailDispatchResult>
): Promise<DirectMessageEmailDispatchResult> {
  pendingEmailDispatches.add(promise);
  promise.finally(() => {
    pendingEmailDispatches.delete(promise);
  });
  return promise;
}

export async function flushPendingEmailNotifications(): Promise<void> {
  while (pendingEmailDispatches.size > 0) {
    const batch = Array.from(pendingEmailDispatches);
    await Promise.allSettled(batch);
  }
}

export function getMadridDateStr(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Madrid',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function getEmailNotificationConfig(): EmailNotificationConfig {
  const enabledRaw = String(process.env.EMAIL_NOTIFICATIONS_ENABLED || 'false')
    .trim()
    .toLowerCase();
  const enabled = enabledRaw === 'true';

  const apiKey = String(process.env.BREVO_API_KEY || '').trim();
  const senderEmail =
    String(process.env.BREVO_SENDER_EMAIL || '').trim() || 'notificaciones@correo.egobey.com';
  const senderName =
    String(process.env.BREVO_SENDER_NAME || '').trim() || 'Notificación de ContaLab (Egobey.com)';

  const rawCap = Number(process.env.EMAIL_DAILY_GLOBAL_CAP);
  const dailyGlobalCap =
    Number.isFinite(rawCap) && Number.isInteger(rawCap) && rawCap >= 1 && rawCap <= 300
      ? rawCap
      : DEFAULT_GLOBAL_DAILY_CAP;

  const rawTimeout = Number(process.env.EMAIL_TIMEOUT_MS);
  const timeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= 500 && rawTimeout <= 30000
      ? Math.floor(rawTimeout)
      : DEFAULT_BREVO_TIMEOUT_MS;

  return {
    enabled,
    apiKey,
    senderEmail,
    senderName,
    dailyGlobalCap,
    timeoutMs,
  };
}

export function validateAndNormalizeEmailPreferencesInput(body: unknown):
  | EmailPreferencesValidationResult
  | EmailPreferencesValidationError {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'El cuerpo de la petición debe ser un objeto JSON válido.' };
  }

  const rawBody = body as Record<string, unknown>;
  const rawEmail = rawBody.email;
  const rawActive =
    rawBody.notificaciones_activas !== undefined
      ? rawBody.notificaciones_activas
      : rawBody.notificacionesActivas;

  if (
    rawActive !== undefined &&
    rawActive !== null &&
    typeof rawActive !== 'boolean'
  ) {
    return {
      ok: false,
      error: 'El campo "notificaciones_activas" debe ser booleano (true/false).',
    };
  }

  if (rawEmail === null || rawEmail === undefined) {
    return {
      ok: true,
      email: null,
      notificaciones_activas: false,
    };
  }

  if (typeof rawEmail !== 'string') {
    return {
      ok: false,
      error: 'El correo electrónico debe ser una cadena de texto válida.',
    };
  }

  // Reject CR/LF and ASCII control chars to prevent header injection
  if (/[\r\n\u0000-\u001F\u007F]/.test(rawEmail)) {
    return {
      ok: false,
      error: 'El correo electrónico contiene caracteres de control no permitidos.',
    };
  }

  const normalized = rawEmail.trim().toLowerCase();
  if (normalized === '') {
    return {
      ok: true,
      email: null,
      notificaciones_activas: false,
    };
  }

  if (normalized.length > 254) {
    return {
      ok: false,
      error: 'El correo electrónico no puede superar los 254 caracteres.',
    };
  }

  if (/\s/.test(normalized)) {
    return {
      ok: false,
      error: 'El correo electrónico no puede contener espacios internos.',
    };
  }

  const atParts = normalized.split('@');
  if (atParts.length !== 2) {
    return {
      ok: false,
      error: 'Introduce una dirección de correo electrónico válida.',
    };
  }

  const [localPart, domainPart] = atParts;
  if (
    !localPart ||
    localPart.length > 64 ||
    localPart.startsWith('.') ||
    localPart.endsWith('.') ||
    localPart.includes('..') ||
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(localPart)
  ) {
    return {
      ok: false,
      error: 'Introduce una dirección de correo electrónico válida.',
    };
  }

  if (
    !domainPart ||
    domainPart.length > 253 ||
    !domainPart.includes('.') ||
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(
      domainPart
    )
  ) {
    return {
      ok: false,
      error: 'El dominio del correo electrónico no es válido.',
    };
  }

  const tld = domainPart.split('.').pop() || '';
  if (tld.length < 2 || !/^[a-z]{2,63}$/i.test(tld)) {
    return {
      ok: false,
      error: 'El dominio del correo electrónico no es válido.',
    };
  }

  return {
    ok: true,
    email: normalized,
    notificaciones_activas: rawActive === true,
  };
}

export async function getUserEmailNotificationPreferences(
  pool: PgPoolLike | null | undefined,
  userId: string
): Promise<EmailPreferencesRecord> {
  if (!pool) {
    const err: any = new Error(
      'La configuración de notificaciones por correo requiere conexión activa con PostgreSQL/Supabase.'
    );
    err.statusCode = 503;
    throw err;
  }

  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT email, notificaciones_activas, updated_at
       FROM public.preferencias_notificacion_email
       WHERE user_id = $1
       LIMIT 1`,
      [userId]
    );
    if (!res.rows || res.rows.length === 0) {
      return {
        email: null,
        notificaciones_activas: false,
        updated_at: null,
      };
    }
    const row = res.rows[0];
    const email = row.email ? String(row.email).trim().toLowerCase() : null;
    return {
      email,
      notificaciones_activas: Boolean(email) && Boolean(row.notificaciones_activas),
      updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    };
  } finally {
    client.release();
  }
}

export async function upsertUserEmailNotificationPreferences(
  pool: PgPoolLike | null | undefined,
  userId: string,
  prefs: { email: string | null; notificaciones_activas: boolean }
): Promise<EmailPreferencesRecord> {
  if (!pool) {
    const err: any = new Error(
      'La configuración de notificaciones por correo requiere conexión activa con PostgreSQL/Supabase.'
    );
    err.statusCode = 503;
    throw err;
  }

  const normalizedEmail = prefs.email ? prefs.email.trim().toLowerCase() : null;
  const finalActive = Boolean(normalizedEmail) && Boolean(prefs.notificaciones_activas);

  const client = await pool.connect();
  try {
    const res = await client.query(
      `INSERT INTO public.preferencias_notificacion_email (user_id, email, notificaciones_activas, updated_at)
       VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
       ON CONFLICT (user_id) DO UPDATE SET
         email = EXCLUDED.email,
         notificaciones_activas = EXCLUDED.notificaciones_activas,
         updated_at = CURRENT_TIMESTAMP
       RETURNING email, notificaciones_activas, updated_at`,
      [userId, normalizedEmail, finalActive]
    );
    const row = res.rows?.[0];
    return {
      email: row?.email ? String(row.email).trim().toLowerCase() : null,
      notificaciones_activas: Boolean(row?.email) && Boolean(row?.notificaciones_activas),
      updated_at: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
    };
  } finally {
    client.release();
  }
}

export function sanitizeSenderDisplayName(rawName: string | null | undefined): string {
  const cleaned = String(rawName || '')
    .replace(/[\r\n\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'un usuario de ContaLab';
  return cleaned.length > 120 ? cleaned.slice(0, 120).trim() : cleaned;
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildGenericNewMessageEmailContent(senderName: string): {
  subject: string;
  textContent: string;
  htmlContent: string;
} {
  const safeName = sanitizeSenderDisplayName(senderName);
  const escapedHtmlName = escapeHtml(safeName);

  const subject = 'Has recibido un nuevo mensaje en ContaLab';
  const textContent = `Has recibido un nuevo mensaje de ${safeName}.`;
  const htmlContent = [
    '<!DOCTYPE html>',
    '<html lang="es">',
    '<body style="font-family:Arial,Helvetica,sans-serif;color:#1e293b;line-height:1.5;margin:0;padding:16px;">',
    `<p style="margin:0;">Has recibido un nuevo mensaje de <strong>${escapedHtmlName}</strong>.</p>`,
    '</body>',
    '</html>',
  ].join('');

  return { subject, textContent, htmlContent };
}

export async function defaultBrevoTransport(request: BrevoSendRequest): Promise<BrevoSendOutcome> {
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => {
    controller.abort();
  }, request.timeoutMs);

  try {
    const response = await fetch(BREVO_TRANSACTIONAL_API_URL, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': request.apiKey,
      },
      body: JSON.stringify({
        sender: {
          name: request.senderName,
          email: request.senderEmail,
        },
        to: [
          {
            email: request.recipientEmail,
          },
        ],
        subject: request.subject,
        textContent: request.textContent,
        htmlContent: request.htmlContent,
      }),
      signal: controller.signal,
    });

    // Consume response safely without logging body/headers
    await response.text().catch(() => '');

    if (response.status >= 200 && response.status < 300) {
      return {
        outcome: 'sent',
        providerStatus: response.status,
      };
    }

    // 4xx (excluding 408 Request Timeout) indicates definitive rejection before acceptance
    if (response.status >= 400 && response.status < 500 && response.status !== 408) {
      return {
        outcome: 'definitive_failure',
        providerStatus: response.status,
        errorCode: `HTTP_${response.status}`,
      };
    }

    // 5xx or 408 or unexpected status: ambiguous, preserve quota reservation
    return {
      outcome: 'ambiguous_failure',
      providerStatus: response.status,
      errorCode: `HTTP_${response.status}`,
    };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError' || /abort/i.test(String(err?.message || ''));
    const code = String(err?.cause?.code || err?.code || (isAbort ? 'TIMEOUT_ABORT' : 'NETWORK_ERROR'));
    return {
      outcome: 'ambiguous_failure',
      providerStatus: null,
      errorCode: code,
    };
  } finally {
    clearTimeout(timeoutHandle);
  }
}

interface PreviousUserQuotaSnapshot {
  hadRow: boolean;
  ultimoEnvioAtIso: string | null;
  fechaDiaMadrid: string | null;
  enviosHoy: number;
}

export async function notifyDirectMessageByEmail(
  params: DirectMessageEmailDispatchParams
): Promise<DirectMessageEmailDispatchResult> {
  // 1. Check eligibility
  if (
    !params.isManualAction ||
    !params.messageId ||
    !params.senderId ||
    !params.recipientId ||
    (params.messageType !== 'text' &&
      params.messageType !== 'invoice' &&
      params.messageType !== 'promissory_note')
  ) {
    return { status: 'skipped_ineligible' };
  }

  if (params.senderId === params.recipientId) {
    return { status: 'skipped_self' };
  }

  if (!params.pool) {
    console.warn('[EmailNotify] PostgreSQL no disponible; envío de notificación omitido.');
    return { status: 'skipped_no_db' };
  }

  // 3. Check global kill switch and API key presence before reserving quotas
  const config = getEmailNotificationConfig();
  if (!config.enabled || !config.apiKey) {
    return { status: 'skipped_disabled' };
  }

  const nowDate = params.now ? new Date(params.now.getTime()) : new Date();
  const nowIso = nowDate.toISOString();
  const nowMs = nowDate.getTime();
  const todayMadrid = getMadridDateStr(nowDate);
  const transport = params.brevoTransport || defaultBrevoTransport;

  let reservedRecipientEmail: string | null = null;
  let prevUserQuota: PreviousUserQuotaSnapshot = {
    hadRow: false,
    ultimoEnvioAtIso: null,
    fechaDiaMadrid: null,
    enviosHoy: 0,
  };

  // Steps 2 & 4-10: Atomic PostgreSQL reservation transaction
  const client = await params.pool.connect();
  let txOpen = false;
  try {
    await client.query('BEGIN');
    txOpen = true;

    // 5. Per-recipient transactional lock
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `email_notify_user_${params.recipientId}`,
    ]);

    // 4. Deduplication check: verify no previous record exists for this message_id
    const existingLogRes = await client.query(
      `SELECT message_id, estado
       FROM public.notificaciones_email_log
       WHERE message_id = $1
       FOR UPDATE`,
      [params.messageId]
    );
    if (existingLogRes.rows && existingLogRes.rows.length > 0) {
      await client.query('ROLLBACK');
      txOpen = false;
      return { status: 'skipped_duplicate' };
    }

    // 2. Query recipient email preferences
    const prefsRes = await client.query(
      `SELECT email, notificaciones_activas
       FROM public.preferencias_notificacion_email
       WHERE user_id = $1
       LIMIT 1`,
      [params.recipientId]
    );
    const prefsRow = prefsRes.rows?.[0];
    const recipientEmail = prefsRow?.email ? String(prefsRow.email).trim().toLowerCase() : null;
    const isOptedIn = Boolean(recipientEmail) && Boolean(prefsRow?.notificaciones_activas);

    if (!isOptedIn || !recipientEmail) {
      await client.query(
        `INSERT INTO public.notificaciones_email_log (message_id, recipient_id, estado, provider_status, created_at)
         VALUES ($1, $2, 'skipped_disabled', NULL, $3)
         ON CONFLICT (message_id) DO NOTHING`,
        [params.messageId, params.recipientId, nowIso]
      );
      await client.query('COMMIT');
      txOpen = false;
      return { status: 'skipped_disabled' };
    }

    // 6 & 7. Lock and check user quota (5-hour cooldown + 2/day Madrid limit)
    const userQuotaRes = await client.query(
      `SELECT user_id, ultimo_envio_at, fecha_dia_madrid::text AS fecha_dia_madrid, envios_hoy
       FROM public.notificaciones_email_cuota_usuario
       WHERE user_id = $1
       FOR UPDATE`,
      [params.recipientId]
    );

    if (userQuotaRes.rows && userQuotaRes.rows.length > 0) {
      const uq = userQuotaRes.rows[0];
      const lastIso = uq.ultimo_envio_at ? new Date(uq.ultimo_envio_at).toISOString() : null;
      const lastDateStr = uq.fecha_dia_madrid ? String(uq.fecha_dia_madrid).slice(0, 10) : null;
      const rawDaily = Number(uq.envios_hoy || 0);

      prevUserQuota = {
        hadRow: true,
        ultimoEnvioAtIso: lastIso,
        fechaDiaMadrid: lastDateStr,
        enviosHoy: rawDaily,
      };

      // 6. 5 real hours minimum interval (does NOT reset at midnight)
      if (lastIso) {
        const lastMs = new Date(lastIso).getTime();
        if (Number.isFinite(lastMs) && nowMs - lastMs < USER_EMAIL_COOLDOWN_MS) {
          await client.query(
            `INSERT INTO public.notificaciones_email_log (message_id, recipient_id, estado, provider_status, created_at)
             VALUES ($1, $2, 'skipped_cooldown_5h', NULL, $3)
             ON CONFLICT (message_id) DO NOTHING`,
            [params.messageId, params.recipientId, nowIso]
          );
          await client.query('COMMIT');
          txOpen = false;
          return { status: 'skipped_cooldown_5h' };
        }
      }

      // 7. Individual daily cap (max 2 per Madrid calendar day)
      const currentTodayCount = lastDateStr === todayMadrid ? rawDaily : 0;
      if (currentTodayCount >= USER_EMAIL_DAILY_CAP) {
        await client.query(
          `INSERT INTO public.notificaciones_email_log (message_id, recipient_id, estado, provider_status, created_at)
           VALUES ($1, $2, 'skipped_daily_cap', NULL, $3)
           ON CONFLICT (message_id) DO NOTHING`,
          [params.messageId, params.recipientId, nowIso]
        );
        await client.query('COMMIT');
        txOpen = false;
        return { status: 'skipped_daily_cap' };
      }
    }

    // 8. Lock global daily counter for Europe/Madrid calendar date and enforce dailyGlobalCap
    await client.query(
      `INSERT INTO public.notificaciones_email_cuota_global (fecha_dia_madrid, envios_count, updated_at)
       VALUES ($1::date, 0, CURRENT_TIMESTAMP)
       ON CONFLICT (fecha_dia_madrid) DO NOTHING`,
      [todayMadrid]
    );

    const globalQuotaRes = await client.query(
      `SELECT envios_count
       FROM public.notificaciones_email_cuota_global
       WHERE fecha_dia_madrid = $1::date
       FOR UPDATE`,
      [todayMadrid]
    );
    const currentGlobalCount = Number(globalQuotaRes.rows?.[0]?.envios_count || 0);
    if (currentGlobalCount >= config.dailyGlobalCap) {
      await client.query(
        `INSERT INTO public.notificaciones_email_log (message_id, recipient_id, estado, provider_status, created_at)
         VALUES ($1, $2, 'skipped_global_cap', NULL, $3)
         ON CONFLICT (message_id) DO NOTHING`,
        [params.messageId, params.recipientId, nowIso]
      );
      await client.query('COMMIT');
      txOpen = false;
      return { status: 'skipped_global_cap' };
    }

    // 9. Atomically reserve quotas and register message as 'reserved'
    const logInsertRes = await client.query(
      `INSERT INTO public.notificaciones_email_log (message_id, recipient_id, estado, provider_status, created_at)
       VALUES ($1, $2, 'reserved', NULL, $3)
       ON CONFLICT (message_id) DO NOTHING
       RETURNING message_id`,
      [params.messageId, params.recipientId, nowIso]
    );
    if (!logInsertRes.rows || logInsertRes.rows.length === 0) {
      await client.query('ROLLBACK');
      txOpen = false;
      return { status: 'skipped_duplicate' };
    }

    const nextUserTodayCount =
      (prevUserQuota.fechaDiaMadrid === todayMadrid ? prevUserQuota.enviosHoy : 0) + 1;

    await client.query(
      `INSERT INTO public.notificaciones_email_cuota_usuario (user_id, ultimo_envio_at, fecha_dia_madrid, envios_hoy, updated_at)
       VALUES ($1, $2, $3::date, $4, CURRENT_TIMESTAMP)
       ON CONFLICT (user_id) DO UPDATE SET
         ultimo_envio_at = EXCLUDED.ultimo_envio_at,
         fecha_dia_madrid = EXCLUDED.fecha_dia_madrid,
         envios_hoy = EXCLUDED.envios_hoy,
         updated_at = CURRENT_TIMESTAMP`,
      [params.recipientId, nowIso, todayMadrid, nextUserTodayCount]
    );

    await client.query(
      `UPDATE public.notificaciones_email_cuota_global
       SET envios_count = envios_count + 1, updated_at = CURRENT_TIMESTAMP
       WHERE fecha_dia_madrid = $1::date`,
      [todayMadrid]
    );

    // 10. Commit reservation BEFORE external HTTP call
    await client.query('COMMIT');
    txOpen = false;
    reservedRecipientEmail = recipientEmail;
  } catch (dbErr: any) {
    if (txOpen) {
      await client.query('ROLLBACK').catch(() => {});
    }
    const errCode = String(dbErr?.code || 'DB_ERROR');
    console.error(`[EmailNotify] Error reservando cuota en PostgreSQL (${errCode}); envío omitido sin bloquear mensajería.`);
    return { status: 'failed' };
  } finally {
    client.release();
  }

  if (!reservedRecipientEmail) {
    return { status: 'skipped_disabled' };
  }

  // 11. External call to Brevo transactional API (outside DB transaction)
  const content = buildGenericNewMessageEmailContent(params.senderName);
  let brevoOutcome: BrevoSendOutcome;
  try {
    brevoOutcome = await transport({
      senderEmail: config.senderEmail,
      senderName: config.senderName,
      recipientEmail: reservedRecipientEmail,
      subject: content.subject,
      textContent: content.textContent,
      htmlContent: content.htmlContent,
      apiKey: config.apiKey,
      timeoutMs: config.timeoutMs,
    });
  } catch {
    brevoOutcome = {
      outcome: 'ambiguous_failure',
      providerStatus: null,
      errorCode: 'TRANSPORT_EXCEPTION',
    };
  }

  // 12. Update log status ('sent' or 'failed'); release quota ONLY on guaranteed definitive rejection
  const postClient = await params.pool.connect();
  let postTxOpen = false;
  try {
    if (brevoOutcome.outcome === 'sent') {
      await postClient.query(
        `UPDATE public.notificaciones_email_log
         SET estado = 'sent', provider_status = $2
         WHERE message_id = $1`,
        [params.messageId, brevoOutcome.providerStatus]
      );
      return {
        status: 'sent',
        providerStatus: brevoOutcome.providerStatus,
      };
    }

    if (brevoOutcome.outcome === 'definitive_failure') {
      await postClient.query('BEGIN');
      postTxOpen = true;

      await postClient.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `email_notify_user_${params.recipientId}`,
      ]);

      const logUpdateRes = await postClient.query(
        `UPDATE public.notificaciones_email_log
         SET estado = 'failed', provider_status = $2
         WHERE message_id = $1 AND estado = 'reserved'
         RETURNING message_id`,
        [params.messageId, brevoOutcome.providerStatus]
      );

      if (logUpdateRes.rows && logUpdateRes.rows.length > 0) {
        // Release global quota slot for todayMadrid
        await postClient.query(
          `UPDATE public.notificaciones_email_cuota_global
           SET envios_count = GREATEST(0, envios_count - 1), updated_at = CURRENT_TIMESTAMP
           WHERE fecha_dia_madrid = $1::date`,
          [todayMadrid]
        );

        // Safely release user quota slot without clobbering any newer concurrent send
        const currUqRes = await postClient.query(
          `SELECT ultimo_envio_at, fecha_dia_madrid::text AS fecha_dia_madrid, envios_hoy
           FROM public.notificaciones_email_cuota_usuario
           WHERE user_id = $1
           FOR UPDATE`,
          [params.recipientId]
        );

        const currUq = currUqRes.rows?.[0];
        if (currUq) {
          const currLastIso = currUq.ultimo_envio_at
            ? new Date(currUq.ultimo_envio_at).toISOString()
            : null;

          if (currLastIso === nowIso) {
            await postClient.query(
              `UPDATE public.notificaciones_email_cuota_usuario
               SET ultimo_envio_at = $2,
                   fecha_dia_madrid = $3::date,
                   envios_hoy = $4,
                   updated_at = CURRENT_TIMESTAMP
               WHERE user_id = $1`,
              [
                params.recipientId,
                prevUserQuota.ultimoEnvioAtIso,
                prevUserQuota.fechaDiaMadrid,
                prevUserQuota.enviosHoy,
              ]
            );
          } else if (String(currUq.fecha_dia_madrid || '').slice(0, 10) === todayMadrid) {
            await postClient.query(
              `UPDATE public.notificaciones_email_cuota_usuario
               SET envios_hoy = GREATEST(0, envios_hoy - 1),
                   updated_at = CURRENT_TIMESTAMP
               WHERE user_id = $1`,
              [params.recipientId]
            );
          }
        }
      }

      await postClient.query('COMMIT');
      postTxOpen = false;
      console.warn(
        `[EmailNotify] Brevo rechazó el envío antes de aceptarlo (status=${String(
          brevoOutcome.providerStatus ?? 'null'
        )}). Cuota liberada.`
      );
      return {
        status: 'failed',
        quotaReleased: true,
        providerStatus: brevoOutcome.providerStatus,
      };
    }

    // Ambiguous failure / timeout: keep quota reservation to respect caps and anti-spam
    await postClient.query(
      `UPDATE public.notificaciones_email_log
       SET estado = 'failed', provider_status = $2
       WHERE message_id = $1 AND estado = 'reserved'`,
      [params.messageId, brevoOutcome.providerStatus]
    );
    console.warn(
      `[EmailNotify] Error ambiguo/timeout en Brevo (${brevoOutcome.errorCode || 'UNKNOWN'}); cuota conservada sin reintento.`
    );
    return {
      status: 'failed',
      quotaReleased: false,
      providerStatus: brevoOutcome.providerStatus,
    };
  } catch (postErr: any) {
    if (postTxOpen) {
      await postClient.query('ROLLBACK').catch(() => {});
    }
    console.error(
      `[EmailNotify] Error actualizando estado post-envío (${String(postErr?.code || 'DB_ERROR')}).`
    );
    return {
      status: 'failed',
      quotaReleased: false,
      providerStatus: brevoOutcome.providerStatus,
    };
  } finally {
    postClient.release();
  }
}
