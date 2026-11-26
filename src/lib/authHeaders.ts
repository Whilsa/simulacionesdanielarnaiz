/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export function getStoredSessionToken(): string | null {
  try {
    const raw = localStorage.getItem('bes_sim_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.sessionToken ? String(parsed.sessionToken).trim() : null;
  } catch {
    return null;
  }
}

export function getAuthHeaders(
  sessionToken?: string | null,
  extraHeaders?: Record<string, string>
): Record<string, string> {
  const token = (sessionToken && String(sessionToken).trim()) || getStoredSessionToken();
  const headers: Record<string, string> = { ...(extraHeaders || {}) };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
    headers['x-session-token'] = token;
  }
  return headers;
}

export async function authFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  sessionToken?: string | null
): Promise<Response> {
  const headers = new Headers(init?.headers || {});
  const token = (sessionToken && String(sessionToken).trim()) || getStoredSessionToken();
  if (token) {
    if (!headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (!headers.has('x-session-token')) {
      headers.set('x-session-token', token);
    }
  }
  const response = await fetch(input, {
    ...(init || {}),
    headers
  });
  if (response.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('auth:unauthorized'));
  }
  return response;
}
