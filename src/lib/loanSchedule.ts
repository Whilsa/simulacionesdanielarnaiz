/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AmortizationRow, BankLoan, LoanScheduleSummary } from '../types.js';
import { authFetch, getStoredSessionToken } from './authHeaders.js';

interface CacheEntry {
  schedule: AmortizationRow[];
  summary: LoanScheduleSummary;
}

let activeAuthScope = '';
const scheduleCache = new Map<string, CacheEntry>();
const inflightRequests = new Map<string, Promise<AmortizationRow[]>>();

function resolveAuthScope(sessionToken?: string | null): string {
  const token = (sessionToken && String(sessionToken).trim()) || getStoredSessionToken() || '';
  return token;
}

function ensureScopeMatches(sessionToken?: string | null): string {
  const scope = resolveAuthScope(sessionToken);
  if (activeAuthScope !== scope) {
    scheduleCache.clear();
    inflightRequests.clear();
    activeAuthScope = scope;
  }
  return scope;
}

export function clearLoanScheduleCache(): void {
  scheduleCache.clear();
  inflightRequests.clear();
  activeAuthScope = '';
}

export function computeLoanScheduleSummaryFromRows(
  schedule?: AmortizationRow[] | null
): LoanScheduleSummary {
  const rows = Array.isArray(schedule) ? schedule : [];
  let paidInstallments = 0;
  let unpaidInstallments = 0;
  let unpaidAmountSum = 0;
  let unpaidPrincipalSum = 0;

  for (const row of rows) {
    if (row && row.paid) {
      paidInstallments += 1;
    } else if (row) {
      unpaidInstallments += 1;
      unpaidAmountSum += Number(row.payment || 0);
      unpaidPrincipalSum += Number(row.principal || 0);
    }
  }

  return {
    totalInstallments: rows.length,
    paidInstallments,
    unpaidInstallments,
    unpaidAmountSum: Number(unpaidAmountSum.toFixed(2)),
    unpaidPrincipalSum: Number(unpaidPrincipalSum.toFixed(2)),
  };
}

export function getLoanScheduleSummary(loan?: BankLoan | null): LoanScheduleSummary {
  if (!loan) {
    return {
      totalInstallments: 0,
      paidInstallments: 0,
      unpaidInstallments: 0,
      unpaidAmountSum: 0,
      unpaidPrincipalSum: 0,
    };
  }
  if (Array.isArray(loan.schedule)) {
    return computeLoanScheduleSummaryFromRows(loan.schedule);
  }
  if (loan.scheduleSummary) {
    return loan.scheduleSummary;
  }
  return {
    totalInstallments: 0,
    paidInstallments: 0,
    unpaidInstallments: 0,
    unpaidAmountSum: 0,
    unpaidPrincipalSum: 0,
  };
}

function buildLoanCacheKey(loan: BankLoan): string {
  const summary = loan.scheduleSummary;
  const version = [
    loan.studentId || '',
    loan.status || '',
    loan.offeredAmount ?? '',
    loan.approvedAmount ?? '',
    loan.annualInterestRate ?? '',
    loan.termMonths ?? '',
    loan.amortizationFrequency || '',
    summary ? summary.paidInstallments : '',
    summary ? summary.unpaidInstallments : '',
    summary ? summary.unpaidAmountSum : '',
  ].join('|');
  return `${loan.id}::${version}`;
}

export function getCachedLoanSchedule(
  loan?: BankLoan | null,
  sessionToken?: string | null
): AmortizationRow[] | null {
  if (!loan) return null;
  if (Array.isArray(loan.schedule)) {
    return loan.schedule;
  }
  ensureScopeMatches(sessionToken);
  const key = buildLoanCacheKey(loan);
  const cached = scheduleCache.get(key);
  return cached ? cached.schedule : null;
}

export async function fetchLoanScheduleOnDemand(
  loan: BankLoan,
  sessionToken?: string | null
): Promise<AmortizationRow[]> {
  if (Array.isArray(loan.schedule)) {
    return loan.schedule;
  }

  const scope = ensureScopeMatches(sessionToken);
  const key = buildLoanCacheKey(loan);

  const cached = scheduleCache.get(key);
  if (cached) {
    return cached.schedule;
  }

  const inflight = inflightRequests.get(key);
  if (inflight) {
    return inflight;
  }

  const requestPromise = (async () => {
    const res = await authFetch(
      `/api/loans/${encodeURIComponent(loan.id)}/schedule`,
      {},
      sessionToken
    );

    const contentType = res.headers.get('content-type') || '';
    const payload = contentType.includes('application/json')
      ? await res.json().catch(() => ({}))
      : {};

    if (!res.ok || !payload?.success || !Array.isArray(payload.schedule)) {
      throw new Error(
        payload?.error || 'No se pudo cargar el cuadro de amortización completo.'
      );
    }

    const schedule: AmortizationRow[] = payload.schedule;
    const summary: LoanScheduleSummary =
      payload.scheduleSummary || computeLoanScheduleSummaryFromRows(schedule);

    // Only write into cache if auth scope has not changed while request was in flight
    if (resolveAuthScope(sessionToken) === scope) {
      scheduleCache.set(key, { schedule, summary });
    }

    return schedule;
  })().finally(() => {
    inflightRequests.delete(key);
  });

  inflightRequests.set(key, requestPromise);
  return requestPromise;
}
