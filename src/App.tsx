/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { User, RawMaterialAnnouncement, TeacherPopupStudentItem } from './types.js';
import LoginForm from './components/LoginForm.js';
import TeacherDashboard from './components/TeacherDashboard.js';
import StudentDashboard from './components/StudentDashboard.js';
import MainHub, { HubMarketGate } from './components/MainHub.js';
import RealEstatePortal from './components/RealEstatePortal.js';
import CompanyDashboard from './components/CompanyDashboard.js';
import MachineryPortal from './components/MachineryPortal.js';
import JobForumPortal from './components/JobForumPortal.js';
import TelecomPortal from './components/TelecomPortal.js';
import OfficeStorePortal from './components/OfficeStorePortal.js';
import VehicleDealershipPortal from './components/VehicleDealershipPortal.js';
import RawMaterialsPortal from './components/RawMaterialsPortal.js';
import CourtPortal from './components/CourtPortal.js';
import PriceAlertModal from './components/PriceAlertModal.js';
import TeacherPopupModal from './components/TeacherPopupModal.js';
import { ArrowLeft, Landmark } from 'lucide-react';
import { StudentSessionProvider } from './context/StudentSessionContext.js';
import { authFetch } from './lib/authHeaders.js';
import { clearLoanScheduleCache } from './lib/loanSchedule.js';
import { clearOrderNegotiationHistoryCache } from './lib/orderNegotiationHistory.js';
import { clearCourtAttachmentsCache } from './lib/courtAttachmentsCache.js';
import {
  clearStudentModuleCache,
  getCachedModuleEntry,
  setCachedModuleData,
  MARKET_SHARED_PERSISTENT_TTL_MS
} from './lib/studentModuleData.js';
import {
  MarketGateCacheEntry,
  HubBootstrapSessionSnapshot,
  readValidMarketGateCache,
  writePositiveMarketGateCache,
  clearMarketGateCacheForUser,
  buildMarketGateCacheHeaders,
  shouldReuseHubBootstrapOnReturn
} from './lib/marketGateCache.js';

