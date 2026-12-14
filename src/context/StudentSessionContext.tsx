/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { User, StudentSessionData } from '../types.js';
import { clearLoanScheduleCache } from '../lib/loanSchedule.js';
import { clearOrderNegotiationHistoryCache } from '../lib/orderNegotiationHistory.js';
import { clearCourtAttachmentsCache } from '../lib/courtAttachmentsCache.js';
import { clearStudentModuleCache, setActiveModuleCacheUser } from '../lib/studentModuleData.js';

interface StudentSessionContextType {
  sessionData: StudentSessionData | null;
  isLoaded: boolean;
  isLoading: boolean;
  error: string | null;
  lastSyncTimestamp: number | null;
  initSession: () => Promise<void>;
  refreshSession: () => Promise<void>;
  updateSessionData: (updater: (prev: StudentSessionData) => StudentSessionData) => void;
  clearSession: () => void;
}

const StudentSessionContext = createContext<StudentSessionContextType | null>(null);

interface StudentSessionProviderProps {
  currentUser: User | null;
  children: React.ReactNode;
}

export const StudentSessionProvider: React.FC<StudentSessionProviderProps> = ({ currentUser, children }) => {
  const [sessionData, setSessionData] = useState<StudentSessionData | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(() => Boolean(currentUser && currentUser.role === 'student'));
  const [error, setError] = useState<string | null>(null);
  const [lastSyncTimestamp, setLastSyncTimestamp] = useState<number | null>(null);

  const currentStudentIdRef = useRef<string | null>(null);
  const currentPromiseRef = useRef<Promise<void> | null>(null);
  const pendingPromiseRef = useRef<Promise<void> | null>(null);
  const queuedStudentIdRef = useRef<string | null>(null);
  const prevSyncedUserBalanceRef = useRef<number | undefined>(currentUser?.balance);

  const doNetworkFetch = useCallback(async (studentId: string, isSilent: boolean): Promise<void> => {
    if (!isSilent) {
      setIsLoading(true);
    }
    setError(null);

    try {
      if (!currentUser?.sessionToken) {
        console.warn('[StudentSessionContext] No se dispone de sessionToken para el alumno. Limpiando credenciales locales.');
        try {
          localStorage.removeItem('bes_sim_user');
        } catch (e) {}
        window.dispatchEvent(new Event('auth:unauthorized'));
        setIsLoading(false);
        return;
      }

      const headers: Record<string, string> = {
        'x-student-id': studentId,
        'x-session-token': currentUser.sessionToken,
        'Authorization': `Bearer ${currentUser.sessionToken}`
      };

      const res = await fetch(`/api/student/session-init?studentId=${encodeURIComponent(studentId)}`, {
        headers,
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        if (res.status === 401) {
          console.warn('[StudentSessionContext] Sesión no válida o expirada (HTTP 401). Limpiando credenciales locales para requerir nuevo inicio de sesión.');
          try {
            localStorage.removeItem('bes_sim_user');
          } catch (e) {}
          clearLoanScheduleCache();
          clearOrderNegotiationHistoryCache();
          clearStudentModuleCache();
          setSessionData(null);
          setIsLoaded(false);
          window.dispatchEvent(new Event('auth:unauthorized'));
          setIsLoading(false);
          return;
        }
        throw new Error(errorData.error || `Error del servidor (${res.status}) al cargar la sesión del alumno.`);
      }

      const data = await res.json();
      if (!data || !data.success || !data.sessionData) {
        throw new Error('Estructura de datos de sesión inválida devuelta por el servidor.');
      }

      const serverBalance = data.sessionData?.user?.balance;
      if (typeof serverBalance === 'number' && Number.isFinite(serverBalance)) {
        prevSyncedUserBalanceRef.current = serverBalance;
      }
      setSessionData(data.sessionData);
      setIsLoaded(true);
      setLastSyncTimestamp(Date.now());
      setError(null);
    } catch (err: any) {
      console.error('[StudentSessionContext] Error cargando datos iniciales:', err);
      setError(err.message || 'Error de comunicación al sincronizar los datos de la sesión.');
    } finally {
      setIsLoading(false);
    }
  }, [currentUser?.sessionToken]);

  const fetchSessionData = useCallback(async (studentId: string, isSilent = false): Promise<void> => {
    // If a fetch is currently running, queue a follow-up refresh to ensure subsequent changes are captured
    if (currentPromiseRef.current) {
      queuedStudentIdRef.current = studentId;

      if (!pendingPromiseRef.current) {
        pendingPromiseRef.current = (async () => {
          try {
            await currentPromiseRef.current;
          } catch (e) {
            // Error of preceding fetch handled internally; follow-up still proceeds
          }

          const nextStudentId = queuedStudentIdRef.current;
          queuedStudentIdRef.current = null;
          pendingPromiseRef.current = null;

          if (nextStudentId && currentStudentIdRef.current === nextStudentId) {
            const followUp = doNetworkFetch(nextStudentId, true);
            currentPromiseRef.current = followUp;
            try {
              await followUp;
            } finally {
              currentPromiseRef.current = null;
            }
          }
        })();
      }

      return pendingPromiseRef.current;
    }

    // No fetch in progress: start immediately
    const fetchPromise = doNetworkFetch(studentId, isSilent);
    currentPromiseRef.current = fetchPromise;
    try {
      await fetchPromise;
    } finally {
      currentPromiseRef.current = null;
    }
  }, [doNetworkFetch]);

  // Monitor currentUser changes: load on student login, clear on logout or user switch
  useEffect(() => {
    if (currentUser && currentUser.role === 'student') {
      const targetId = currentUser.id;
      // If user switched or not loaded yet
      if (currentStudentIdRef.current !== targetId) {
        currentStudentIdRef.current = targetId;
        prevSyncedUserBalanceRef.current = currentUser.balance;
        clearLoanScheduleCache();
        clearOrderNegotiationHistoryCache();
        clearCourtAttachmentsCache();
        setActiveModuleCacheUser(targetId);
        setSessionData(null);
        setIsLoaded(false);
        setError(null);
        fetchSessionData(targetId, false);
      }
    } else {
      // Not a student or logged out -> clear session
      currentStudentIdRef.current = null;
      queuedStudentIdRef.current = null;
      currentPromiseRef.current = null;
      pendingPromiseRef.current = null;
      prevSyncedUserBalanceRef.current = undefined;
      clearLoanScheduleCache();
      clearOrderNegotiationHistoryCache();
      clearCourtAttachmentsCache();
      clearStudentModuleCache();
      setSessionData(null);
      setIsLoaded(false);
      setIsLoading(false);
      setError(null);
      setLastSyncTimestamp(null);
    }
  }, [currentUser?.id, currentUser?.role, fetchSessionData]);

  // Mantener sincronizado sessionData.user.balance cuando currentUser.balance cambia mediante actualización dirigida (sin refreshSession)
  useEffect(() => {
    if (!currentUser || currentUser.role !== 'student') return;
    const nextBalance = currentUser.balance;
    if (typeof nextBalance !== 'number' || !Number.isFinite(nextBalance)) return;
    if (prevSyncedUserBalanceRef.current === nextBalance) return;
    prevSyncedUserBalanceRef.current = nextBalance;
    setSessionData((prev) => {
      if (!prev || prev.user?.id !== currentUser.id) return prev;
      if (prev.user.balance === nextBalance) return prev;
      return {
        ...prev,
        user: {
          ...prev.user,
          balance: nextBalance
        }
      };
    });
    setLastSyncTimestamp(Date.now());
  }, [currentUser?.id, currentUser?.role, currentUser?.balance]);

  const initSession = useCallback(async () => {
    if (currentUser?.id && currentUser.role === 'student') {
      await fetchSessionData(currentUser.id, false);
    }
  }, [currentUser?.id, currentUser?.role, fetchSessionData]);

  const refreshSession = useCallback(async () => {
    if (currentUser?.id && currentUser.role === 'student') {
      await fetchSessionData(currentUser.id, true);
    }
  }, [currentUser?.id, currentUser?.role, fetchSessionData]);

  const updateSessionData = useCallback((updater: (prev: StudentSessionData) => StudentSessionData) => {
    setSessionData((prev) => {
      if (!prev) return null;
      try {
        const updated = updater(prev);
        if (!updated || typeof updated !== 'object') {
          return prev;
        }
        if (updated.user && typeof updated.user.balance === 'number' && Number.isFinite(updated.user.balance)) {
          prevSyncedUserBalanceRef.current = updated.user.balance;
        }
        return updated;
      } catch (err) {
        console.error('[StudentSessionContext] Error aplicando actualización dirigida de sesión:', err);
        return prev;
      }
    });
    setLastSyncTimestamp(Date.now());
  }, []);

  const clearSession = useCallback(() => {
    currentStudentIdRef.current = null;
    queuedStudentIdRef.current = null;
    currentPromiseRef.current = null;
    pendingPromiseRef.current = null;
    clearLoanScheduleCache();
    clearOrderNegotiationHistoryCache();
    clearCourtAttachmentsCache();
    clearStudentModuleCache();
    setSessionData(null);
    setIsLoaded(false);
    setIsLoading(false);
    setError(null);
    setLastSyncTimestamp(null);
  }, []);

  const contextValue = useMemo<StudentSessionContextType>(() => ({
    sessionData,
    isLoaded,
    isLoading,
    error,
    lastSyncTimestamp,
    initSession,
    refreshSession,
    updateSessionData,
    clearSession,
  }), [
    sessionData,
    isLoaded,
    isLoading,
    error,
    lastSyncTimestamp,
    initSession,
    refreshSession,
    updateSessionData,
    clearSession,
  ]);

  return (
    <StudentSessionContext.Provider value={contextValue}>
      {children}
    </StudentSessionContext.Provider>
  );
};

export const useStudentSession = (): StudentSessionContextType => {
  const context = useContext(StudentSessionContext);
  if (!context) {
    throw new Error('useStudentSession debe utilizarse dentro de un <StudentSessionProvider>.');
  }
  return context;
};
