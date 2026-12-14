/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { 
  Wrench, Building2, ShieldAlert, CheckCircle2, AlertCircle, ArrowLeft, 
  Coins, Zap, Users, Maximize2, Package, Clock, Check, Factory, ChevronRight, Info
} from 'lucide-react';
import { User, MachineryItem, MachineryLineOption, PropertyAcquisition, MachineryAcquisition, NaveFloorPlan } from '../types.js';
import { resolveImageUrl, SVG_FALLBACK } from '../lib/imageAssets.js';
import Footer from './Footer.js';
import { formatNumber } from '../lib/formatters.js';
import { useStudentSession } from '../context/StudentSessionContext.js';
import { authFetch } from '../lib/authHeaders.js';

interface MachineryPortalProps {
  currentUser: User;
  onBackToHub: () => void;
  onUserBalanceUpdated: (newBalance: number) => void;
}

let cachedMachineryCatalog: MachineryItem[] | null = null;
let inFlightMachineryCatalogPromise: Promise<MachineryItem[] | null> | null = null;

function isValidMachineryCatalog(value: unknown): value is MachineryItem[] {
  if (!Array.isArray(value) || value.length === 0) return false;
  return value.every((item) => {
    if (!item || typeof item !== 'object') return false;
    const candidate = item as MachineryItem;
    if (typeof candidate.id !== 'string' || candidate.id.trim().length === 0) return false;
    if (typeof candidate.title !== 'string' || candidate.title.trim().length === 0) return false;
    if (!Array.isArray(candidate.options) || candidate.options.length === 0) return false;
    return candidate.options.every(
      (opt) =>
        Boolean(opt) &&
        typeof opt === 'object' &&
        typeof opt.id === 'string' &&
        opt.id.trim().length > 0 &&
        typeof opt.basePrice === 'number' &&
        Number.isFinite(opt.basePrice)
    );
  });
}

function cloneMachineryCatalog(items: MachineryItem[]): MachineryItem[] {
  return items.map((item) => ({
    ...item,
    ...(Array.isArray(item.equipment) ? { equipment: [...item.equipment] } : {}),
    ...(Array.isArray(item.equipmentList) ? { equipmentList: [...item.equipmentList] } : {}),
    ...(Array.isArray(item.options)
      ? { options: item.options.map((opt) => ({ ...opt })) }
      : {})
  }));
}

function loadMachineryCatalogOnce(sessionToken?: string): Promise<MachineryItem[] | null> {
  if (cachedMachineryCatalog) {
    return Promise.resolve(cloneMachineryCatalog(cachedMachineryCatalog));
  }
  if (inFlightMachineryCatalogPromise) {
    return inFlightMachineryCatalogPromise.then((items) =>
      items ? cloneMachineryCatalog(items) : null
    );
  }

  const request = (async (): Promise<MachineryItem[] | null> => {
    const catRes = await authFetch('/api/machinery/catalog', {}, sessionToken);
    if (!catRes.ok) {
      return null;
    }
    const catData = await catRes.json();
    if (!catData || catData.success === false || !isValidMachineryCatalog(catData.catalog)) {
      return null;
    }
    const snapshot = cloneMachineryCatalog(catData.catalog);
    cachedMachineryCatalog = snapshot;
    return snapshot;
  })();

  inFlightMachineryCatalogPromise = request;
  const clearInFlight = () => {
    if (inFlightMachineryCatalogPromise === request) {
      inFlightMachineryCatalogPromise = null;
    }
  };
  request.then(clearInFlight, clearInFlight);

  return request.then((items) => (items ? cloneMachineryCatalog(items) : null));
}

