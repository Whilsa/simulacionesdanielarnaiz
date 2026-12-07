/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Wrench, ShieldCheck, ShieldAlert, ShoppingCart, CheckCircle2, 
  AlertCircle, RefreshCw, Check, X, Package, DollarSign, Store, ArrowLeft
} from 'lucide-react';
import { User, TeacherScrewdriverListing } from '../types.js';
import { formatNumber } from '../lib/formatters.js';
import { authFetch } from '../lib/authHeaders.js';
import {
  fetchModuleData,
  getCachedModuleEntry,
  invalidateModuleData,
  setCachedModuleData,
  updateScrewdriverListingStockInList,
  MARKET_SHARED_PERSISTENT_TTL_MS,
  MARKET_SCREWDRIVER_LISTINGS_REVALIDATE_AFTER_MS
} from '../lib/studentModuleData.js';

function sanitizeScrewdriverListingsForPersistence(
  items: TeacherScrewdriverListing[]
): TeacherScrewdriverListing[] {
  return (Array.isArray(items) ? items : []).map((item) => ({
    ...item,
    // El historial contiene buyerAccount (IBAN de otros alumnos) y no se muestra en este componente:
    // nunca debe persistirse en localStorage.
    history: []
  }));
}

interface StudentFinishedScrewdriversSectionProps {
  currentUser: User;
  onRefreshUser?: () => void;
  onUserBalanceUpdated?: (newBalance: number) => void;
  onBack?: () => void;
  embeddedInDesTornillo?: boolean;
  searchTerm?: string;
  onPurchaseSuccess?: (purchaseData?: any) => void;
}