export default function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [activeModule, setActiveModule] = useState<'hub' | 'bank' | 'real_estate' | 'machinery' | 'jobs' | 'company' | 'electricity' | 'telecom' | 'office_store' | 'vehicles' | 'raw_materials' | 'court'>('hub');
  const [rawMaterialsTab, setRawMaterialsTab] = useState<'catalogo' | 'mensajeria' | 'facturacion'>('catalogo');
  const [teacherBankTab, setTeacherBankTab] = useState<'students' | 'assets' | 'transfers' | 'loans' | 'logs' | 'reset' | 'raw_materials' | 'verification' | 'screwdriver_listings'>('students');

  // Price Alert Popup State & Lightweight Hub Bootstrap for Student
  const [pendingPriceAlertAnn, setPendingPriceAlertAnn] = useState<RawMaterialAnnouncement | null>(null);
  const [showPriceAlertModal, setShowPriceAlertModal] = useState(false);
  const [hubBootstrap, setHubBootstrap] = useState<{
    userId: string;
    marketGate: HubMarketGate | null;
    pendingPriceAlerts: RawMaterialAnnouncement[];
    pendingTeacherPopups: TeacherPopupStudentItem[];
  } | null>(null);

  // Teacher Popups Queue State & Refs (strictly isolated from L3 PriceAlertModal)
  const [pendingTeacherPopups, setPendingTeacherPopups] = useState<TeacherPopupStudentItem[]>([]);
  const [activeTeacherPopup, setActiveTeacherPopup] = useState<TeacherPopupStudentItem | null>(null);
  const [isAckingTeacherPopup, setIsAckingTeacherPopup] = useState(false);
  const [isHubInnerModalOpen, setIsHubInnerModalOpen] = useState(false);
  const [priceAlertPendingSync, setPriceAlertPendingSync] = useState(false);

  const currentUserRef = useRef<User | null>(currentUser);
  currentUserRef.current = currentUser;
  const hubBootstrapRef = useRef<{
    userId: string;
    marketGate: HubMarketGate | null;
    pendingPriceAlerts: RawMaterialAnnouncement[];
    pendingTeacherPopups: TeacherPopupStudentItem[];
  } | null>(hubBootstrap);
  hubBootstrapRef.current = hubBootstrap;
  const hubBootstrapSessionRef = useRef<HubBootstrapSessionSnapshot | null>(null);
  const restoredBootstrapUserRef = useRef<string | null>(null);
  const prevActiveModuleRef = useRef<string>('hub');

  const processedPopupKeysRef = useRef<Set<string>>(new Set());
  const inFlightSeenKeyRef = useRef<string | null>(null);
  const ackLockRef = useRef<boolean>(false);
  const priceAlertBlockingRef = useRef<boolean>(false);
  const sawPriceAlertOpenRef = useRef<boolean>(false);
  const activeModuleRef = useRef<string>(activeModule);
  activeModuleRef.current = activeModule;
  const showPriceAlertModalRef = useRef<boolean>(showPriceAlertModal);
  showPriceAlertModalRef.current = showPriceAlertModal;
  const isHubInnerModalOpenRef = useRef<boolean>(isHubInnerModalOpen);
  isHubInnerModalOpenRef.current = isHubInnerModalOpen;
  const activeTeacherPopupRef = useRef<TeacherPopupStudentItem | null>(activeTeacherPopup);
  activeTeacherPopupRef.current = activeTeacherPopup;

  const isStudentAccount = (u: Partial<User> | null | undefined): boolean => {
    if (!u) return false;
    return u.role === 'student' && String(u.username || '').toLowerCase() !== 'pupdaniel' && u.id !== 'profesor-1';
  };

  const getTeacherPopupKey = (popup: Pick<TeacherPopupStudentItem, 'id' | 'version'>): string =>
    `${popup.id}::${popup.version}`;

  const hasUnseenActivePriceAlert = useCallback((user: User, alerts?: RawMaterialAnnouncement[]): boolean => {
    if (!alerts || !Array.isArray(alerts)) return false;
    for (const ann of alerts) {
      if (ann.sellerId !== user.id || !ann.priceAlert || ann.priceAlert.active !== true) continue;
      const dismissedKey = `seen_price_alert_${user.id}_${ann.id}_${ann.priceAlert.timestamp}`;
      let seen = false;
      try {
        seen = localStorage.getItem(dismissedKey) === 'true';
      } catch {
        seen = false;
      }
      if (!seen) return true;
    }
    return false;
  }, []);

  const resetTeacherPopupState = useCallback(() => {
    processedPopupKeysRef.current.clear();
    inFlightSeenKeyRef.current = null;
    ackLockRef.current = false;
    priceAlertBlockingRef.current = false;
    sawPriceAlertOpenRef.current = false;
    setPriceAlertPendingSync(false);
    setPendingTeacherPopups([]);
    setActiveTeacherPopup(null);
    setIsAckingTeacherPopup(false);
    setIsHubInnerModalOpen(false);
  }, []);

  const enqueueTeacherPopups = useCallback((items?: TeacherPopupStudentItem[]) => {
    if (!Array.isArray(items) || items.length === 0) {
      setPendingTeacherPopups([]);
      return;
    }
    const filtered = items.filter((p) => {
      if (!p || !p.id || !Number.isInteger(p.version) || p.version < 1) return false;
      return !processedPopupKeysRef.current.has(`${p.id}::${p.version}`);
    });
    setPendingTeacherPopups(filtered);
  }, []);

  const handleHubInnerModalOpenChange = useCallback((isOpen: boolean) => {
    setIsHubInnerModalOpen((prev) => (prev === isOpen ? prev : isOpen));
  }, []);

  const applyPendingPriceAlerts = useCallback((user: User, alerts?: RawMaterialAnnouncement[]) => {
    if (!alerts || !Array.isArray(alerts)) {
      setPendingPriceAlertAnn(null);
      setShowPriceAlertModal(false);
      return;
    }

    const myAnnouncementsWithAlert = alerts.filter(
      (a: RawMaterialAnnouncement) =>
        a.sellerId === user.id &&
        a.priceAlert &&
        a.priceAlert.active === true
    );

    let selectedAnn: RawMaterialAnnouncement | null = null;
    for (const ann of myAnnouncementsWithAlert) {
      const dismissedKey = `seen_price_alert_${user.id}_${ann.id}_${ann.priceAlert!.timestamp}`;
      let seen = false;
      try {
        seen = localStorage.getItem(dismissedKey) === 'true';
      } catch {
        seen = false;
      }
      if (!seen) {
        selectedAnn = ann;
        break;
      }
    }

    if (selectedAnn) {
      setPendingPriceAlertAnn(selectedAnn);
      setShowPriceAlertModal(true);
    } else {
      setPendingPriceAlertAnn(null);
      setShowPriceAlertModal(false);
    }
  }, []);

  const resolveBootstrapMarketGate = useCallback(async (
    mergedUser: User,
    data: any,
    sentCachedEntry: MarketGateCacheEntry | null,
    sessionToken?: string | null
  ): Promise<{
    user: User;
    marketGate: HubMarketGate | null;
    pendingPriceAlerts: RawMaterialAnnouncement[];
    pendingTeacherPopups: TeacherPopupStudentItem[];
  }> => {
    const userLevel = Number(mergedUser.level || 1);
    const alerts = Array.isArray(data.pendingPriceAlerts) ? data.pendingPriceAlerts : [];
    const teacherPopups: TeacherPopupStudentItem[] = Array.isArray(data.pendingTeacherPopups) ? data.pendingTeacherPopups : [];

    if (data.marketGateCached === true) {
      const meta = data.marketGateCacheMeta;
      const freshLocal = sentCachedEntry || readValidMarketGateCache(mergedUser.id, userLevel);
      if (
        freshLocal &&
        meta &&
        freshLocal.userId === mergedUser.id &&
        Number(freshLocal.level) === userLevel &&
        Number(freshLocal.revision) === Number(meta.revision) &&
        Number(meta.level) === userLevel &&
        freshLocal.marketGate?.canAccessMarket === true
      ) {
        return {
          user: mergedUser,
          marketGate: freshLocal.marketGate,
          pendingPriceAlerts: alerts,
          pendingTeacherPopups: teacherPopups
        };
      }

      // Local cache missing/mismatched despite server cache hint: clear and fetch once without cache headers
      clearMarketGateCacheForUser(mergedUser.id);
      if (sessionToken) {
        const retryRes = await fetch('/api/student/hub-bootstrap', {
          headers: {
            'Authorization': `Bearer ${sessionToken}`,
            'x-session-token': sessionToken
          }
        });
        if (retryRes.ok && retryRes.headers.get('content-type')?.includes('application/json')) {
          const retryData = await retryRes.json();
          if (retryData && retryData.success && retryData.user) {
            const retryUser: User = { ...retryData.user, sessionToken };
            const retryAlerts = Array.isArray(retryData.pendingPriceAlerts) ? retryData.pendingPriceAlerts : [];
            const retryTeacherPopups: TeacherPopupStudentItem[] = Array.isArray(retryData.pendingTeacherPopups) ? retryData.pendingTeacherPopups : [];
            const retryGate: HubMarketGate | null = retryData.marketGate || null;
            if (retryGate?.canAccessMarket === true && retryData.marketGateCacheMeta) {
              writePositiveMarketGateCache({
                userId: retryUser.id,
                level: Number(retryUser.level || 1),
                marketGate: retryGate,
                serverInstanceId: retryData.marketGateCacheMeta.serverInstanceId,
                revision: retryData.marketGateCacheMeta.revision
              });
            } else if (retryGate && retryGate.canAccessMarket !== true) {
              clearMarketGateCacheForUser(retryUser.id);
            }
            return {
              user: retryUser,
              marketGate: retryGate,
              pendingPriceAlerts: retryAlerts,
              pendingTeacherPopups: retryTeacherPopups
            };
          }
        }
      }
      return {
        user: mergedUser,
        marketGate: null,
        pendingPriceAlerts: alerts,
        pendingTeacherPopups: teacherPopups
      };
    }

    const serverGate: HubMarketGate | null = data.marketGate || null;
    if (serverGate?.canAccessMarket === true && data.marketGateCacheMeta) {
      writePositiveMarketGateCache({
        userId: mergedUser.id,
        level: userLevel,
        marketGate: serverGate,
        serverInstanceId: data.marketGateCacheMeta.serverInstanceId,
        revision: data.marketGateCacheMeta.revision
      });
    } else if (serverGate && serverGate.canAccessMarket !== true) {
      clearMarketGateCacheForUser(mergedUser.id);
    }

    return {
      user: mergedUser,
      marketGate: serverGate,
      pendingPriceAlerts: alerts,
      pendingTeacherPopups: teacherPopups
    };
  }, []);

  const handleOpenDirectMessaging = () => {
    setRawMaterialsTab('mensajeria');
    setActiveModule('raw_materials');
  };

  const handleOpenTeacherBackups = () => {
    setTeacherBankTab('reset');
    setActiveModule('bank');
  };

  useEffect(() => {
    // Restore session from localStorage if available
    const savedUser = localStorage.getItem('bes_sim_user');
    if (savedUser) {
      try {
        const parsed = JSON.parse(savedUser);

        // Security requirement: Every user (student or teacher) MUST possess a valid cryptographically issued sessionToken
        if (!parsed.sessionToken) {
          console.warn('[Session Security] Sesión previa sin token HMAC detectada. Se requiere iniciar sesión con usuario y contraseña.');
          localStorage.removeItem('bes_sim_user');
          setCurrentUser(null);
          setIsInitializing(false);
          return;
        }

        if (isStudentAccount(parsed)) {
          const cachedGateEntry = readValidMarketGateCache(parsed.id, Number(parsed.level || 1));
          fetch('/api/student/hub-bootstrap', {
            headers: {
              'Authorization': `Bearer ${parsed.sessionToken}`,
              'x-session-token': parsed.sessionToken,
              ...buildMarketGateCacheHeaders(cachedGateEntry)
            }
          })
            .then(async res => {
              if (res.status === 401 || res.status === 403 || res.status === 404) {
                clearMarketGateCacheForUser(parsed.id);
                localStorage.removeItem('bes_sim_user');
                setCurrentUser(null);
                setHubBootstrap(null);
                setPendingPriceAlertAnn(null);
                setShowPriceAlertModal(false);
                resetTeacherPopupState();
                return null;
              }
              return (res.ok && res.headers.get('content-type')?.includes('application/json'))
                ? res.json()
                : { _fallback: true };
            })
            .then(async data => {
              if (!data) return;
              if (data._fallback || !data.success || !data.user) {
                setCurrentUser(parsed);
                return;
              }
              const initialMergedUser: User = { ...data.user, sessionToken: parsed.sessionToken };
              const resolved = await resolveBootstrapMarketGate(initialMergedUser, data, cachedGateEntry, parsed.sessionToken);
              const mergedUser = resolved.user;
              const willOpenL3Alert = hasUnseenActivePriceAlert(mergedUser, resolved.pendingPriceAlerts);
              priceAlertBlockingRef.current = willOpenL3Alert;
              setPriceAlertPendingSync(willOpenL3Alert);
              restoredBootstrapUserRef.current = mergedUser.id;
              hubBootstrapSessionRef.current = {
                userId: mergedUser.id,
                level: Number(mergedUser.level || 1),
                fetchedAt: Date.now(),
                hasValidGate: Boolean(resolved.marketGate)
              };
              try {
                localStorage.setItem('bes_sim_user', JSON.stringify(mergedUser));
              } catch (e) {
                console.warn('Storage unavailable', e);
              }
              setCurrentUser(mergedUser);
              setHubBootstrap({
                userId: mergedUser.id,
                marketGate: resolved.marketGate,
                pendingPriceAlerts: resolved.pendingPriceAlerts,
                pendingTeacherPopups: resolved.pendingTeacherPopups
              });
              applyPendingPriceAlerts(mergedUser, resolved.pendingPriceAlerts);
              enqueueTeacherPopups(resolved.pendingTeacherPopups);
            })
            .catch(() => {
              setCurrentUser(parsed);
            });
        } else {
          fetch('/api/users', {
            headers: {
              'Authorization': `Bearer ${parsed.sessionToken}`,
              'x-session-token': parsed.sessionToken
            }
          })
            .then(async res => {
              if (res.status === 401 || res.status === 403) {
                localStorage.removeItem('bes_sim_user');
                setCurrentUser(null);
                return null;
              }
              return (res.ok && res.headers.get('content-type')?.includes('application/json')) ? res.json() : { _fallback: true };
            })
            .then(data => {
              if (!data) return;
              if (data._fallback) {
                setCurrentUser(parsed);
                return;
              }
              if (data && Array.isArray(data.users)) {
                const exists = data.users.some((u: User) => u.id === parsed.id || u.username?.toLowerCase() === parsed.username?.toLowerCase());
                if (exists) {
                  const freshUser = data.users.find((u: User) => u.id === parsed.id || u.username?.toLowerCase() === parsed.username?.toLowerCase());
                  const mergedUser = freshUser ? { ...freshUser, sessionToken: parsed.sessionToken } : parsed;
                  setCurrentUser(mergedUser);
                } else {
                  console.warn('Session user no longer exists on server, clearing session');
                  localStorage.removeItem('bes_sim_user');
                  setCurrentUser(null);
                }
              } else {
                setCurrentUser(parsed);
              }
            })
            .catch(() => {
              setCurrentUser(parsed);
            });
        }
      } catch (e) {
        console.error('Failed to restore user session', e);
        localStorage.removeItem('bes_sim_user');
      }
    }
    setIsInitializing(false);
  }, [applyPendingPriceAlerts, enqueueTeacherPopups, hasUnseenActivePriceAlert, resetTeacherPopupState, resolveBootstrapMarketGate]);

  // Listen for unauthorized session expiration / invalidation events
  useEffect(() => {
    const handleUnauthorized = () => {
      console.warn('[Session Auth] Sesión no autorizada o token inválido. Redirigiendo al formulario de inicio de sesión.');
      clearLoanScheduleCache();
      clearOrderNegotiationHistoryCache();
      clearStudentModuleCache();
      localStorage.removeItem('bes_sim_user');
      restoredBootstrapUserRef.current = null;
      hubBootstrapSessionRef.current = null;
      prevActiveModuleRef.current = 'hub';
      setCurrentUser(null);
      setHubBootstrap(null);
      setPendingPriceAlertAnn(null);
      setShowPriceAlertModal(false);
      resetTeacherPopupState();
    };
    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized);
  }, [resetTeacherPopupState]);

  // Load lightweight Hub bootstrap (balance, marketGate, active price alerts) on student login / return to Hub
  useEffect(() => {
    const prevModule = prevActiveModuleRef.current;
    prevActiveModuleRef.current = activeModule;

    if (!currentUser || !isStudentAccount(currentUser)) {
      restoredBootstrapUserRef.current = null;
      hubBootstrapSessionRef.current = null;
      setPendingPriceAlertAnn(null);
      setShowPriceAlertModal(false);
      setHubBootstrap(null);
      resetTeacherPopupState();
      return;
    }

    if (activeModule !== 'hub') {
      return;
    }

    if (restoredBootstrapUserRef.current === currentUser.id && prevModule === 'hub') {
      restoredBootstrapUserRef.current = null;
      return;
    }
    restoredBootstrapUserRef.current = null;

    const targetUserLevel = Number(currentUser.level || 1);
    const canReuseInMemoryHubBootstrap = shouldReuseHubBootstrapOnReturn({
      prevModule,
      userId: currentUser.id,
      userLevel: targetUserLevel,
      sessionSnapshot: hubBootstrapSessionRef.current,
      currentBootstrap: hubBootstrapRef.current
    });

    if (canReuseInMemoryHubBootstrap) {
      return;
    }

    let cancelled = false;
    const targetUserId = currentUser.id;
    const sessionToken = currentUser.sessionToken;

    const loadHubBootstrap = async () => {
      try {
        const cachedGateEntry = readValidMarketGateCache(targetUserId, targetUserLevel);
        const res = await authFetch(
          '/api/student/hub-bootstrap',
          {
            headers: buildMarketGateCacheHeaders(cachedGateEntry)
          },
          sessionToken
        );
        if (cancelled || currentUserRef.current?.id !== targetUserId) return;
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          clearMarketGateCacheForUser(targetUserId);
          window.dispatchEvent(new CustomEvent('auth:unauthorized'));
          return;
        }
        if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return;
        const data = await res.json();
        if (cancelled || currentUserRef.current?.id !== targetUserId) return;
        if (data && data.success && data.user) {
          const initialMergedUser: User = { ...data.user, sessionToken };
          const resolved = await resolveBootstrapMarketGate(initialMergedUser, data, cachedGateEntry, sessionToken);
          if (cancelled || currentUserRef.current?.id !== targetUserId) return;
          const mergedUser = resolved.user;
          const willOpenL3Alert = hasUnseenActivePriceAlert(mergedUser, resolved.pendingPriceAlerts);
          priceAlertBlockingRef.current = willOpenL3Alert;
          setPriceAlertPendingSync(willOpenL3Alert);
          setCurrentUser((prev) => {
            if (!prev || prev.id !== mergedUser.id) return prev;
            const updated = { ...prev, ...mergedUser, sessionToken: prev.sessionToken };
            try {
              localStorage.setItem('bes_sim_user', JSON.stringify(updated));
            } catch (e) {
              console.warn('Storage unavailable', e);
            }
            return updated;
          });
          hubBootstrapSessionRef.current = {
            userId: mergedUser.id,
            level: Number(mergedUser.level || 1),
            fetchedAt: Date.now(),
            hasValidGate: Boolean(resolved.marketGate)
          };
          setHubBootstrap({
            userId: mergedUser.id,
            marketGate: resolved.marketGate,
            pendingPriceAlerts: resolved.pendingPriceAlerts,
            pendingTeacherPopups: resolved.pendingTeacherPopups
          });
          applyPendingPriceAlerts(mergedUser, resolved.pendingPriceAlerts);
          enqueueTeacherPopups(resolved.pendingTeacherPopups);
        }
      } catch (err) {
        console.error('Error cargando hub-bootstrap del alumno:', err);
      }
    };

    loadHubBootstrap();

    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, currentUser?.role, currentUser?.username, currentUser?.level, activeModule, applyPendingPriceAlerts, enqueueTeacherPopups, hasUnseenActivePriceAlert, resetTeacherPopupState, resolveBootstrapMarketGate]);

  // Release synchronous L3 blocking lock only after PriceAlertModal has actually opened and closed
  useEffect(() => {
    if (showPriceAlertModal) {
      sawPriceAlertOpenRef.current = true;
      priceAlertBlockingRef.current = true;
      setPriceAlertPendingSync(true);
    } else if (sawPriceAlertOpenRef.current) {
      sawPriceAlertOpenRef.current = false;
      priceAlertBlockingRef.current = false;
      setPriceAlertPendingSync(false);
    }
  }, [showPriceAlertModal]);

  // Sequential Teacher Popup evaluation (strictly gated by Hub visibility, L3 priority, and MainHub inner modals)
  useEffect(() => {
    if (!currentUser || !isStudentAccount(currentUser)) return;
    if (activeModule !== 'hub') return;
    if (showPriceAlertModal || priceAlertPendingSync || priceAlertBlockingRef.current) return;
    if (isHubInnerModalOpen) return;
    if (activeTeacherPopup !== null) return;
    if (!hubBootstrap || hubBootstrap.userId !== currentUser.id) return;
    if (pendingTeacherPopups.length === 0) return;

    const nextPopup = pendingTeacherPopups[0];
    const key = getTeacherPopupKey(nextPopup);
    if (processedPopupKeysRef.current.has(key)) {
      setPendingTeacherPopups((prev) => prev.filter((p) => getTeacherPopupKey(p) !== key));
      return;
    }
    if (inFlightSeenKeyRef.current !== null) return;

    const targetUserId = currentUser.id;
    const sessionToken = currentUser.sessionToken;
    inFlightSeenKeyRef.current = key;

    const registerSeen = async () => {
      try {
        const res = await authFetch(
          `/api/student/popups/${encodeURIComponent(nextPopup.id)}/seen`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ version: nextPopup.version })
          },
          sessionToken
        );

        // Ignore stale responses if the user changed while the request was in flight
        if (currentUserRef.current?.id !== targetUserId || currentUserRef.current?.sessionToken !== sessionToken) {
          return;
        }

        processedPopupKeysRef.current.add(key);

        if (!res.ok) {
          setPendingTeacherPopups((prev) => prev.filter((p) => getTeacherPopupKey(p) !== key));
          return;
        }

        const data = await res.json().catch(() => null);
        if (currentUserRef.current?.id !== targetUserId || currentUserRef.current?.sessionToken !== sessionToken) {
          return;
        }

        const canDisplayNow =
          Boolean(data && data.eligible === true && data.alreadySeen === false) &&
          activeModuleRef.current === 'hub' &&
          !showPriceAlertModalRef.current &&
          !priceAlertBlockingRef.current &&
          !isHubInnerModalOpenRef.current &&
          activeTeacherPopupRef.current === null;

        if (canDisplayNow) {
          setActiveTeacherPopup(nextPopup);
        } else {
          setPendingTeacherPopups((prev) => prev.filter((p) => getTeacherPopupKey(p) !== key));
        }
      } catch (err) {
        if (currentUserRef.current?.id !== targetUserId) return;
        console.warn('[TeacherPopup] Error al registrar visualización (no bloqueante):', err);
        processedPopupKeysRef.current.add(key);
        setPendingTeacherPopups((prev) => prev.filter((p) => getTeacherPopupKey(p) !== key));
      } finally {
        if (inFlightSeenKeyRef.current === key) {
          inFlightSeenKeyRef.current = null;
        }
      }
    };

    void registerSeen();
  }, [
    currentUser,
    activeModule,
    showPriceAlertModal,
    priceAlertPendingSync,
    isHubInnerModalOpen,
    activeTeacherPopup,
    hubBootstrap,
    pendingTeacherPopups
  ]);

  const handleAckTeacherPopup = useCallback(async () => {
    const popup = activeTeacherPopupRef.current;
    const user = currentUserRef.current;
    if (!popup || !user || ackLockRef.current) return;

    const targetUserId = user.id;
    const sessionToken = user.sessionToken;
    const key = getTeacherPopupKey(popup);
    ackLockRef.current = true;
    setIsAckingTeacherPopup(true);

    try {
      await authFetch(
        `/api/student/popups/${encodeURIComponent(popup.id)}/ack`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ version: popup.version })
        },
        sessionToken
      );
    } catch (err) {
      console.warn('[TeacherPopup] Error al confirmar lectura (no bloqueante):', err);
    } finally {
      if (currentUserRef.current?.id === targetUserId) {
        processedPopupKeysRef.current.add(key);
        setActiveTeacherPopup(null);
        setPendingTeacherPopups((prev) => prev.filter((p) => getTeacherPopupKey(p) !== key));
      }
      ackLockRef.current = false;
      setIsAckingTeacherPopup(false);
    }
  }, []);

  const handleDismissPriceAlert = () => {
    if (pendingPriceAlertAnn && pendingPriceAlertAnn.priceAlert && currentUser) {
      const dismissedKey = `seen_price_alert_${currentUser.id}_${pendingPriceAlertAnn.id}_${pendingPriceAlertAnn.priceAlert.timestamp}`;
      try {
        localStorage.setItem(dismissedKey, 'true');
      } catch (e) {
        console.warn('Storage unavailable', e);
      }
    }
    setShowPriceAlertModal(false);
  };

  const handleGoToMarketPriceAlert = () => {
    if (pendingPriceAlertAnn && pendingPriceAlertAnn.priceAlert && currentUser) {
      const dismissedKey = `seen_price_alert_${currentUser.id}_${pendingPriceAlertAnn.id}_${pendingPriceAlertAnn.priceAlert.timestamp}`;
      try {
        localStorage.setItem(dismissedKey, 'true');
      } catch (e) {
        console.warn('Storage unavailable', e);
      }
    }
    setShowPriceAlertModal(false);
    setRawMaterialsTab('catalogo');
    setActiveModule('raw_materials');
  };

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [activeModule]);

  const handleLoginSuccess = (user: User) => {
    clearLoanScheduleCache();
    clearOrderNegotiationHistoryCache();
    clearCourtAttachmentsCache();
    clearStudentModuleCache();
    restoredBootstrapUserRef.current = null;
    hubBootstrapSessionRef.current = null;
    prevActiveModuleRef.current = 'hub';
    setHubBootstrap(null);
    setPendingPriceAlertAnn(null);
    setShowPriceAlertModal(false);
    resetTeacherPopupState();
    setCurrentUser(user);
    setActiveModule('hub');
    try {
      localStorage.setItem('bes_sim_user', JSON.stringify(user));
    } catch (e) {
      console.warn('Storage unavailable', e);
    }
  };

  const handleLogout = useCallback(() => {
    clearLoanScheduleCache();
    clearOrderNegotiationHistoryCache();
    clearCourtAttachmentsCache();
    clearStudentModuleCache();
    restoredBootstrapUserRef.current = null;
    hubBootstrapSessionRef.current = null;
    prevActiveModuleRef.current = 'hub';
    setCurrentUser(null);
    setHubBootstrap(null);
    setPendingPriceAlertAnn(null);
    setShowPriceAlertModal(false);
    resetTeacherPopupState();
    setActiveModule('hub');
    try {
      localStorage.removeItem('bes_sim_user');
    } catch (e) {
      console.warn('Storage unavailable', e);
    }
  }, [resetTeacherPopupState]);

  const handleUserBalanceUpdated = useCallback((newBalance: number) => {
    if (typeof newBalance !== 'number' || !Number.isFinite(newBalance)) return;
    setCurrentUser((prev) => {
      if (!prev || prev.balance === newBalance) return prev;
      const updatedUser = { ...prev, balance: newBalance };
      try {
        localStorage.setItem('bes_sim_user', JSON.stringify(updatedUser));
      } catch (e) {
        console.warn('Storage unavailable', e);
      }
      return updatedUser;
    });
  }, []);

  const handleRefreshUser = useCallback(() => {
    const activeUser = currentUserRef.current;
    if (!activeUser || !activeUser.sessionToken) return;
    fetch('/api/users', {
      headers: {
        'Authorization': `Bearer ${activeUser.sessionToken}`,
        'x-session-token': activeUser.sessionToken
      }
    })
      .then(r => {
        if (r.status === 401 || r.status === 403) {
          window.dispatchEvent(new CustomEvent('auth:unauthorized'));
          return null;
        }
        return (r.ok && r.headers.get('content-type')?.includes('application/json')) ? r.json() : null;
      })
      .then(d => {
        if (d && d.users) {
          const u = d.users.find((x: User) => x.id === activeUser.id);
          if (u) {
            const merged = { ...u, sessionToken: activeUser.sessionToken };
            setCurrentUser(merged);
            try {
              localStorage.setItem('bes_sim_user', JSON.stringify(merged));
            } catch (e) {
              console.warn('Storage unavailable', e);
            }
          }
        }
      })
      .catch(() => {});
  }, []);

  const handleAnnouncementsUpdated = useCallback((items: RawMaterialAnnouncement[]) => {
    const activeUser = currentUserRef.current;
    if (!activeUser?.id || !Array.isArray(items)) return;
    setCachedModuleData('raw_materials', 'announcements', activeUser.id, items, {
      ttlMs: MARKET_SHARED_PERSISTENT_TTL_MS,
      persist: true,
      scope: { role: activeUser.role, level: activeUser.level }
    });
  }, []);

  if (isInitializing) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center font-sans">
        <div className="w-12 h-12 border-4 border-amber-500 border-t-transparent rounded-full animate-spin mb-4"></div>
        <p className="text-slate-500 text-sm font-semibold">Iniciando ContaLab...</p>
      </div>
    );
  }

  if (!currentUser) {
    return <LoginForm onLoginSuccess={handleLoginSuccess} />;
  }

  const renderActiveModule = () => {
    if (activeModule === 'bank') {
      if (currentUser.role === 'teacher') {
        return (
          <TeacherDashboard
            currentUser={currentUser}
            initialTab={teacherBankTab}
            onLogout={handleLogout}
            onBackToHub={() => setActiveModule('hub')}
          />
        );
      }
      return (
        <StudentDashboard
          currentUser={currentUser}
          onLogout={handleLogout}
          onBackToHub={() => setActiveModule('hub')}
        />
      );
    }

    if (activeModule === 'real_estate') {
      return (
        <RealEstatePortal
          currentUser={currentUser}
          onBackToHub={() => setActiveModule('hub')}
          onUserBalanceUpdated={handleUserBalanceUpdated}
        />
      );
    }

    if (activeModule === 'machinery') {
      return (
        <MachineryPortal
          currentUser={currentUser}
          onBackToHub={() => setActiveModule('hub')}
          onUserBalanceUpdated={handleUserBalanceUpdated}
        />
      );
    }

    if (activeModule === 'jobs') {
      return (
        <JobForumPortal
          currentUser={currentUser}
          onBackToHub={() => setActiveModule('hub')}
          onUserBalanceUpdated={handleUserBalanceUpdated}
        />
      );
    }

    if (activeModule === 'company') {
      return (
        <CompanyDashboard
          currentUser={currentUser}
          onBackToHub={() => setActiveModule('hub')}
          onGoToBank={() => setActiveModule('bank')}
          onUserBalanceUpdated={handleUserBalanceUpdated}
        />
      );
    }

    if (activeModule === 'electricity') {
      return (
        <CompanyDashboard
          currentUser={currentUser}
          initialTab="energia"
          onBackToHub={() => setActiveModule('hub')}
          onGoToBank={() => setActiveModule('bank')}
          onUserBalanceUpdated={handleUserBalanceUpdated}
        />
      );
    }

    if (activeModule === 'telecom') {
      return (
        <TelecomPortal
          currentUser={currentUser}
          onBackToHub={() => setActiveModule('hub')}
          onUserBalanceUpdated={handleUserBalanceUpdated}
        />
      );
    }

    if (activeModule === 'office_store') {
      return (
        <OfficeStorePortal
          currentUser={currentUser}
          onBackToHub={() => setActiveModule('hub')}
          onUserBalanceUpdated={handleUserBalanceUpdated}
        />
      );
    }

    if (activeModule === 'vehicles') {
      return (
        <VehicleDealershipPortal
          currentUser={currentUser}
          onBackToHub={() => setActiveModule('hub')}
          onUserBalanceUpdated={handleUserBalanceUpdated}
        />
      );
    }

    if (activeModule === 'raw_materials') {
      const cachedAnnouncementsEntry = currentUser?.id
        ? getCachedModuleEntry<RawMaterialAnnouncement[]>(
            'raw_materials',
            'announcements',
            currentUser.id,
            {
              ttlMs: MARKET_SHARED_PERSISTENT_TTL_MS,
              persist: true,
              scope: { role: currentUser.role, level: currentUser.level }
            }
          )
        : undefined;

      return (
        <div className="min-h-screen bg-slate-950 font-sans text-slate-100 flex flex-col">
          {/* Navigation Topbar */}
          <header className="bg-slate-900 border-b border-slate-800 sticky top-0 z-40 px-4 py-3 shadow-md">
            <div className="max-w-7xl mx-auto flex items-center justify-between">
              <button
                onClick={() => setActiveModule('hub')}
                className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs transition-colors border border-slate-700"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Volver al hub principal</span>
              </button>

              <div className="flex items-center gap-4">
                <div className="text-right hidden sm:block">
                  <div className="text-xs text-slate-400 font-medium">{currentUser.name}</div>
                  <div className="text-xs font-bold text-amber-400 font-mono">
                    {currentUser.balance.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
                  </div>
                </div>
                <button
                  onClick={() => setActiveModule('bank')}
                  className="px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 rounded-xl font-bold text-xs border border-amber-500/30 transition-colors flex items-center gap-1.5"
                >
                  <Landmark className="w-3.5 h-3.5" />
                  <span>Banca</span>
                </button>
              </div>
            </div>
          </header>

          <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
            <RawMaterialsPortal
              currentUser={currentUser}
              initialTab={rawMaterialsTab}
              onUserBalanceUpdated={handleUserBalanceUpdated}
              onRefreshUser={handleRefreshUser}
              initialAnnouncements={cachedAnnouncementsEntry?.data}
              initialAnnouncementsFetchedAt={cachedAnnouncementsEntry?.cachedAt}
              onAnnouncementsUpdated={handleAnnouncementsUpdated}
            />
          </main>
        </div>
      );
    }

    if (activeModule === 'court') {
      return (
        <CourtPortal
          currentUser={currentUser}
          onBackToHub={() => setActiveModule('hub')}
          onUserBalanceUpdated={handleUserBalanceUpdated}
        />
      );
    }

    // Default: Main Hub (3 Cards)
    return (
      <MainHub
        currentUser={currentUser}
        onSelectModule={(module) => {
          if (module === 'raw_materials') {
            setRawMaterialsTab('catalogo');
          } else if (module === 'bank') {
            setTeacherBankTab('students');
          }
          setActiveModule(module);
        }}
        onOpenDirectMessaging={handleOpenDirectMessaging}
        onOpenTeacherBackups={handleOpenTeacherBackups}
        onLogout={handleLogout}
        marketGate={hubBootstrap && currentUser && hubBootstrap.userId === currentUser.id ? hubBootstrap.marketGate : null}
        onModalOpenChange={handleHubInnerModalOpenChange}
      />
    );
  };

  return (
    <StudentSessionProvider currentUser={currentUser}>
      {renderActiveModule()}

      {/* Student Entry Modal for Market Demand / Price Warnings */}
      {showPriceAlertModal && pendingPriceAlertAnn && (
        <PriceAlertModal
          isOpen={showPriceAlertModal}
          announcement={pendingPriceAlertAnn}
          onClose={handleDismissPriceAlert}
          onGoToMarket={handleGoToMarketPriceAlert}
        />
      )}

      {/* Teacher Configurable Popups (only shown on Hub when no L3 alert or MainHub inner modal is active) */}
      {activeModule === 'hub' &&
        !showPriceAlertModal &&
        !priceAlertPendingSync &&
        !isHubInnerModalOpen &&
        activeTeacherPopup && (
          <TeacherPopupModal
            isOpen={true}
            popup={activeTeacherPopup}
            isConfirming={isAckingTeacherPopup}
            onConfirm={() => void handleAckTeacherPopup()}
          />
        )}
    </StudentSessionProvider>
  );
}