export default function MachineryPortal({ currentUser, onBackToHub, onUserBalanceUpdated }: MachineryPortalProps) {
  const { sessionData, refreshSession } = useStudentSession();

  const [catalog, setCatalog] = useState<MachineryItem[]>(() =>
    cachedMachineryCatalog ? cloneMachineryCatalog(cachedMachineryCatalog) : []
  );
  const [studentAcquisitions, setStudentAcquisitions] = useState<PropertyAcquisition[]>([]);
  const [myMachinery, setMyMachinery] = useState<MachineryAcquisition[]>([]);
  const [floorPlans, setFloorPlans] = useState<NaveFloorPlan[]>([]);
  const [balance, setBalance] = useState<number>(currentUser.balance);
  const [loading, setLoading] = useState<boolean>(() => cachedMachineryCatalog === null);

  // Selected purchase configuration
  const [selectedMachinery, setSelectedMachinery] = useState<MachineryItem | null>(null);
  const [selectedOption, setSelectedOption] = useState<MachineryLineOption | null>(null);
  const [selectedNaveId, setSelectedNaveId] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'contado' | 'aplazado_pagares'>('contado');

  // Purchase Modal & Messages
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const onUserBalanceUpdatedRef = useRef(onUserBalanceUpdated);
  onUserBalanceUpdatedRef.current = onUserBalanceUpdated;
  const currentBalanceRef = useRef(currentUser.balance);
  currentBalanceRef.current = currentUser.balance;

  // Sincronización reactiva con StudentSessionContext
  useEffect(() => {
    if (sessionData) {
      if (sessionData.user?.balance !== undefined) {
        const nextBalance = Number(sessionData.user.balance);
        if (Number.isFinite(nextBalance)) {
          setBalance(nextBalance);
          if (nextBalance !== Number(currentBalanceRef.current)) {
            onUserBalanceUpdatedRef.current(nextBalance);
          }
        }
      }
      if (sessionData.company?.acquisitions) {
        setStudentAcquisitions(sessionData.company.acquisitions);
      }
      if (sessionData.company?.machinery) {
        setMyMachinery(sessionData.company.machinery);
      }
      if (sessionData.company?.floorPlans) {
        setFloorPlans(sessionData.company.floorPlans);
      }
    }
  }, [sessionData]);

  useEffect(() => {
    let cancelled = false;

    if (cachedMachineryCatalog) {
      setCatalog(cloneMachineryCatalog(cachedMachineryCatalog));
      setLoading(false);
      return;
    }

    const fetchCatalog = async () => {
      setLoading(true);
      try {
        const items = await loadMachineryCatalogOnce(currentUser.sessionToken);
        if (!cancelled && items) {
          setCatalog(items);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Error fetching machinery catalog:', err);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    fetchCatalog();

    return () => {
      cancelled = true;
    };
  }, []);

  // Filter industrial naves owned or rented by student
  const industrialNaves = studentAcquisitions.filter(a => {
    const pType = (a.propertyType || a.type || '').toLowerCase();
    const pTitle = (a.propertyTitle || a.title || '').toLowerCase();
    return pType === 'nave_industrial' || pType.includes('nave') || pType === 'industrial' || pTitle.includes('nave');
  });

  // Calculate detailed surface breakdown coherently with the nave floor plan
  const getNaveSurfaceBreakdown = (nave: PropertyAcquisition) => {
    const naveId = String(nave.id);
    const propId = String(nave.propertyId || '');
    const naveTitleLower = (nave.propertyTitle || nave.title || '').toLowerCase().trim();

    const installed = myMachinery.filter(m => {
      const instId = String(m.installedAtNaveId || m.installationNaveId || m.installedNaveId || m.propertyId || m.acquisitionId || '');
      if (instId && (instId === naveId || (propId && instId === propId))) return true;
      const mNaveTitle = (m.installationNaveTitle || m.installedAtNaveTitle || m.installedNaveTitle || m.naveInstaladaTitulo || '').toLowerCase().trim();
      if (mNaveTitle && naveTitleLower && (mNaveTitle === naveTitleLower || mNaveTitle.includes(naveTitleLower) || naveTitleLower.includes(mNaveTitle))) return true;
      return false;
    });

    const occupiedMachineryM2 = installed.reduce((sum, m) => {
      if (m.requiredSurfaceM2 && m.requiredSurfaceM2 > 0) return sum + Number(m.requiredSurfaceM2);
      const cat = catalog.find(c => c.id === m.machineryId);
      if (cat && cat.requiredSurfaceM2) return sum + Number(cat.requiredSurfaceM2);
      const title = (m.title || m.lineTitle || '').toLowerCase();
      const isMetal = m.category === 'metal_hierro' || title.includes('metal') || title.includes('hierro');
      return sum + (isMetal ? 240 : 180);
    }, 0);

    const totalNaveM2 = Number(nave.surfaceM2 || (nave as any).superficie_m2 || (nave as any).m2) || 1000;

    const floorPlan = floorPlans.find(p => 
      (p.acquisitionId && String(p.acquisitionId) === naveId) ||
      (p.propertyId && propId && String(p.propertyId) === propId) ||
      (p.propertyId && String(p.propertyId) === naveId) ||
      (p.propertyTitle && naveTitleLower && p.propertyTitle.toLowerCase().trim() === naveTitleLower)
    );

    let machineryZoneM2 = 0;
    let storageZoneM2 = 30;
    let adminZoneM2 = 0;
    let freeZoneM2 = 0;

    if (floorPlan) {
      machineryZoneM2 = Number(floorPlan.machineryZoneM2) || 0;
      storageZoneM2 = Number(floorPlan.storageZoneM2 ?? floorPlan.rawMaterialsStorageM2) || 30;
      adminZoneM2 = Number(floorPlan.adminZoneM2) || 0;
      freeZoneM2 = floorPlan.freeZoneM2 !== undefined 
        ? Number(floorPlan.freeZoneM2) 
        : Math.max(0, totalNaveM2 - (machineryZoneM2 + storageZoneM2 + adminZoneM2));
    } else {
      storageZoneM2 = 30;
      adminZoneM2 = 0;
      machineryZoneM2 = Math.max(occupiedMachineryM2, 0);
      freeZoneM2 = Math.max(0, totalNaveM2 - occupiedMachineryM2 - storageZoneM2 - adminZoneM2);
    }

    const freeInMachineryZone = Math.max(0, machineryZoneM2 - occupiedMachineryM2);
    const availableForMachineryM2 = freeInMachineryZone + freeZoneM2;

    return {
      totalNaveM2,
      installedCount: installed.length,
      installedMachinery: installed,
      occupiedMachineryM2,
      machineryZoneM2,
      freeInMachineryZone,
      storageZoneM2,
      adminZoneM2,
      freeZoneM2,
      availableForMachineryM2,
      hasFloorPlan: !!floorPlan,
      floorPlan
    };
  };

  const getNaveAvailableSurface = (nave: PropertyAcquisition) => {
    return getNaveSurfaceBreakdown(nave).availableForMachineryM2;
  };

  const handleOpenBuyModal = (machinery: MachineryItem, option: MachineryLineOption) => {
    setErrorMsg('');
    setSuccessMsg('');
    setSelectedMachinery(machinery);
    setSelectedOption(option);

    const requiredM2 = machinery.requiredSurfaceM2 || (machinery.category === 'metal_hierro' ? 240 : 180);

    // Auto-select first valid nave with enough available surface
    const validNave = industrialNaves.find(n => getNaveAvailableSurface(n) >= requiredM2);
    if (validNave) {
      setSelectedNaveId(validNave.id);
    } else if (industrialNaves.length > 0) {
      setSelectedNaveId(industrialNaves[0].id);
    } else {
      setSelectedNaveId('');
    }

    setShowConfirmModal(true);
  };

  const handleConfirmPurchase = async () => {
    if (!selectedMachinery || !selectedOption) return;
    setErrorMsg('');
    setSuccessMsg('');

    if (!selectedNaveId) {
      setErrorMsg('Debes seleccionar una nave industrial para poder realizar la instalación.');
      return;
    }

    const targetNave = studentAcquisitions.find(a => a.id === selectedNaveId);
    if (!targetNave) {
      setErrorMsg('El inmueble seleccionado no se ha encontrado en tus propiedades.');
      return;
    }

    const pType = (targetNave.propertyType || targetNave.type || '').toLowerCase();
    const pTitle = (targetNave.propertyTitle || targetNave.title || '').toLowerCase();
    const isIndustrialNave = pType === 'nave_industrial' || pType.includes('nave') || pType === 'industrial' || pTitle.includes('nave');

    if (!isIndustrialNave) {
      setErrorMsg('El inmueble seleccionado no es una nave industrial. La maquinaria solo puede instalarse en naves industriales.');
      return;
    }

    const breakdown = getNaveSurfaceBreakdown(targetNave);
    const requiredM2 = selectedMachinery.requiredSurfaceM2 || (selectedMachinery.category === 'metal_hierro' ? 240 : 180);

    if (breakdown.availableForMachineryM2 < requiredM2) {
      setErrorMsg(`Superficie insuficiente en "${targetNave.propertyTitle}": Dispone de ${breakdown.totalNaveM2} m² en total. La maquinaria ya instalada ocupa ${breakdown.occupiedMachineryM2} m² (${breakdown.installedCount} máquina(s)), el almacén ${breakdown.storageZoneM2} m² y administración ${breakdown.adminZoneM2} m². En el plano solo quedan ${breakdown.availableForMachineryM2} m² disponibles para maquinaria (${breakdown.freeInMachineryZone} m² libres en zona de maquinaria + ${breakdown.freeZoneM2} m² diáfanos). Esta nueva línea requiere ${requiredM2} m².`);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authFetch('/api/machinery/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: currentUser.id,
          machineryId: selectedMachinery.id,
          optionId: selectedOption.id,
          targetNaveId: selectedNaveId,
          paymentMethod
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Error al procesar la compra de maquinaria');
      }

      setSuccessMsg(data.message);
      if (data.updatedBalance !== undefined) {
        setBalance(data.updatedBalance);
        onUserBalanceUpdated(data.updatedBalance);
      }
      setShowConfirmModal(false);
      await refreshSession();
    } catch (err: any) {
      setErrorMsg(err.message || 'Error de conexión');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans text-slate-800">
      {/* Top Navigation Bar */}
      <header className="bg-slate-900 text-white sticky top-0 z-30 shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <button
              onClick={onBackToHub}
              className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl transition cursor-pointer border border-slate-700"
              title="Volver al menú principal"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-amber-500 to-amber-400 flex items-center justify-center text-slate-950 font-black shadow-inner">
                <Wrench className="w-5 h-5 text-slate-950" />
              </div>
              <div>
                <h1 className="text-base font-bold text-white tracking-tight">Portal de maquinaria industrial</h1>
                <p className="text-xs text-slate-400">Equipamiento técnico para la línea de fabricación de destornilladores</p>
              </div>
            </div>
          </div>

          <div className="flex items-center space-x-4">
            <div className="bg-slate-800/90 border border-slate-700 px-3.5 py-1.5 rounded-xl flex items-center space-x-2">
              <Coins className="w-4 h-4 text-amber-400" />
              <div className="text-right">
                <span className="text-[10px] text-slate-400 block font-medium leading-none">Saldo banco</span>
                <span className="text-sm font-extrabold text-amber-300 font-mono">
                  {formatNumber(balance)} €
                </span>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Main Body */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        
        {/* Banner Alert for Mandatory Industrial Nave Requirement */}
        <div className="mb-8 bg-gradient-to-r from-amber-900 via-amber-800 to-slate-900 text-white rounded-2xl p-6 shadow-md border border-amber-500/30">
          <div className="flex items-start space-x-4">
            <div className="p-3 bg-amber-500/20 rounded-xl text-amber-300 border border-amber-400/30 shrink-0">
              <Building2 className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-amber-200">
                  Requisito imprescindible de ubicación y espacio
                </h2>
                <span className="bg-amber-400 text-slate-950 text-[10px] font-black uppercase px-2 py-0.5 rounded-full">
                  Normativa técnica
                </span>
              </div>
              <p className="text-xs text-slate-200 leading-relaxed max-w-4xl">
                Para poder adquirir y montar cualquier línea de maquinaria es <strong>obligatorio disponer de una nave industrial</strong> (en propiedad o en alquiler) con la superficie mínima en m² requerida.
                Los locales comerciales y almacenes estándar <strong>no son válidos</strong> para la instalación de maquinaria de producción. Si no dispones de una nave apta, la orden de compra quedará bloqueada.
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-3 text-xs">
                {myMachinery.length > 0 ? (
                  <span className="bg-amber-950/80 px-3 py-1.5 rounded-lg text-amber-200 border border-amber-500/50 font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>Aviso de capacidad: Tu empresa ya dispone de <strong>{myMachinery.length} línea(s) de producción</strong> de maquinaria. Tenlo en cuenta antes de seguir comprando.</span>
                  </span>
                ) : (
                  <span className="bg-slate-800/80 px-3 py-1.5 rounded-lg text-amber-300 border border-slate-700/60 font-semibold flex items-center gap-2">
                    <Info className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>Planificación industrial: Si compras una nueva línea de producción, ten en cuenta su capacidad instalada antes de seguir comprando.</span>
                  </span>
                )}
                {industrialNaves.length === 0 && (
                  <span className="text-rose-300 font-bold bg-rose-900/60 px-2.5 py-1.5 rounded-lg border border-rose-500/40">
                    ⚠️ No posees naves industriales. Acude primero al portal inmobiliario.
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Turnkey & Assembly Official Conditions Box */}
        <div className="mb-8 bg-amber-50/90 border border-amber-200/90 rounded-2xl p-5 text-xs text-slate-800 shadow-xs">
          <div className="flex items-center gap-2 text-amber-900 font-extrabold text-sm mb-3">
            <Wrench className="w-4 h-4 text-amber-600" />
            <span>Condiciones oficiales de suministro y montaje de maquinaria</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-slate-700">
            <div className="bg-white p-3.5 rounded-xl border border-amber-200/70 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <strong className="text-slate-900 block font-bold text-xs mb-0.5">Precios llave en mano:</strong>
                Todos los precios indicados son <strong>llave en mano</strong>, e incluyen transportes, seguros y montaje completo.
              </div>
            </div>
            <div className="bg-white p-3.5 rounded-xl border border-amber-200/70 flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong className="text-slate-900 block font-bold text-xs mb-0.5">Plazo de montaje (8 horas reales):</strong>
                Se tardan exactamente <strong>8 horas reales</strong> en montar la maquinaria antes de estar operativa.
              </div>
            </div>
            <div className="bg-white p-3.5 rounded-xl border border-amber-200/70 flex items-start gap-2.5">
              <Zap className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <strong className="text-slate-900 block font-bold text-xs mb-0.5">Suministro eléctrico requerido:</strong>
                Puedes comprar la máquina, pero el montaje <strong>no empezará</strong> hasta haber contratado la luz y potencia necesaria.
              </div>
            </div>
          </div>
        </div>

        {/* Action Status Feedback Messages */}
        {errorMsg && (
          <div className="mb-6 bg-rose-50 border-l-4 border-rose-500 p-4 rounded-r-xl text-xs font-semibold text-rose-800 flex items-center justify-between shadow-xs">
            <div className="flex items-center space-x-2">
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button onClick={() => setErrorMsg('')} className="p-1 text-rose-500 hover:text-rose-700">✕</button>
          </div>
        )}

        {successMsg && (
          <div className="mb-6 bg-emerald-50 border-l-4 border-emerald-500 p-4 rounded-r-xl text-xs font-semibold text-emerald-800 flex items-center justify-between shadow-xs">
            <div className="flex items-center space-x-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
            <button onClick={() => setSuccessMsg('')} className="p-1 text-emerald-500 hover:text-emerald-700">✕</button>
          </div>
        )}

        {/* Existing Purchased Machinery List */}
        {myMachinery.length > 0 && (
          <div className="mb-10 bg-white rounded-2xl border border-slate-200 p-6 shadow-xs">
            <div className="flex items-center justify-between mb-4 border-b border-slate-100 pb-3">
              <div className="flex items-center space-x-2">
                <Factory className="w-5 h-5 text-amber-600" />
                <h3 className="font-bold text-slate-900 text-base">Maquinaria adquirida por tu empresa</h3>
              </div>
              <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200">
                {myMachinery.length} línea(s) instalada(s)
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {myMachinery.map(item => {
                const isAssembly = item.status === 'montaje';
                return (
                  <div key={item.id} className="bg-slate-50 rounded-xl p-4 border border-slate-200 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div>
                          <h4 className="font-bold text-slate-900 text-sm">{item.title}</h4>
                          <p className="text-xs text-amber-800 font-semibold">{item.optionTitle}</p>
                        </div>
                        <span className={`text-[10px] uppercase font-extrabold px-2.5 py-1 rounded-full ${
                          isAssembly 
                            ? 'bg-amber-100 text-amber-800 border border-amber-300 animate-pulse' 
                            : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                        }`}>
                          {isAssembly ? 'En montaje (8 horas)' : 'Operativa'}
                        </span>
                      </div>

                      <div className="text-xs text-slate-600 space-y-1 my-3 bg-white p-2.5 rounded-lg border border-slate-200/80">
                        <p>📍 <strong>Ubicación:</strong> {item.installationNaveTitle} ({item.installationSurfaceM2} m²)</p>
                        <p>⚡ <strong>Capacidad de producción:</strong> {item.productionCapacityUnitsPerHour} unidades / hora</p>
                        <p>💶 <strong>Inversión total:</strong> {formatNumber(item.totalPrice)} € (Forma de pago: {item.paymentMethod === 'contado' ? 'Contado' : 'Aplazada en 24 pagarés'})</p>
                      </div>
                    </div>

                    <div className="pt-2 text-[11px] text-slate-500 border-t border-slate-200 flex justify-between items-center">
                      <span>Adquirido: {new Date(item.purchaseDate).toLocaleDateString('es-ES')}</span>
                      {isAssembly && (
                        <span className="font-semibold text-amber-700">
                          Finaliza montaje: {new Date(item.assemblyFinishDate).toLocaleDateString('es-ES')}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Machinery Catalog Cards */}
        <h3 className="font-extrabold text-slate-900 text-xl mb-4 tracking-tight flex items-center gap-2">
          <span>Catálogo de líneas de producción</span>
          <span className="text-xs font-normal text-slate-500 bg-slate-200 px-2.5 py-0.5 rounded-full">2 lotes oficiales</span>
        </h3>

        {loading ? (
          <div className="py-12 text-center text-slate-400 font-semibold text-sm">Cargando catálogo de maquinaria...</div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {catalog.map((machinery) => (
              <div 
                key={machinery.id}
                className="bg-white rounded-2xl border border-slate-200/90 shadow-sm hover:shadow-md transition duration-200 overflow-hidden flex flex-col justify-between"
              >
                <div>
                  {/* Image Header */}
                  <div className="relative h-52 bg-slate-900 overflow-hidden">
                    <img 
                      src={resolveImageUrl(machinery.imageUrl, 'machinery', machinery.title)} 
                      alt={machinery.title} 
                      className="w-full h-full object-cover opacity-90 hover:scale-105 transition duration-500"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const target = e.currentTarget as HTMLImageElement;
                        if (target.src !== SVG_FALLBACK) target.src = SVG_FALLBACK;
                      }}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/40 to-transparent" />
                    
                    <div className="absolute top-3 left-3 bg-slate-900/80 backdrop-blur-md text-amber-400 text-xs font-bold px-3 py-1 rounded-full border border-slate-700">
                      Lote de fabricación
                    </div>

                    <div className="absolute bottom-3 left-4 right-4">
                      <h4 className="text-lg font-bold text-white tracking-tight leading-snug">{machinery.title}</h4>
                      <p className="text-xs text-slate-300 font-medium line-clamp-1">{machinery.description}</p>
                    </div>
                  </div>

                  {/* Body Content */}
                  <div className="p-6 space-y-5">
                    
                    {/* Equipment Included Badges */}
                    <div>
                      <span className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider block mb-2">
                        Equipamiento técnico incluido en el lote:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {machinery.equipment.map((eq, idx) => (
                          <span key={idx} className="inline-flex items-center gap-1 bg-slate-100 text-slate-800 text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-slate-200">
                            <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                            <span>{eq}</span>
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Requirements Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 text-xs">
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Superficie total</span>
                        <span className="font-extrabold text-slate-900 flex items-center gap-1 mt-0.5">
                          <Maximize2 className="w-3.5 h-3.5 text-amber-600" />
                          {machinery.totalRequiredM2} m²
                        </span>
                        <span className="text-[10px] text-slate-500 block">({machinery.requiredSurfaceM2}m² + 2x30m² almacén)</span>
                      </div>

                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Personal necesario</span>
                        <span className="font-extrabold text-slate-900 flex items-center gap-1 mt-0.5">
                          <Users className="w-3.5 h-3.5 text-blue-600" />
                          {machinery.requiredStaff} operarios
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Potencia eléctrica</span>
                        <span className="font-extrabold text-slate-900 flex items-center gap-1 mt-0.5">
                          <Zap className="w-3.5 h-3.5 text-amber-500" />
                          {machinery.powerKw} kW
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Plazo de montaje</span>
                        <span className="font-extrabold text-slate-900 flex items-center gap-1 mt-0.5">
                          <Clock className="w-3.5 h-3.5 text-emerald-600" />
                          {machinery.assemblyDays} días reales
                        </span>
                      </div>
                    </div>

                    {/* Options / Pricing Cards */}
                    <div className="space-y-3 pt-2">
                      <span className="text-[11px] font-extrabold text-slate-400 uppercase tracking-wider block">
                        Opciones de configuración y capacidad de producción:
                      </span>

                      {machinery.options.map(option => {
                        const basePrice = option.basePrice;
                        const iva = basePrice * 0.21;
                        const totalCash = basePrice + iva;

                        const baseDeferred = basePrice * 1.10;
                        const ivaDeferred = baseDeferred * 0.21;
                        const downPayment = (baseDeferred * 0.40) + ivaDeferred;
                        const installment24 = (baseDeferred * 0.60) / 24;

                        return (
                          <div 
                            key={option.id} 
                            className="bg-amber-50/40 border border-amber-200/80 rounded-xl p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 hover:border-amber-400 transition"
                          >
                            <div className="space-y-1">
                              <h5 className="font-bold text-slate-900 text-sm">{option.title}</h5>
                              <p className="text-xs text-amber-800 font-semibold flex items-center gap-1">
                                <span>🚀 Capacidad:</span>
                                <strong className="font-mono text-amber-950 text-sm">{option.productionCapacityUnitsPerHour} unidades / hora</strong>
                              </p>
                              
                              <div className="text-[11px] text-slate-600 space-y-0.5 pt-1">
                                <div>
                                  💳 <strong>Al contado:</strong> <span className="font-mono font-bold text-slate-900">{formatNumber(basePrice)} €</span> + IVA 21% = <strong className="font-mono text-emerald-700">{formatNumber(totalCash)} € total</strong>
                                </div>
                                <div>
                                  📅 <strong>Pago aplazado (+10%):</strong> Entrada de <strong className="font-mono text-slate-900">{formatNumber(downPayment)} €</strong> + 24 pagarés de <strong className="font-mono text-amber-800">{formatNumber(installment24)} €/mes</strong>
                                </div>
                              </div>
                            </div>

                            <button
                              onClick={() => handleOpenBuyModal(machinery, option)}
                              className="w-full sm:w-auto px-4 py-2.5 bg-slate-900 hover:bg-amber-600 text-white font-bold text-xs rounded-xl transition cursor-pointer shadow-xs shrink-0 flex items-center justify-center gap-1.5"
                            >
                              <span>Seleccionar y comprar</span>
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

      </main>

      {/* CONFIRMATION & LOCATION BUY MODAL */}
      {showConfirmModal && selectedMachinery && selectedOption && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            
            {/* Header */}
            <div className="bg-gradient-to-r from-slate-900 to-amber-950 text-white p-6 flex justify-between items-start">
              <div>
                <span className="text-[10px] uppercase font-bold text-amber-400 tracking-wider">Formalizar adquisición</span>
                <h3 className="text-lg font-extrabold text-white">{selectedMachinery.title}</h3>
                <p className="text-xs text-slate-300 font-medium">{selectedOption.title}</p>
              </div>
              <button 
                onClick={() => setShowConfirmModal(false)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-6 text-xs">

              {errorMsg && (
                <div className="bg-rose-50 border-l-4 border-rose-500 p-3 rounded-r-lg text-rose-800 font-semibold flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Step 1: Select Industrial Nave Location */}
              <div className="space-y-2">
                <label className="block text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                  1. Selecciona la nave industrial donde se instalará:
                </label>
                
                {industrialNaves.length > 0 ? (
                  <div className="space-y-3">
                    <select
                      value={selectedNaveId}
                      onChange={(e) => setSelectedNaveId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:ring-2 focus:ring-amber-500 font-semibold text-slate-800 bg-white text-xs"
                    >
                      <option value="">-- Selecciona una nave industrial --</option>
                      {industrialNaves.map(nave => {
                        const b = getNaveSurfaceBreakdown(nave);
                        const requiredM2 = selectedMachinery.requiredSurfaceM2 || (selectedMachinery.category === 'metal_hierro' ? 240 : 180);
                        const isEnough = b.availableForMachineryM2 >= requiredM2;
                        return (
                          <option key={nave.id} value={nave.id}>
                            {nave.propertyTitle} (Disp. Maquinaria: {b.availableForMachineryM2} m² / Total: {b.totalNaveM2} m²) - {isEnough ? '✓ Superficie suficiente' : '⚠️ Superficie insuficiente'}
                          </option>
                        );
                      })}
                    </select>

                    {selectedNaveId && (() => {
                      const nave = industrialNaves.find(n => n.id === selectedNaveId);
                      if (!nave) return null;
                      const b = getNaveSurfaceBreakdown(nave);
                      const requiredM2 = selectedMachinery.requiredSurfaceM2 || (selectedMachinery.category === 'metal_hierro' ? 240 : 180);
                      const isEnough = b.availableForMachineryM2 >= requiredM2;

                      return (
                        <div className={`p-3.5 rounded-xl border ${isEnough ? 'bg-slate-50 border-slate-200' : 'bg-rose-50/70 border-rose-200'} space-y-2.5 text-xs`}>
                          <div className="flex items-center justify-between font-bold">
                            <span className="text-slate-800 flex items-center gap-1.5">
                              <Maximize2 className="w-3.5 h-3.5 text-amber-600" />
                              <span>Distribución de superficie ({b.totalNaveM2} m² totales de nave):</span>
                            </span>
                            <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${isEnough ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                              {isEnough ? '✓ Espacio suficiente' : '⚠️ Superficie insuficiente'}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                            <div className="bg-white p-2 rounded-lg border border-slate-200/80">
                              <span className="text-slate-500 block text-[10px]">Maquinaria ocupada</span>
                              <span className="font-bold text-slate-800">{b.occupiedMachineryM2} m²</span>
                              <span className="text-[9px] text-slate-400 block">({b.installedCount} línea(s) instalada(s))</span>
                            </div>
                            <div className="bg-white p-2 rounded-lg border border-slate-200/80">
                              <span className="text-slate-500 block text-[10px]">Zona maq. libre</span>
                              <span className="font-bold text-blue-700">{b.freeInMachineryZone} m²</span>
                              <span className="text-[9px] text-slate-400 block">(de {b.machineryZoneM2} m² asignados)</span>
                            </div>
                            <div className="bg-white p-2 rounded-lg border border-slate-200/80">
                              <span className="text-slate-500 block text-[10px]">Superficie diáfana</span>
                              <span className="font-bold text-slate-700">{b.freeZoneM2} m²</span>
                              <span className="text-[9px] text-slate-400 block">(libre en plano)</span>
                            </div>
                            <div className="bg-white p-2 rounded-lg border border-slate-200/80">
                              <span className="text-slate-500 block text-[10px]">Total disp. maq.</span>
                              <span className={`font-bold ${isEnough ? 'text-emerald-700' : 'text-rose-700'}`}>{b.availableForMachineryM2} m²</span>
                              <span className="text-[9px] text-slate-400 block">(Requiere {requiredM2} m²)</span>
                            </div>
                          </div>

                          {isEnough ? (
                            <div className="text-[11px] text-emerald-800 bg-emerald-50/90 p-2 rounded-lg border border-emerald-200 flex items-start gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                              <div>
                                {b.freeInMachineryZone >= requiredM2 ? (
                                  <span>La zona de maquinaria actual cuenta con {b.freeInMachineryZone} m² libres, suficientes para albergar esta nueva línea sin reasignar espacio adicional.</span>
                                ) : (
                                  <span>La zona de maquinaria dispone de {b.freeInMachineryZone} m² libres y se integrarán automáticamente los {requiredM2 - b.freeInMachineryZone} m² restantes desde la superficie diáfana/libre del plano ({b.freeZoneM2} m² disponibles).</span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="text-[11px] text-rose-800 bg-rose-50 p-2 rounded-lg border border-rose-200 flex items-start gap-1.5">
                              <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                              <span>Faltan {requiredM2 - b.availableForMachineryM2} m² en esta nave para poder instalar la maquinaria. Puedes liberar superficie en el plano de distribución de la nave o adquirir una nueva nave industrial.</span>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                ) : (
                  <div className="bg-rose-50 border border-rose-200 p-4 rounded-xl text-rose-900 space-y-2">
                    <p className="font-bold flex items-center gap-1">
                      <ShieldAlert className="w-4 h-4 text-rose-600" />
                      <span>No tienes ninguna nave industrial disponible</span>
                    </p>
                    <p className="text-[11px] text-rose-700">
                      Esta línea de maquinaria requiere de una nave industrial de al menos {selectedMachinery.requiredSurfaceM2} m². Actualmente no dispones de naves en propiedad ni en alquiler. Debes acudir primero al portal inmobiliario.
                    </p>
                  </div>
                )}
              </div>

              {/* Step 2: Select Payment Method */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <label className="block text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                  2. Selecciona la forma de pago:
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Contado */}
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('contado')}
                    className={`p-4 rounded-xl border text-left transition flex flex-col justify-between cursor-pointer ${
                      paymentMethod === 'contado' 
                        ? 'border-emerald-500 bg-emerald-50/60 ring-2 ring-emerald-500/20 text-emerald-950 font-bold' 
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-xs">Pago al contado</span>
                        <span className="text-[10px] bg-emerald-100 text-emerald-800 font-extrabold px-2 py-0.5 rounded-full">Sin recargo</span>
                      </div>
                      <p className="text-[11px] text-slate-600 font-normal">Cargo inmediato del 100% de la factura (precio base + IVA 21%).</p>
                    </div>

                    <div className="mt-3 pt-2 border-t border-emerald-200/60 font-mono text-sm font-extrabold text-emerald-800">
                      {formatNumber(selectedOption.basePrice * 1.21)} € total
                    </div>
                  </button>

                  {/* Pago Aplazado */}
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('aplazado_pagares')}
                    className={`p-4 rounded-xl border text-left transition flex flex-col justify-between cursor-pointer ${
                      paymentMethod === 'aplazado_pagares' 
                        ? 'border-amber-500 bg-amber-50/60 ring-2 ring-amber-500/20 text-amber-950 font-bold' 
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-bold text-xs">Pago aplazado (pagarés)</span>
                        <span className="text-[10px] bg-amber-200 text-amber-900 font-extrabold px-2 py-0.5 rounded-full">+10% recargo</span>
                      </div>
                      <p className="text-[11px] text-slate-600 font-normal">
                        Entrada inicial del 40% + Total IVA 21%. El 60% restante se aplaza en 24 pagarés mensuales.
                      </p>
                    </div>

                    <div className="mt-3 pt-2 border-t border-amber-200/60 font-mono text-[11px] text-amber-900">
                      Entrada: <strong className="text-slate-900">{formatNumber(((selectedOption.basePrice * 1.10) * 0.40) + ((selectedOption.basePrice * 1.10) * 0.21))} €</strong> + 24 pagarés de <strong className="text-amber-800">{formatNumber((selectedOption.basePrice * 1.10 * 0.60) / 24)} €/m</strong>
                    </div>
                  </button>
                </div>
              </div>

              {/* Cost Summary Box */}
              <div className="bg-slate-900 text-white p-4 rounded-xl space-y-2 font-mono">
                <div className="flex justify-between border-b border-slate-800 pb-1 text-[11px]">
                  <span className="text-slate-400 font-sans">Precio base:</span>
                  <span>{formatNumber(paymentMethod === 'contado' ? selectedOption.basePrice : selectedOption.basePrice * 1.10)} €</span>
                </div>
                <div className="flex justify-between border-b border-slate-800 pb-1 text-[11px]">
                  <span className="text-slate-400 font-sans">IVA 21%:</span>
                  <span>{formatNumber((paymentMethod === 'contado' ? selectedOption.basePrice : selectedOption.basePrice * 1.10) * 0.21)} €</span>
                </div>
                {paymentMethod === 'aplazado_pagares' ? (
                  <>
                    <div className="flex justify-between border-b border-slate-800 pb-1 text-[11px] text-amber-300">
                      <span className="font-sans">Entrada a pagar hoy (40% + 100% IVA):</span>
                      <span className="font-bold">{formatNumber(((selectedOption.basePrice * 1.10) * 0.40) + ((selectedOption.basePrice * 1.10) * 0.21))} €</span>
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-300">
                      <span className="font-sans">24 pagarés mensuales domiciliados:</span>
                      <span className="font-bold text-amber-400">{formatNumber((selectedOption.basePrice * 1.10 * 0.60) / 24)} € / mes</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between text-xs text-emerald-400 pt-1 font-bold">
                    <span className="font-sans">Total a deducir de cuenta hoy:</span>
                    <span>{formatNumber(selectedOption.basePrice * 1.21)} €</span>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowConfirmModal(false)}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isSubmitting || industrialNaves.length === 0}
                  onClick={handleConfirmPurchase}
                  className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold rounded-xl transition cursor-pointer flex items-center space-x-2"
                >
                  {isSubmitting ? 'Procesando orden...' : 'Confirmar y formalizar compra'}
                </button>
              </div>

            </div>

          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