export default function StudentFinishedScrewdriversSection({
  currentUser,
  onRefreshUser,
  onUserBalanceUpdated,
  onBack,
  embeddedInDesTornillo = false,
  searchTerm = '',
  onPurchaseSuccess
}: StudentFinishedScrewdriversSectionProps) {
  const [listings, setListings] = useState<TeacherScrewdriverListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Purchase modal state
  const [selectedListing, setSelectedListing] = useState<TeacherScrewdriverListing | null>(null);
  const [buyQuantity, setBuyQuantity] = useState('10');
  const [submitting, setSubmitting] = useState(false);

  const isLevel2 = currentUser.role !== 'teacher' && Number(currentUser.level) === 2;
  const cacheUserId = currentUser.id || currentUser.username || '';
  const isMountedRef = useRef(true);
  const listingsRef = useRef<TeacherScrewdriverListing[]>([]);
  listingsRef.current = listings;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fetchStudentListings = useCallback(async (options?: { force?: boolean; background?: boolean }) => {
    const force = Boolean(options?.force);
    const background = Boolean(options?.background);
    if (!cacheUserId || !isLevel2) {
      if (isMountedRef.current) setLoading(false);
      return;
    }

    const cacheScope = { role: currentUser.role, level: currentUser.level };
    if (!background) {
      if (listingsRef.current.length === 0) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      setError('');
    }

    try {
      const studentIdentifier = currentUser.id || currentUser.username;
      const freshListings = await fetchModuleData<TeacherScrewdriverListing[]>({
        userId: cacheUserId,
        module: 'raw_materials',
        key: 'screwdriver_listings',
        ttlMs: MARKET_SHARED_PERSISTENT_TTL_MS,
        forceRefresh: force,
        persist: true,
        scope: cacheScope,
        serializeForPersistence: sanitizeScrewdriverListingsForPersistence,
        fetcher: async () => {
          const res = await authFetch(`/api/teacher/screwdriver-listings/student?studentId=${encodeURIComponent(studentIdentifier)}`, {
            headers: {
              'x-user-id': currentUser.id || '',
              'x-username': currentUser.username || '',
              'x-user-role': currentUser.role || 'student'
            }
          }, currentUser.sessionToken);
          if (res.status === 403) {
            const forbiddenError = new Error('Acceso restringido: Solo las cuentas de nivel 2 pueden consultar estos anuncios.');
            (forbiddenError as any).status = 403;
            throw forbiddenError;
          }
          const data = await res.json();
          if (res.ok && data.success) {
            return data.listings || [];
          }
          throw new Error(data.error || 'Error al cargar los anuncios disponibles.');
        }
      });

      if (isMountedRef.current) {
        setListings(freshListings);
      }
    } catch (err: any) {
      if (!isMountedRef.current) return;
      if (err?.status === 403) {
        invalidateModuleData('raw_materials', 'screwdriver_listings', cacheUserId);
        setListings([]);
        setError(err.message);
      } else if (!background && listingsRef.current.length === 0) {
        setError(err.message || 'Error de conexión con el servidor.');
      } else if (!background && force) {
        // Manual refresh failed while keeping cached data intact
        setError(err.message || 'No se pudieron actualizar los anuncios; se muestran los datos almacenados.');
      }
    } finally {
      if (isMountedRef.current) {
        if (!background) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    }
  }, [cacheUserId, currentUser.id, currentUser.level, currentUser.role, currentUser.sessionToken, currentUser.username, isLevel2]);

  useEffect(() => {
    if (!isLevel2) {
      if (cacheUserId) {
        invalidateModuleData('raw_materials', 'screwdriver_listings', cacheUserId);
      }
      setListings([]);
      setLoading(false);
      return;
    }

    const cacheScope = { role: currentUser.role, level: currentUser.level };
    const cached = cacheUserId
      ? getCachedModuleEntry<TeacherScrewdriverListing[]>(
          'raw_materials',
          'screwdriver_listings',
          cacheUserId,
          {
            persist: true,
            ttlMs: MARKET_SHARED_PERSISTENT_TTL_MS,
            staleAfterMs: MARKET_SCREWDRIVER_LISTINGS_REVALIDATE_AFTER_MS,
            scope: cacheScope
          }
        )
      : undefined;

    if (cached) {
      setListings(cached.data || []);
      setError('');
      setLoading(false);
      if (cached.isStale) {
        void fetchStudentListings({ force: true, background: true });
      }
    } else {
      void fetchStudentListings({ force: false, background: false });
    }
  }, [cacheUserId, currentUser.level, currentUser.role, fetchStudentListings, isLevel2]);

  const handleOpenBuyModal = (listing: TeacherScrewdriverListing) => {
    setSelectedListing(listing);
    setBuyQuantity(String(Math.min(10, listing.remainingQuantity)));
    setError('');
    setSuccess('');
  };

  const handleConfirmPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedListing) return;

    const qty = Number(buyQuantity);
    if (isNaN(qty) || qty <= 0) {
      setError('Debes especificar una cantidad mayor a cero.');
      return;
    }
    if (qty > selectedListing.remainingQuantity) {
      setError(`No hay suficientes existencias. Solo quedan ${selectedListing.remainingQuantity} unidades disponibles.`);
      return;
    }

    const unitP = Number(selectedListing.unitPrice || 0);
    const unitTrans = Math.max(0, Number(selectedListing.unitTransportCost || 0));
    const prodTotal = Number((qty * unitP).toFixed(2));
    const transTotal = Number((qty * unitTrans).toFixed(2));
    const taxableBase = Number((prodTotal + transTotal).toFixed(2));
    const ivaRate = 21;
    const ivaAmount = Math.round((taxableBase * 0.21) * 100) / 100;
    const totalCost = Number((taxableBase + ivaAmount).toFixed(2));

    if ((currentUser.balance || 0) < totalCost) {
      setError(`Saldo bancario insuficiente. Se requieren ${formatNumber(totalCost)} € (Base imponible: ${formatNumber(taxableBase)} €, IVA 21%: ${formatNumber(ivaAmount)} €) y tu saldo actual es de ${formatNumber(currentUser.balance || 0)} €.`);
      return;
    }

    setSubmitting(true);
    setError('');
    setSuccess('');

    try {
      const res = await authFetch(`/api/teacher/screwdriver-listings/${selectedListing.id}/buy`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'x-user-id': currentUser.id || '',
          'x-username': currentUser.username || '',
          'x-user-role': currentUser.role || 'student'
        },
        body: JSON.stringify({
          studentId: currentUser.id || currentUser.username,
          quantity: qty
        })
      }, currentUser.sessionToken);

      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'No se pudo completar la compra.';
        if (/existenc|stock|disponibl|agotad|cantidad/i.test(msg) && cacheUserId) {
          invalidateModuleData('raw_materials', 'screwdriver_listings', cacheUserId);
          void fetchStudentListings({ force: true, background: true });
        }
        throw new Error(msg);
      }

      const purchasedListingId = selectedListing.id;
      setSuccess(`¡Compra completada con éxito! Se han adquirido ${qty} destornilladores terminados por un total de ${formatNumber(data.totalPaid || data.totalAmount || totalCost)} € (Base: ${formatNumber(data.taxableBase || taxableBase)} € + IVA 21%: ${formatNumber(data.ivaAmount || ivaAmount)} €). Se ha registrado la factura comercial oficial ${data.invoiceNumber || ''}, disponible en Mercado -> Facturas.`);
      setSelectedListing(null);

      if (data.newBalance !== undefined && onUserBalanceUpdated) {
        onUserBalanceUpdated(data.newBalance);
      } else if (onRefreshUser) {
        onRefreshUser();
      }
      if (onPurchaseSuccess) {
        onPurchaseSuccess(data);
      }

      if (typeof data.remainingStock === 'number' && Number.isFinite(data.remainingStock)) {
        const updatedListings = updateScrewdriverListingStockInList(
          listingsRef.current,
          purchasedListingId,
          data.remainingStock
        );
        if (isMountedRef.current) {
          setListings(updatedListings);
        }
        if (cacheUserId) {
          setCachedModuleData('raw_materials', 'screwdriver_listings', cacheUserId, updatedListings, {
            ttlMs: MARKET_SHARED_PERSISTENT_TTL_MS,
            persist: true,
            scope: { role: currentUser.role, level: currentUser.level },
            serializeForPersistence: sanitizeScrewdriverListingsForPersistence
          });
        }
      } else {
        if (cacheUserId) {
          invalidateModuleData('raw_materials', 'screwdriver_listings', cacheUserId);
        }
        await fetchStudentListings({ force: true, background: true });
      }
    } catch (err: any) {
      setError(err.message || 'Error al procesar la compra.');
    } finally {
      setSubmitting(false);
    }
  };

  // 1. If not Level 2, never expose when embedded inside El Des-Tornillo
  if (!isLevel2) {
    if (embeddedInDesTornillo) {
      return null;
    }
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-4">
        <div className="w-16 h-16 bg-amber-500/10 text-amber-400 rounded-2xl flex items-center justify-center mx-auto border border-amber-500/20">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <div className="space-y-1">
          <h3 className="text-xl font-bold text-white font-display">
            Compra de destornilladores terminados — Exclusivo Nivel 2
          </h3>
          <p className="text-sm text-slate-400 max-w-lg mx-auto leading-relaxed">
            Esta sección comercial del portal está restringida exclusivamente a empresas de <strong>Nivel 2</strong>. Tu cuenta actual es de <strong>Nivel {currentUser.level || 1}</strong>.
          </p>
        </div>
        <div className="inline-flex items-center space-x-2 bg-slate-800 text-amber-300 text-xs px-4 py-2 rounded-xl border border-slate-700 font-medium">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
          <span>El servidor valida y bloquea cualquier intento de compra no autorizada.</span>
        </div>
      </div>
    );
  }

  // Active listings with remaining stock
  const availableListings = listings.filter(l => 
    (l.active !== false || (l as any).status === 'activo' || (l as any).activo === true) && 
    Number(l.remainingQuantity) > 0
  );

  const normalizedSearch = (searchTerm || '').trim().toLowerCase();
  const visibleListings = availableListings.filter(l => {
    if (!normalizedSearch) return true;
    return (
      (l.title || '').toLowerCase().includes(normalizedSearch) ||
      (l.description || '').toLowerCase().includes(normalizedSearch) ||
      (l.commercialConditions || '').toLowerCase().includes(normalizedSearch) ||
      'profesor'.includes(normalizedSearch) ||
      'bricomaster'.includes(normalizedSearch)
    );
  });

  return (
    <div className={embeddedInDesTornillo ? 'space-y-4' : 'space-y-6'}>
      
      {/* Header Banner */}
      {embeddedInDesTornillo ? (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-emerald-950/30 border border-emerald-500/30 rounded-xl px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="p-1.5 bg-emerald-500/20 text-emerald-400 rounded-lg border border-emerald-500/30">
              <Store className="w-4 h-4" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                  Destornilladores terminados del profesor
                </h4>
                <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold px-2 py-0.5 rounded-full">
                  Disponible para Nivel 2
                </span>
              </div>
              <p className="text-[11px] text-slate-300 mt-0.5">
                Lotes terminados ofertados por el docente con incorporación inmediata a tu inventario comercial.
              </p>
            </div>
          </div>
          <button
            onClick={() => void fetchStudentListings({ force: true })}
            disabled={refreshing || loading}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl transition border border-slate-700 cursor-pointer flex items-center space-x-1.5 text-xs font-semibold disabled:opacity-60"
            title="Actualizar anuncios"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
        </div>
      ) : (
        <div className="bg-gradient-to-r from-emerald-950 via-slate-900 to-slate-900 border border-emerald-800/40 rounded-2xl p-6 shadow-xl flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="space-y-1">
            <div className="flex items-center space-x-2">
              {onBack && (
                <button
                  onClick={onBack}
                  className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-lg transition mr-1 cursor-pointer border border-slate-700"
                  title="Volver"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <span className="p-2 bg-emerald-500/20 text-emerald-400 rounded-xl">
                <Store className="w-5 h-5" />
              </span>
              <h2 className="text-xl font-bold text-white font-display">
                Compra de destornilladores terminados
              </h2>
              <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider">
                Acceso Nivel 2 Verificado
              </span>
            </div>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              Adquiere lotes de destornilladores ya fabricados y listos para la venta ofertados directamente por el docente. Las unidades adquiridas se incorporan de forma inmediata a tu inventario de mercaderías terminadas sin necesidad de fabricarlas.
            </p>
          </div>

          <div className="flex items-center space-x-2 self-end md:self-auto">
            {onBack && (
              <button
                onClick={onBack}
                className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl transition border border-slate-700 cursor-pointer flex items-center space-x-1.5 text-xs font-semibold"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Volver</span>
              </button>
            )}
            <button
              onClick={() => void fetchStudentListings({ force: true })}
              disabled={refreshing || loading}
              className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl transition border border-slate-700 cursor-pointer flex items-center space-x-1.5 text-xs font-semibold disabled:opacity-60"
              title="Actualizar anuncios"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="bg-rose-950/80 border-l-4 border-rose-500 p-4 rounded-r-xl text-xs font-semibold text-rose-200 flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => setError('')} className="p-1 text-rose-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {success && (
        <div className="bg-emerald-950/80 border-l-4 border-emerald-500 p-4 rounded-r-xl text-xs font-semibold text-emerald-200 flex items-center justify-between">
          <span>{success}</span>
          <button onClick={() => setSuccess('')} className="p-1 text-emerald-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Content list */}
      {loading ? (
        <div className="py-10 text-center text-slate-400 text-xs">
          Comprobando autorización y consultando anuncios disponibles...
        </div>
      ) : visibleListings.length === 0 ? (
        embeddedInDesTornillo ? (
          <div className="bg-slate-900/50 border border-slate-800/80 rounded-2xl p-6 text-center space-y-2">
            <Package className="w-8 h-8 text-slate-600 mx-auto" />
            <p className="text-xs text-slate-400">
              {availableListings.length === 0
                ? 'No hay destornilladores terminados publicados por el profesor disponibles en este momento.'
                : 'No hay anuncios del profesor que coincidan con tu búsqueda actual.'}
            </p>
          </div>
        ) : (
          /* User Requirement: "Si el profesor no tiene anuncios activos con existencias, la sección debe mostrar que no hay destornilladores terminados disponibles." */
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-4">
            <div className="w-16 h-16 bg-slate-800 text-slate-400 rounded-2xl flex items-center justify-center mx-auto border border-slate-700">
              <Package className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-white font-display">
                No hay destornilladores terminados disponibles actualmente.
              </h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                El profesor no tiene anuncios activos con existencias en este momento. Vuelve a consultar más adelante o avisa al docente si precisas stock de mercaderías.
              </p>
            </div>
          </div>
        )
      ) : (
        <div className={embeddedInDesTornillo ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5' : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6'}>
          {visibleListings.map(listing => (
            <div 
              key={listing.id}
              className="bg-slate-900 border border-emerald-500/30 hover:border-emerald-400/60 rounded-2xl p-6 flex flex-col justify-between transition shadow-lg relative group"
            >
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider border bg-emerald-500/20 text-emerald-300 border-emerald-500/40">
                    <Store className="w-3 h-3 text-emerald-400" />
                    Anuncio del profesor
                  </span>
                  <span className="bg-slate-800 text-slate-300 text-[9px] font-bold px-2 py-0.5 rounded border border-slate-700 uppercase">
                    Profesor · Nivel 2
                  </span>
                </div>

                <div className="flex items-start justify-between gap-3">
                  <div className="p-3 bg-emerald-500/10 text-emerald-400 rounded-xl border border-emerald-500/20">
                    <Wrench className="w-6 h-6" />
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block">Precio unitario</span>
                    <span className="font-mono text-xl font-bold text-emerald-400">
                      {formatNumber(listing.unitPrice, 2)} €
                    </span>
                    <span className="text-[10px] text-slate-500 block">por destornillador (+ 21% IVA)</span>
                    <span className="text-[10px] font-mono block mt-0.5 text-amber-300">
                      {Number(listing.unitTransportCost || 0) > 0 ? `+ ${formatNumber(listing.unitTransportCost, 2)} € transporte / ud` : 'Transporte gratuito (0 €)'}
                    </span>
                  </div>
                </div>

                <div>
                  <h3 className="text-base font-bold text-white font-display">{listing.title}</h3>
                  {listing.description && (
                    <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                      {listing.description}
                    </p>
                  )}
                </div>

                {listing.commercialConditions && (
                  <div className="bg-slate-950/80 p-3 rounded-xl border border-slate-800 text-[11px] text-slate-300">
                    <span className="text-amber-400 font-bold block text-[10px] uppercase mb-0.5">
                      Condiciones comerciales:
                    </span>
                    {listing.commercialConditions}
                  </div>
                )}

                <div className="bg-slate-800/60 p-3 rounded-xl border border-slate-700/60 flex items-center justify-between text-xs font-mono">
                  <span className="text-slate-400 font-sans">Existencias disponibles:</span>
                  <span className="font-bold text-emerald-300">
                    {formatNumber(listing.remainingQuantity)} uds
                  </span>
                </div>
              </div>

              <div className="pt-6 mt-4 border-t border-slate-800/80">
                <button
                  onClick={() => handleOpenBuyModal(listing)}
                  className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 px-4 rounded-xl text-xs transition flex items-center justify-center space-x-2 shadow-md shadow-emerald-950 cursor-pointer"
                >
                  <ShoppingCart className="w-4 h-4" />
                  <span>Comprar destornilladores terminados</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* CONFIRM PURCHASE MODAL */}
      {selectedListing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150 text-white">
            <div className="bg-gradient-to-r from-emerald-900 to-slate-900 p-5 flex justify-between items-center border-b border-slate-800">
              <div className="flex items-center space-x-2">
                <ShoppingCart className="w-5 h-5 text-emerald-400" />
                <h3 className="font-bold text-base font-display">Confirmar adquisición de terminados</h3>
              </div>
              <button
                onClick={() => setSelectedListing(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmPurchase} className="p-6 space-y-4 text-xs">
              <div>
                <span className="text-slate-400 text-[10px] uppercase font-bold tracking-wider block">Producto</span>
                <p className="font-bold text-sm text-white">{selectedListing.title}</p>
                {selectedListing.commercialConditions && (
                  <p className="text-[11px] text-slate-400 mt-0.5">{selectedListing.commercialConditions}</p>
                )}
              </div>

              {(() => {
                const qtyNum = Number(buyQuantity) || 0;
                const unitP = Number(selectedListing.unitPrice || 0);
                const unitTrans = Math.max(0, Number(selectedListing.unitTransportCost || 0));
                const prodTotal = Number((qtyNum * unitP).toFixed(2));
                const transTotal = Number((qtyNum * unitTrans).toFixed(2));
                const taxableBase = Number((prodTotal + transTotal).toFixed(2));
                const ivaRate = 21;
                const ivaAmount = Math.round((taxableBase * 0.21) * 100) / 100;
                const totalCost = Number((taxableBase + ivaAmount).toFixed(2));
                const hasSufficient = (currentUser.balance || 0) >= totalCost;

                return (
                  <>
                    <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-2 font-mono text-xs">
                      <div className="flex justify-between items-center text-slate-300">
                        <span className="font-sans">Precio unitario:</span>
                        <span className="font-bold text-white">{formatNumber(unitP, 2)} € / ud <span className="text-[10px] text-slate-400 font-sans font-normal">(sin IVA)</span></span>
                      </div>
                      <div className="flex justify-between items-center text-slate-300">
                        <span className="font-sans">Gasto de transporte por unidad:</span>
                        <span className="font-bold text-amber-400">
                          {unitTrans > 0 ? `${formatNumber(unitTrans, 2)} € / ud` : '0,00 € (Transporte gratuito)'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-slate-300">
                        <span className="font-sans">Existencias disponibles:</span>
                        <span className="font-bold text-emerald-400">{formatNumber(selectedListing.remainingQuantity)} uds</span>
                      </div>
                      <div className="flex justify-between items-center text-slate-300 border-t border-slate-800 pt-1.5">
                        <span className="font-sans">Tu saldo actual disponible:</span>
                        <span className="font-bold text-amber-300">{formatNumber(currentUser.balance || 0)} €</span>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1">
                        Cantidad a comprar (uds):
                      </label>
                      <input
                        type="number"
                        min="1"
                        max={selectedListing.remainingQuantity}
                        step="1"
                        value={buyQuantity}
                        onChange={(e) => setBuyQuantity(e.target.value)}
                        required
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 bg-slate-950 text-white font-mono text-base font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>

                    {/* Desglose detallado de la operación según normativa fiscal */}
                    <div className={`p-4 rounded-xl border ${hasSufficient ? 'bg-emerald-950/40 border-emerald-700/60' : 'bg-rose-950/40 border-rose-700/60'} space-y-2 font-mono text-xs`}>
                      <div className="flex justify-between items-center text-slate-300">
                        <span className="font-sans">1. Importe de los productos ({qtyNum} uds):</span>
                        <span className="font-bold text-white">{formatNumber(prodTotal, 2)} €</span>
                      </div>
                      <div className="flex justify-between items-center text-slate-300">
                        <span className="font-sans">2. Gastos de transporte:</span>
                        <span className="font-bold text-amber-400">+{formatNumber(transTotal, 2)} €</span>
                      </div>
                      <div className="flex justify-between items-center text-slate-200 border-t border-slate-800/80 pt-1.5">
                        <span className="font-sans font-semibold">3. Base imponible:</span>
                        <span className="font-bold text-white">{formatNumber(taxableBase, 2)} €</span>
                      </div>
                      <div className="flex justify-between items-center text-slate-300">
                        <span className="font-sans">4. Tipo de IVA aplicado:</span>
                        <span className="font-bold text-cyan-400">{ivaRate}%</span>
                      </div>
                      <div className="flex justify-between items-center text-slate-300">
                        <span className="font-sans">5. Cuota de IVA (21%):</span>
                        <span className="font-bold text-cyan-400">+{formatNumber(ivaAmount, 2)} €</span>
                      </div>
                      <div className="flex justify-between items-center border-t border-slate-700/80 pt-2 font-mono">
                        <span className="font-sans font-bold text-white text-xs">6. Total que debe pagar el alumno:</span>
                        <span className={`text-base font-extrabold ${hasSufficient ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {formatNumber(totalCost, 2)} €
                        </span>
                      </div>
                      {!hasSufficient && (
                        <p className="text-[11px] text-rose-300 pt-1 font-sans">
                          ⚠️ Saldo bancario insuficiente ({formatNumber(totalCost, 2)} € necesarios vs {formatNumber(currentUser.balance || 0)} € disponibles).
                        </p>
                      )}
                    </div>

                    <div className="bg-slate-950/90 p-3 rounded-xl border border-slate-800 text-[11px] text-slate-400 leading-relaxed">
                      ℹ️ <strong>Factura comercial oficial:</strong> La compra registrará una factura comercial oficial (FACT-2026-XXXX) accesible desde Mercado &rarr; Facturas, transferirá los fondos y sumará las existencias a tu inventario de productos terminados.
                    </div>

                    <div className="flex justify-end space-x-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setSelectedListing(null)}
                        className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl transition cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={submitting || !hasSufficient || qtyNum <= 0 || qtyNum > selectedListing.remainingQuantity}
                        className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl transition cursor-pointer flex items-center space-x-1.5"
                      >
                        <Check className="w-4 h-4" />
                        <span>{submitting ? 'Procesando...' : 'Confirmar compra'}</span>
                      </button>
                    </div>
                  </>
                );
              })()}
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
