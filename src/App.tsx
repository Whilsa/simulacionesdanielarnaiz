/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { User, RawMaterialAnnouncement } from './types.js';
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
import { ArrowLeft, Landmark } from 'lucide-react';
import { StudentSessionProvider } from './context/StudentSessionContext.js';
import { authFetch } from './lib/authHeaders.js';
import { clearLoanScheduleCache } from './lib/loanSchedule.js';
import { clearOrderNegotiationHistoryCache } from './lib/orderNegotiationHistory.js';
import { clearStudentModuleCache } from './lib/studentModuleData.js';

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
  } | null>(null);

  const currentUserRef = useRef<User | null>(currentUser);
  currentUserRef.current = currentUser;
  const restoredBootstrapUserRef = useRef<string | null>(null);
  const prevActiveModuleRef = useRef<string>('hub');

  const isStudentAccount = (u: Partial<User> | null | undefined): boolean => {
    if (!u) return false;
    return u.role === 'student' && String(u.username || '').toLowerCase() !== 'pupdaniel' && u.id !== 'profesor-1';
  };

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
          fetch('/api/student/hub-bootstrap', {
            headers: {
              'Authorization': `Bearer ${parsed.sessionToken}`,
              'x-session-token': parsed.sessionToken
            }
          })
            .then(async res => {
              if (res.status === 401 || res.status === 403 || res.status === 404) {
                localStorage.removeItem('bes_sim_user');
                setCurrentUser(null);
                setHubBootstrap(null);
                setPendingPriceAlertAnn(null);
                setShowPriceAlertModal(false);
                return null;
              }
              return (res.ok && res.headers.get('content-type')?.includes('application/json'))
                ? res.json()
                : { _fallback: true };
            })
            .then(data => {
              if (!data) return;
              if (data._fallback || !data.success || !data.user) {
                setCurrentUser(parsed);
                return;
              }
              const mergedUser: User = { ...data.user, sessionToken: parsed.sessionToken };
              restoredBootstrapUserRef.current = mergedUser.id;
              try {
                localStorage.setItem('bes_sim_user', JSON.stringify(mergedUser));
              } catch (e) {
                console.warn('Storage unavailable', e);
              }
              setCurrentUser(mergedUser);
              setHubBootstrap({
                userId: mergedUser.id,
                marketGate: data.marketGate || null,
                pendingPriceAlerts: Array.isArray(data.pendingPriceAlerts) ? data.pendingPriceAlerts : []
              });
              applyPendingPriceAlerts(mergedUser, data.pendingPriceAlerts);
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
  }, [applyPendingPriceAlerts]);

  // Listen for unauthorized session expiration / invalidation events
  useEffect(() => {
    const handleUnauthorized = () => {
      console.warn('[Session Auth] Sesión no autorizada o token inválido. Redirigiendo al formulario de inicio de sesión.');
      clearLoanScheduleCache();
      clearOrderNegotiationHistoryCache();
      clearStudentModuleCache();
      localStorage.removeItem('bes_sim_user');
      restoredBootstrapUserRef.current = null;
      prevActiveModuleRef.current = 'hub';
      setCurrentUser(null);
      setHubBootstrap(null);
      setPendingPriceAlertAnn(null);
      setShowPriceAlertModal(false);
    };
    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized);
  }, []);

  // Load lightweight Hub bootstrap (balance, marketGate, active price alerts) on student login / return to Hub
  useEffect(() => {
    const prevModule = prevActiveModuleRef.current;
    prevActiveModuleRef.current = activeModule;

    if (!currentUser || !isStudentAccount(currentUser)) {
      restoredBootstrapUserRef.current = null;
      setPendingPriceAlertAnn(null);
      setShowPriceAlertModal(false);
      setHubBootstrap(null);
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

    let cancelled = false;
    const targetUserId = currentUser.id;
    const sessionToken = currentUser.sessionToken;

    const loadHubBootstrap = async () => {
      try {
        const res = await authFetch('/api/student/hub-bootstrap', {}, sessionToken);
        if (cancelled || currentUserRef.current?.id !== targetUserId) return;
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          window.dispatchEvent(new CustomEvent('auth:unauthorized'));
          return;
        }
        if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return;
        const data = await res.json();
        if (cancelled || currentUserRef.current?.id !== targetUserId) return;
        if (data && data.success && data.user) {
          const mergedUser: User = { ...data.user, sessionToken };
          setCurrentUser((prev) => {
            if (!prev || prev.id !== mergedUser.id) return prev;
            const updated = { ...prev, ...data.user, sessionToken: prev.sessionToken };
            try {
              localStorage.setItem('bes_sim_user', JSON.stringify(updated));
            } catch (e) {
              console.warn('Storage unavailable', e);
            }
            return updated;
          });
          setHubBootstrap({
            userId: mergedUser.id,
            marketGate: data.marketGate || null,
            pendingPriceAlerts: Array.isArray(data.pendingPriceAlerts) ? data.pendingPriceAlerts : []
          });
          applyPendingPriceAlerts(mergedUser, data.pendingPriceAlerts);
        }
      } catch (err) {
        console.error('Error cargando hub-bootstrap del alumno:', err);
      }
    };

    loadHubBootstrap();

    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, currentUser?.role, currentUser?.username, activeModule, applyPendingPriceAlerts]);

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
    clearStudentModuleCache();
    restoredBootstrapUserRef.current = null;
    prevActiveModuleRef.current = 'hub';
    setHubBootstrap(null);
    setPendingPriceAlertAnn(null);
    setShowPriceAlertModal(false);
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
    clearStudentModuleCache();
    restoredBootstrapUserRef.current = null;
    prevActiveModuleRef.current = 'hub';
    setCurrentUser(null);
    setHubBootstrap(null);
    setPendingPriceAlertAnn(null);
    setShowPriceAlertModal(false);
    setActiveModule('hub');
    try {
      localStorage.removeItem('bes_sim_user');
    } catch (e) {
      console.warn('Storage unavailable', e);
    }
  }, []);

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
    </StudentSessionProvider>
  );
}
