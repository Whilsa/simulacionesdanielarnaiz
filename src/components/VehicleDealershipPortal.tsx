import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useStudentSession } from '../context/StudentSessionContext.js';
import { resolveImageUrl, SVG_FALLBACK } from '../lib/imageAssets.js';
import { authFetch } from '../lib/authHeaders.js';
import {
  fetchModuleData,
  getCachedModuleData,
  invalidateModule,
  VEHICLES_MODULE_CACHE_TTL_MS
} from '../lib/studentModuleData.js';
import { 
  User, 
  PurchasedVehicle, 
  HiredEmployee, 
  PropertyAcquisition,
  Transfer, 
  SystemLog 
} from '../types.js';
import { 
  ArrowLeft, 
  Truck, 
  Check, 
  AlertCircle, 
  CreditCard, 
  FileText, 
  ShieldCheck, 
  Sparkles,
  Users,
  Building2,
  Car,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  X
} from 'lucide-react';

interface VehicleDealershipPortalProps {
  currentUser: User;
  onBackToHub: () => void;
  onUserBalanceUpdated: (newBalance: number) => void;
}

interface VehicleCatalogItem {
  type: 'camion_trailer' | 'carretilla_elevadora' | 'coche_empresa' | 'furgoneta_transporte';
  title: string;
  categoryLabel: string;
  badgeStyle: string;
  basePrice: number;
  description: string;
  specs: string[];
  requirementNotes: string;
  imageUrl: string;
}

interface CartItem {
  vehicleType: 'camion_trailer' | 'carretilla_elevadora' | 'coche_empresa' | 'furgoneta_transporte';
  title: string;
  basePrice: number;
  quantity: number;
  imageUrl: string;
}

const VEHICLE_CATALOG: VehicleCatalogItem[] = [
  {
    type: 'furgoneta_transporte',
    title: 'Furgoneta de transporte de existencias',
    categoryLabel: 'Transporte y logística de existencias',
    badgeStyle: 'bg-indigo-100 text-indigo-900 border-indigo-200',
    basePrice: 32000,
    description: 'Furgoneta comercial de gran capacidad para el transporte ágil de existencias, materias primas y productos terminados. Permite realizar transporte propio con conductor en plantilla.',
    specs: [
      'Volumen útil de carga: 13 m³ / 3 europalets',
      'Carga útil declarada: 1.500 kg',
      'Capacidad operativa de transporte: 1.000 kg / 1 palé por viaje (fraccionamiento automático en múltiples viajes para pedidos mayores)',
      'Motor turbodiésel 150 CV de bajo consumo',
      'Apta para transporte propio con conductor asignado'
    ],
    requirementNotes: 'Requiere contratación/asignación de un conductor o camionero en plantilla para operar el transporte propio.',
    imageUrl: '/images/vehicles/furgoneta_transporte.jpg'
  },
  {
    type: 'camion_trailer',
    title: 'Camión de gran tonelaje con tráiler',
    categoryLabel: 'Logística heavy-duty',
    badgeStyle: 'bg-blue-100 text-blue-900 border-blue-200',
    basePrice: 85000,
    description: 'Camión cabeza tractora de gran tonelaje con semirremolque tráiler para transporte interurbano y aprovisionamiento de materia prima.',
    specs: [
      'Motor diésel 480 CV Euro VI',
      'Capacidad operativa de transporte: 10.000 kg / 10 palés por viaje (fraccionamiento automático en múltiples viajes para cargas mayores)',
      'Semirremolque de lonas correderas',
      'GPS y telemetría corporativa'
    ],
    requirementNotes: 'Requiere contratación de camionero / conductor en el foro de empleo.',
    imageUrl: '/images/vehicles/camion_trailer.jpg'
  },
  {
    type: 'carretilla_elevadora',
    title: 'Carretilla elevadora contrapesada 2.5T',
    categoryLabel: 'Maquinaria de almacén',
    badgeStyle: 'bg-amber-100 text-amber-900 border-amber-200',
    basePrice: 18500,
    description: 'Carretilla industrial contrapesada eléctrica/diésel de 2.5 Tn. Indispensable para operaciones de carga, descarga y movimiento de pallets en cada almacén.',
    specs: [
      'Capacidad nominal: 2.500 kg',
      'Mástil tríplex elevación 4,8 metros',
      'Desplazador lateral integral de horquillas',
      'Requisito: 1 para la nave industrial / almacén de recepción'
    ],
    requirementNotes: 'Obligatoria (1 unidad en propiedad) para operar la nave industrial y recibir compras de materia prima.',
    imageUrl: '/images/vehicles/carretilla_elevadora.jpg'
  },
  {
    type: 'coche_empresa',
    title: 'Coche de empresa / berlina corporativa',
    categoryLabel: 'Flota comercial',
    badgeStyle: 'bg-emerald-100 text-emerald-900 border-emerald-200',
    basePrice: 24000,
    description: 'Vehículo de flota corporativa para desplazamientos del equipo comercial, dirección y gestión de clientes.',
    specs: [
      'Motor híbrido etiqueta ECO',
      'Navegador GPS y manos libres integrado',
      'Consumo reducido 4.2 L/100km',
      'Mantenimiento e IVA deducible'
    ],
    requirementNotes: 'Mejora la representación corporativa y eficiencia de desplazamientos.',
    imageUrl: '/images/vehicles/coche_empresa.jpg'
  }
];

const VEHICLES_CACHE_TTL_MS = VEHICLES_MODULE_CACHE_TTL_MS;
const VEHICLES_CACHE_KEY = 'fleet';

export default function VehicleDealershipPortal({
  currentUser,
  onBackToHub,
  onUserBalanceUpdated
}: VehicleDealershipPortalProps) {
  const { sessionData, isLoaded, isLoading: isSessionLoading, error: sessionError, refreshSession, updateSessionData } = useStudentSession();

  const [activeTab, setActiveTab] = useState<'catalog' | 'my_fleet'>('catalog');

  const initialCachedVehicles = currentUser?.id
    ? getCachedModuleData<PurchasedVehicle[]>('vehicles', VEHICLES_CACHE_KEY, currentUser.id, { ttlMs: VEHICLES_CACHE_TTL_MS })
    : undefined;

  const [vehicles, setVehicles] = useState<PurchasedVehicle[]>(() => initialCachedVehicles ?? []);
  const [vehiclesLoaded, setVehiclesLoaded] = useState<boolean>(() => Boolean(initialCachedVehicles));
  const [isVehiclesLoading, setIsVehiclesLoading] = useState<boolean>(() => !initialCachedVehicles);
  const [vehiclesError, setVehiclesError] = useState<string | null>(null);
  const [fleetActionError, setFleetActionError] = useState<string | null>(null);
  const [vehiclesRetryTick, setVehiclesRetryTick] = useState<number>(0);

  // Fallback states for auxiliary lists (employees/properties) only when sessionData failed
  const [fallbackEmployees, setFallbackEmployees] = useState<HiredEmployee[]>([]);
  const [fallbackAcquisitions, setFallbackAcquisitions] = useState<PropertyAcquisition[]>([]);

  const purchasedVehicles: PurchasedVehicle[] = vehicles;
  const hiredEmployees: HiredEmployee[] = sessionData?.company?.employees ?? fallbackEmployees;
  const acquisitions: PropertyAcquisition[] = sessionData?.company?.acquisitions ?? fallbackAcquisitions;

  const [isFallbackLoading, setIsFallbackLoading] = useState(false);
  const isLoading = isVehiclesLoading || isFallbackLoading;

  // Cart state
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isBuyingCart, setIsBuyingCart] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);
  const [cartSuccess, setCartSuccess] = useState<string | null>(null);

  // Single Purchase modal state
  const [selectedVehicle, setSelectedVehicle] = useState<VehicleCatalogItem | null>(null);
  const [isBuying, setIsBuying] = useState(false);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [purchaseSuccess, setPurchaseSuccess] = useState<string | null>(null);

  const fallbackAttemptedRef = useRef(false);
  const isMountedRef = useRef(true);
  const activeUserIdRef = useRef(currentUser?.id || '');
  activeUserIdRef.current = currentUser?.id || '';

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadVehicles = useCallback(async (forceRefresh = false): Promise<PurchasedVehicle[] | null> => {
    const targetUserId = currentUser?.id;
    const sessionToken = currentUser?.sessionToken;
    if (!targetUserId) {
      setVehicles([]);
      setVehiclesLoaded(false);
      setIsVehiclesLoading(false);
      setVehiclesError('Sesión de usuario no disponible.');
      return null;
    }

    if (!forceRefresh) {
      const cached = getCachedModuleData<PurchasedVehicle[]>('vehicles', VEHICLES_CACHE_KEY, targetUserId, {
        ttlMs: VEHICLES_CACHE_TTL_MS
      });
      if (cached !== undefined) {
        if (isMountedRef.current && activeUserIdRef.current === targetUserId) {
          setVehicles(cached);
          setVehiclesLoaded(true);
          setVehiclesError(null);
          setIsVehiclesLoading(false);
        }
        return cached;
      }
    }

    if (isMountedRef.current && activeUserIdRef.current === targetUserId) {
      setIsVehiclesLoading(true);
      setVehiclesError(null);
    }

    try {
      const freshVehicles = await fetchModuleData<PurchasedVehicle[]>({
        userId: targetUserId,
        module: 'vehicles',
        key: VEHICLES_CACHE_KEY,
        ttlMs: VEHICLES_CACHE_TTL_MS,
        forceRefresh,
        fetcher: async () => {
          const res = await authFetch(
            `/api/student/vehicles?studentId=${encodeURIComponent(targetUserId)}`,
            {},
            sessionToken
          );
          const contentType = res.headers.get('content-type') || '';
          const payload = contentType.includes('application/json')
            ? await res.json().catch(() => ({}))
            : {};

          if (!res.ok || !payload?.success || !Array.isArray(payload?.vehicles)) {
            throw new Error(payload?.error || `No se pudieron cargar los vehículos (HTTP ${res.status}).`);
          }
          return payload.vehicles as PurchasedVehicle[];
        }
      });

      if (isMountedRef.current && activeUserIdRef.current === targetUserId) {
        setVehicles(freshVehicles);
        setVehiclesLoaded(true);
        setVehiclesError(null);
      }
      return freshVehicles;
    } catch (err: any) {
      console.error('[VehicleDealershipPortal] Error cargando flota modular:', err);
      if (isMountedRef.current && activeUserIdRef.current === targetUserId) {
        setVehiclesError(err?.message || 'No se pudo cargar tu flota de vehículos.');
      }
      return null;
    } finally {
      if (isMountedRef.current && activeUserIdRef.current === targetUserId) {
        setIsVehiclesLoading(false);
      }
    }
  }, [currentUser?.id, currentUser?.sessionToken]);

  useEffect(() => {
    fallbackAttemptedRef.current = false;
    setFleetActionError(null);

    if (!currentUser?.id) {
      setVehicles([]);
      setVehiclesLoaded(false);
      setIsVehiclesLoading(false);
      setVehiclesError(null);
      return;
    }

    const cached = getCachedModuleData<PurchasedVehicle[]>('vehicles', VEHICLES_CACHE_KEY, currentUser.id, {
      ttlMs: VEHICLES_CACHE_TTL_MS
    });
    if (cached !== undefined && vehiclesRetryTick === 0) {
      setVehicles(cached);
      setVehiclesLoaded(true);
      setVehiclesError(null);
      setIsVehiclesLoading(false);
      return;
    }

    if (vehiclesRetryTick === 0) {
      setVehicles([]);
      setVehiclesLoaded(false);
    }

    void loadVehicles(vehiclesRetryTick > 0);
  }, [currentUser?.id, vehiclesRetryTick, loadVehicles]);

  // Safe fallback mechanism for auxiliary employees/acquisitions only when sessionData failed with error
  useEffect(() => {
    if (sessionData) return;

    if (!sessionData && !isSessionLoading && !isLoaded && sessionError && currentUser?.id && !fallbackAttemptedRef.current) {
      fallbackAttemptedRef.current = true;
      fetchFallbackAuxiliaryData();
    }
  }, [sessionData, isSessionLoading, isLoaded, sessionError, currentUser?.id]);

  const fetchFallbackAuxiliaryData = async () => {
    setIsFallbackLoading(true);
    try {
      const [eRes, aRes] = await Promise.all([
        authFetch(`/api/student/employees?studentId=${encodeURIComponent(currentUser.id)}`, {}, currentUser.sessionToken),
        authFetch(`/api/acquisitions?studentId=${encodeURIComponent(currentUser.id)}`, {}, currentUser.sessionToken)
      ]);
      const eData = await eRes.json().catch(() => ({}));
      const aData = await aRes.json().catch(() => ({}));

      if (eData.employees) setFallbackEmployees(eData.employees);
      if (aData.acquisitions) setFallbackAcquisitions(aData.acquisitions);
    } catch (err) {
      console.error('Error fetching auxiliary fleet references:', err);
    } finally {
      setIsFallbackLoading(false);
    }
  };

  const formatNumber = (num: number) => {
    return new Intl.NumberFormat('es-ES', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(num);
  };

  const addToCart = (item: VehicleCatalogItem, qty: number = 1) => {
    setCart(prev => {
      const existingIndex = prev.findIndex(c => c.vehicleType === item.type);
      if (existingIndex >= 0) {
        const updated = [...prev];
        updated[existingIndex].quantity += qty;
        return updated;
      } else {
        return [...prev, {
          vehicleType: item.type,
          title: item.title,
          basePrice: item.basePrice,
          quantity: qty,
          imageUrl: item.imageUrl
        }];
      }
    });
  };

  const updateCartQuantity = (vehicleType: string, delta: number) => {
    setCart(prev => {
      return prev.map(item => {
        if (item.vehicleType === vehicleType) {
          const newQty = item.quantity + delta;
          return newQty > 0 ? { ...item, quantity: newQty } : null;
        }
        return item;
      }).filter(Boolean) as CartItem[];
    });
  };

  const removeFromCart = (vehicleType: string) => {
    setCart(prev => prev.filter(item => item.vehicleType !== vehicleType));
  };

  const cartBaseSubtotal = cart.reduce((sum, item) => sum + (item.basePrice * item.quantity), 0);
  const cartIvaTotal = cartBaseSubtotal * 0.21;
  const cartGrandTotal = cartBaseSubtotal + cartIvaTotal;
  const cartTotalItemsCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  const handleBuyCart = async () => {
    if (cart.length === 0) return;
    setIsBuyingCart(true);
    setCartError(null);
    setCartSuccess(null);

    if (currentUser.balance < cartGrandTotal) {
      setCartError(`Saldo insuficiente en cuenta bancaria (${formatNumber(currentUser.balance)} €). La cesta requiere ${formatNumber(cartGrandTotal)} € (IVA incl.).`);
      setIsBuyingCart(false);
      return;
    }

    try {
      const res = await authFetch('/api/vehicles/buy-cart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: currentUser.id,
          cartItems: cart
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setCartError(data.error || 'No se pudo procesar la compra de la cesta.');
      } else {
        setCartSuccess(`¡Compra combinada completada! Se han añadido ${data.createdCount} vehículo(s) a tu flota por ${formatNumber(cartGrandTotal)} € (IVA incl.).`);
        if (data.newBalance !== undefined) {
          onUserBalanceUpdated(data.newBalance);
        }
        setCart([]);
        invalidateModule('vehicles', currentUser.id);
        await loadVehicles(true);
        await refreshSession();
        setTimeout(() => {
          setIsCartOpen(false);
          setCartSuccess(null);
          setActiveTab('my_fleet');
        }, 1800);
      }
    } catch (err: any) {
      setCartError(err.message || 'Error de conexión con el concesionario.');
    } finally {
      setIsBuyingCart(false);
    }
  };

  const handleAssignVehicleWarehouse = async (
    vehicleId: string, 
    warehouseIndex: number | undefined,
    propertyId?: string,
    propertyTitle?: string,
    warehouseName?: string
  ) => {
    setFleetActionError(null);
    try {
      const res = await authFetch(`/api/student/vehicles/${vehicleId}/assign-warehouse`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ warehouseIndex, propertyId, propertyTitle, warehouseName })
      }, currentUser.sessionToken);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        invalidateModule('vehicles', currentUser.id);
        await loadVehicles(true);
      } else {
        setFleetActionError(data?.error || 'No se pudo asignar la carretilla al inmueble.');
      }
    } catch (e: any) {
      console.error('Error asignando vehículo a almacén:', e);
      setFleetActionError(e?.message || 'Error de conexión al asignar el inmueble.');
    }
  };

  const handleBuyVehicle = async () => {
    if (!selectedVehicle) return;
    setIsBuying(true);
    setPurchaseError(null);
    setPurchaseSuccess(null);

    const basePrice = selectedVehicle.basePrice;
    const iva = basePrice * 0.21;
    const totalPrice = basePrice + iva;

    if (currentUser.balance < totalPrice) {
      setPurchaseError(`Saldo insuficiente en cuenta bancaria (${formatNumber(currentUser.balance)} €). Se requieren ${formatNumber(totalPrice)} € (IVA incl.).`);
      setIsBuying(false);
      return;
    }

    try {
      const res = await authFetch('/api/vehicles/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: currentUser.id,
          vehicleType: selectedVehicle.type,
          title: selectedVehicle.title,
          basePrice: selectedVehicle.basePrice,
          paymentMethod: 'contado'
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setPurchaseError(data.error || 'No se pudo procesar la compra del vehículo.');
      } else {
        setPurchaseSuccess(`¡Vehículo "${selectedVehicle.title}" adquirido exitosamente por ${formatNumber(totalPrice)} € (IVA incl.)!`);
        if (data.newBalance !== undefined) {
          onUserBalanceUpdated(data.newBalance);
        }
        invalidateModule('vehicles', currentUser.id);
        await loadVehicles(true);
        await refreshSession();
        setTimeout(() => {
          setSelectedVehicle(null);
          setPurchaseSuccess(null);
          setActiveTab('my_fleet');
        }, 1800);
      }
    } catch (err: any) {
      setPurchaseError(err.message || 'Error de conexión con el concesionario.');
    } finally {
      setIsBuying(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-16 font-sans">
      {/* Top Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-2xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={onBackToHub}
              className="p-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition flex items-center gap-1.5 text-xs font-semibold"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Volver a la central</span>
            </button>
            <div className="h-5 w-px bg-slate-200 hidden sm:block"></div>
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold shadow-xs">
                <Truck className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base font-bold text-slate-900 leading-tight">Concesionario de vehículos</h1>
                <p className="text-[11px] text-slate-500 hidden sm:block">Camiones con tráiler, carretillas elevadoras y flota corporativa</p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="bg-slate-100 px-3.5 py-1.5 rounded-xl border border-slate-200 text-right">
              <span className="text-[10px] uppercase font-bold text-slate-500 block">Saldo banco</span>
              <span className="text-sm font-extrabold text-slate-900 font-mono">
                {formatNumber(currentUser.balance)} €
              </span>
            </div>

            {/* Shopping Cart Trigger */}
            <button
              onClick={() => setIsCartOpen(true)}
              className="relative px-3.5 py-2 rounded-xl bg-slate-900 text-white hover:bg-slate-800 transition flex items-center gap-2 text-xs font-bold shadow-xs"
            >
              <ShoppingCart className="w-4 h-4 text-amber-400" />
              <span className="hidden sm:inline">Cesta</span>
              {cartTotalItemsCount > 0 && (
                <span className="bg-amber-500 text-slate-950 font-black text-[10px] px-1.5 py-0.5 rounded-full">
                  {cartTotalItemsCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
        {/* Navigation Tabs */}
        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('catalog')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
                activeTab === 'catalog'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <Truck className="w-4 h-4" />
              <span>Catálogo de vehículos</span>
            </button>

            <button
              onClick={() => setActiveTab('my_fleet')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
                activeTab === 'my_fleet'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Mi flota corporativa ({vehiclesLoaded ? purchasedVehicles.length : isVehiclesLoading ? '...' : '—'})</span>
            </button>
          </div>
        </div>

        {/* CATALOG TAB */}
        {activeTab === 'catalog' && (
          <div className="space-y-6">
            <div className="bg-blue-900 text-white p-6 rounded-3xl shadow-xs relative overflow-hidden">
              <div className="relative z-10 space-y-2 max-w-3xl">
                <span className="inline-flex items-center gap-1.5 bg-blue-800 text-blue-200 text-[11px] font-extrabold px-3 py-1 rounded-full border border-blue-700">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>Suministro vehicular para empresas</span>
                </span>
                <h2 className="text-xl sm:text-2xl font-black text-white">
                  Equipa tu empresa con logística, maquinaria y movilidad
                </h2>
                <p className="text-xs sm:text-sm text-blue-100 leading-relaxed">
                  Adquiere camiones con tráiler para el transporte de mercancías, carretillas elevadoras contrapesadas obligatorias para la operativa de tus almacenes y coches de empresa para la representación comercial. Puedes comprar unidades sueltas o añadirlas a tu cesta de la compra.
                </p>
              </div>
            </div>

            {/* Vehicle Catalog Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {VEHICLE_CATALOG.map(item => {
                const iva = item.basePrice * 0.21;
                const total = item.basePrice + iva;
                const inCartItem = cart.find(c => c.vehicleType === item.type);

                return (
                  <div key={item.type} className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden flex flex-col justify-between hover:border-blue-300 transition group">
                    <div>
                      <div className="relative h-48 bg-slate-100 overflow-hidden">
                        <img 
                          src={resolveImageUrl(item.imageUrl, 'vehicle', item.title)} 
                          alt={item.title} 
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition duration-300" 
                          onError={(e) => {
                            const target = e.currentTarget as HTMLImageElement;
                            if (target.src !== SVG_FALLBACK) target.src = SVG_FALLBACK;
                          }}
                        />
                        <div className="absolute top-3 left-3 flex items-center gap-2">
                          <span className={`text-[10px] font-extrabold px-2.5 py-1 rounded-lg border ${item.badgeStyle}`}>
                            {item.categoryLabel}
                          </span>
                          {inCartItem && (
                            <span className="bg-slate-900 text-amber-400 font-extrabold text-[10px] px-2 py-0.5 rounded-md border border-slate-700">
                              En cesta ({inCartItem.quantity})
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-5 space-y-3">
                        <h3 className="font-bold text-slate-900 text-base">{item.title}</h3>
                        <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>

                        <div className="bg-slate-50 rounded-2xl p-3 border border-slate-100 space-y-1.5">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Especificaciones técnicas</span>
                          <ul className="space-y-1">
                            {item.specs.map((spec, idx) => (
                              <li key={idx} className="text-[11px] text-slate-700 flex items-center gap-1.5">
                                <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                                <span>{spec}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="bg-amber-50 rounded-xl p-2.5 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-1.5 font-medium">
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <span>{item.requirementNotes}</span>
                        </div>
                      </div>
                    </div>

                    <div className="p-5 pt-0 space-y-3">
                      <div className="border-t border-slate-100 pt-3 flex items-end justify-between">
                        <div>
                          <span className="text-[10px] text-slate-400 font-bold uppercase block">Precio base + IVA 21%</span>
                          <span className="text-sm font-semibold text-slate-500 font-mono">{formatNumber(item.basePrice)} € + {formatNumber(iva)} €</span>
                        </div>
                        <div className="text-right">
                          <span className="text-lg font-black text-slate-900 font-mono block">{formatNumber(total)} €</span>
                          <span className="text-[9px] text-emerald-600 font-bold uppercase">Total unidad</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            addToCart(item, 1);
                          }}
                          className="flex-1 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-2xl font-extrabold text-xs transition shadow-xs flex items-center justify-center gap-1.5"
                        >
                          <ShoppingCart className="w-4 h-4" />
                          <span>Añadir a la cesta</span>
                        </button>

                        <button
                          onClick={() => {
                            setSelectedVehicle(item);
                            setPurchaseError(null);
                            setPurchaseSuccess(null);
                          }}
                          className="py-2.5 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-bold text-xs transition shadow-xs flex items-center justify-center gap-1"
                          title="Comprar directamente 1 unidad"
                        >
                          <CreditCard className="w-4 h-4" />
                          <span className="hidden lg:inline">Comprar ya</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* MY FLEET TAB */}
        {activeTab === 'my_fleet' && (
          <div className="space-y-6">
            {fleetActionError && (
              <div className="bg-red-50 border border-red-200 text-red-900 px-4 py-3 rounded-2xl text-xs flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{fleetActionError}</span>
                </div>
                <button
                  onClick={() => setFleetActionError(null)}
                  className="text-red-700 hover:text-red-900 font-bold"
                >
                  Cerrar
                </button>
              </div>
            )}

            {isLoading && !vehiclesLoaded ? (
              <div className="py-12 text-center text-slate-500 font-medium">Cargando flota corporativa...</div>
            ) : vehiclesError && !vehiclesLoaded ? (
              <div className="bg-white rounded-3xl p-10 text-center border border-red-200 shadow-xs space-y-3">
                <AlertCircle className="w-10 h-10 text-red-500 mx-auto" />
                <h3 className="text-base font-bold text-slate-900">No se pudo cargar tu flota de vehículos</h3>
                <p className="text-xs text-slate-600 max-w-md mx-auto">{vehiclesError}</p>
                <button
                  onClick={() => setVehiclesRetryTick((prev) => prev + 1)}
                  className="px-5 py-2.5 bg-blue-600 text-white rounded-xl text-xs font-bold shadow-xs hover:bg-blue-700 transition"
                >
                  Reintentar carga
                </button>
              </div>
            ) : purchasedVehicles.length === 0 ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-slate-200 shadow-xs space-y-3">
                <Truck className="w-12 h-12 text-slate-300 mx-auto" />
                <h3 className="text-lg font-bold text-slate-800">Aún no dispones de vehículos en tu flota</h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Accede al catálogo para adquirir carretillas elevadoras contrapesadas para tus almacenes, camiones para transporte o coches corporativos.
                </p>
                <button
                  onClick={() => setActiveTab('catalog')}
                  className="px-5 py-2.5 bg-blue-600 text-white rounded-xl text-xs font-bold shadow-xs hover:bg-blue-700 transition"
                >
                  Ver catálogo de vehículos
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {purchasedVehicles.map(v => (
                  <div key={v.id} className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden p-5 space-y-3">
                    <div className="flex items-center gap-3">
                      <img 
                        src={resolveImageUrl(v.imageUrl, 'vehicle', v.title)} 
                        alt={v.title} 
                        referrerPolicy="no-referrer"
                        className="w-16 h-16 rounded-2xl object-cover border border-slate-200" 
                        onError={(e) => {
                          const target = e.currentTarget as HTMLImageElement;
                          if (target.src !== SVG_FALLBACK) target.src = SVG_FALLBACK;
                        }}
                      />
                      <div>
                        <span className="text-[10px] uppercase font-bold text-blue-600 tracking-wider block">
                          {v.vehicleType === 'carretilla_elevadora' ? 'Maquinaria de almacén' : v.vehicleType === 'camion_trailer' ? 'Camión con tráiler' : v.vehicleType === 'furgoneta_transporte' ? 'Furgoneta de transporte' : 'Coche de empresa'}
                        </span>
                        <h4 className="font-bold text-slate-900 text-sm leading-snug">{v.title}</h4>
                        <span className="text-[11px] text-slate-500 block font-mono mt-0.5">
                          Fecha compra: {v.purchaseDate ? v.purchaseDate.split('T')[0] : 'N/A'}
                        </span>
                      </div>
                    </div>

                    <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 text-xs space-y-1.5 font-medium">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Precio de adquisición:</span>
                        <strong className="text-slate-900 font-mono">{formatNumber(v.totalPrice)} €</strong>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Forma de pago:</span>
                        <span className="text-emerald-700 font-bold uppercase">{v.paymentMethod === 'contado' ? 'Al contado' : 'Aplazado'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Estado operativo:</span>
                        <span className="text-emerald-600 font-bold flex items-center gap-1">
                          <Check className="w-3 h-3" />
                          <span>Activo / disponible</span>
                        </span>
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-500 bg-blue-50/60 p-2.5 rounded-xl border border-blue-100 font-medium">
                      {v.vehicleType === 'carretilla_elevadora' && (
                        <span>🚜 Requisito: 1 carretilla elevadora para el inmueble industrial para recibir compras y producir.</span>
                      )}
                      {v.vehicleType === 'camion_trailer' && (
                        <span>🚛 Requisito: Asignable a un camionero/conductor para transporte propio y recogida de mercancías.</span>
                      )}
                      {v.vehicleType === 'furgoneta_transporte' && (
                        <span>🚐 Vehículo para transporte de existencias: Capacidad de 1.000 kg (1 palé) por viaje con fraccionamiento automático en múltiples viajes. Requiere conductor asignado.</span>
                      )}
                      {v.vehicleType === 'coche_empresa' && (
                        <span>🚗 Vehículo corporativo de representación y gestión comercial.</span>
                      )}
                    </div>

                    {v.vehicleType === 'carretilla_elevadora' && (
                      <div className="pt-2 border-t border-slate-100 space-y-1">
                        <label className="block text-[11px] font-bold text-amber-900 uppercase tracking-wider">
                          Asignación a inmueble (nave industrial o almacén logístico)
                        </label>
                        <select
                          value={
                            v.assignedPropertyId
                              ? `${v.assignedPropertyId}_wh_${v.assignedWarehouseIndex || 1}`
                              : ''
                          }
                          onChange={e => {
                            const val = e.target.value;
                            if (!val) {
                              handleAssignVehicleWarehouse(v.id, undefined);
                              return;
                            }
                            const parts = val.split('_wh_');
                            const propId = parts[0];
                            const whIdx = Number(parts[1] || 1);
                            const acq = acquisitions.find(a => String(a.id) === propId || String(a.propertyId) === propId);
                            const propTitle = acq?.propertyTitle || acq?.title || 'Inmueble / almacén';
                            const isNave = acq?.propertyType?.includes('nave') || acq?.propertyType === 'industrial' || acq?.propertyType === 'nave_industrial' || acq?.propertyTitle?.toLowerCase().includes('nave');
                            const isAlmacen = acq?.propertyType === 'almacen' || acq?.propertyType === 'almacen_logistico' || acq?.propertyType === 'warehouse' || acq?.propertyTitle?.toLowerCase().includes('almacén') || acq?.propertyTitle?.toLowerCase().includes('almacen');
                            const whName = isNave
                              ? `${propTitle} (inmueble nave industrial)`
                              : isAlmacen
                                ? `${propTitle} (inmueble almacén logístico)`
                                : `${propTitle} - Almacén ${whIdx}`;

                            handleAssignVehicleWarehouse(v.id, whIdx, propId, propTitle, whName);
                          }}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 font-medium focus:outline-none focus:border-amber-500 cursor-pointer"
                        >
                          <option value="">-- Sin inmueble asignado --</option>
                          {acquisitions.filter(a => a.propertyType?.includes('nave') || a.propertyType === 'industrial' || a.propertyType === 'nave_industrial' || a.propertyTitle?.toLowerCase().includes('nave')).length > 0 && (
                            <optgroup label="🏭 Naves industriales">
                              {acquisitions
                                .filter(a => a.propertyType?.includes('nave') || a.propertyType === 'industrial' || a.propertyType === 'nave_industrial' || a.propertyTitle?.toLowerCase().includes('nave'))
                                .map(acq => {
                                  const pId = acq.id || acq.propertyId;
                                  const title = acq.propertyTitle || 'Nave industrial';
                                  return (
                                    <option key={pId} value={`${pId}_wh_1`}>{title} (inmueble completo)</option>
                                  );
                                })}
                            </optgroup>
                          )}

                          {acquisitions.filter(a => a.propertyType === 'almacen' || a.propertyType === 'almacen_logistico' || a.propertyType === 'warehouse' || a.propertyTitle?.toLowerCase().includes('almacén') || a.propertyTitle?.toLowerCase().includes('almacen')).length > 0 && (
                            <optgroup label="📦 Almacenes logísticos">
                              {acquisitions
                                .filter(a => a.propertyType === 'almacen' || a.propertyType === 'almacen_logistico' || a.propertyType === 'warehouse' || a.propertyTitle?.toLowerCase().includes('almacén') || a.propertyTitle?.toLowerCase().includes('almacen'))
                                .map(acq => {
                                  const pId = acq.id || acq.propertyId;
                                  const title = acq.propertyTitle || 'Almacén logístico';
                                  return (
                                    <option key={pId} value={`${pId}_wh_1`}>{title} (inmueble completo)</option>
                                  );
                                })}
                            </optgroup>
                          )}
                        </select>

                        {acquisitions.filter(a => a.propertyType?.includes('nave') || a.propertyType === 'industrial' || a.propertyType === 'nave_industrial' || a.propertyType === 'almacen' || a.propertyType === 'almacen_logistico' || a.propertyType === 'warehouse' || a.propertyTitle?.toLowerCase().includes('nave') || a.propertyTitle?.toLowerCase().includes('almacén') || a.propertyTitle?.toLowerCase().includes('almacen')).length === 0 && (
                          <p className="text-[11px] text-amber-800 bg-amber-50 p-2 rounded-xl border border-amber-200 mt-1 font-medium">
                            ⚠️ No dispones de ninguna nave industrial o almacén logístico (en propiedad o alquiler). Adquiérelo en el portal inmobiliario para poder asignar la carretilla.
                          </p>
                        )}
                      </div>
                    )}

                    {(v.vehicleType === 'camion_trailer' || v.vehicleType === 'furgoneta_transporte') && (
                      <div className="pt-2 border-t border-slate-100 space-y-1">
                        <label className="block text-[11px] font-bold text-indigo-900 uppercase tracking-wider">
                          Conductor asignado
                        </label>
                        <select
                          value={v.assignedDriverId || ''}
                          onChange={async (e) => {
                            const newDriverId = e.target.value;
                            setFleetActionError(null);
                            try {
                              let targetRes: Response | null = null;
                              if (!newDriverId) {
                                if (v.assignedDriverId) {
                                  targetRes = await authFetch(`/api/student/employees/${v.assignedDriverId}/assign-vehicle`, {
                                    method: 'PUT',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ vehicleId: '', studentId: currentUser.id })
                                  }, currentUser.sessionToken);
                                }
                              } else {
                                targetRes = await authFetch(`/api/student/employees/${newDriverId}/assign-vehicle`, {
                                  method: 'PUT',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ vehicleId: v.id, studentId: currentUser.id })
                                }, currentUser.sessionToken);
                              }

                              if (targetRes) {
                                const assignPayload = await targetRes.json().catch(() => ({}));
                                if (targetRes.ok && assignPayload?.success !== false) {
                                  invalidateModule('vehicles', currentUser.id);
                                  await loadVehicles(true);
                                  if (assignPayload?.employee && sessionData) {
                                    const updatedEmp: HiredEmployee = assignPayload.employee;
                                    updateSessionData((prev) => ({
                                      ...prev,
                                      company: {
                                        ...prev.company,
                                        employees: (prev.company?.employees || []).map((emp) => {
                                          if (emp.id === updatedEmp.id) return updatedEmp;
                                          if (newDriverId && emp.assignedVehicleId === v.id) {
                                            return { ...emp, assignedVehicleId: undefined, assignedVehicleTitle: undefined };
                                          }
                                          return emp;
                                        })
                                      }
                                    }));
                                  } else {
                                    await refreshSession();
                                  }
                                } else {
                                  setFleetActionError(assignPayload?.error || 'No se pudo actualizar la asignación del conductor.');
                                }
                              }
                            } catch (err: any) {
                              console.error('Error al asignar conductor:', err);
                              setFleetActionError(err?.message || 'Error de conexión al asignar conductor.');
                            }
                          }}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 font-medium focus:outline-none focus:border-indigo-500 cursor-pointer"
                        >
                          <option value="">-- Sin conductor asignado --</option>
                          {hiredEmployees
                            .filter(emp => emp.status !== 'despedido' && (emp.role === 'camionero' || (emp.role as string) === 'conductor'))
                            .map(emp => (
                              <option key={emp.id} value={emp.id}>
                                👤 {emp.employeeName} ({(emp.role as string) === 'conductor' ? 'Conductor' : 'Camionero / conductor'})
                              </option>
                            ))}
                        </select>
                        {v.assignedDriverName ? (
                          <div className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1 mt-0.5">
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span>Conductor actual: {v.assignedDriverName}</span>
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Asigna un empleado con función de conductor o camionero.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SHOPPING CART MODAL / SLIDE-OVER */}
        {isCartOpen && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-end p-0 sm:p-4">
            <div className="bg-white w-full max-w-md h-full sm:h-auto sm:max-h-[90vh] sm:rounded-3xl shadow-2xl flex flex-col justify-between overflow-hidden animate-in slide-in-from-right duration-200">
              {/* Header */}
              <div className="p-5 border-b border-slate-200 bg-slate-900 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShoppingCart className="w-5 h-5 text-amber-400" />
                  <div>
                    <h3 className="font-bold text-base text-white">Cesta de la compra</h3>
                    <p className="text-[11px] text-slate-300">Concesionario de vehículos industriales</p>
                  </div>
                </div>
                <button 
                  onClick={() => setIsCartOpen(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Items List */}
              <div className="p-5 space-y-4 overflow-y-auto flex-1">
                {cart.length === 0 ? (
                  <div className="py-12 text-center text-slate-400 space-y-2">
                    <ShoppingCart className="w-10 h-10 text-slate-300 mx-auto" />
                    <p className="text-xs font-semibold">Tu cesta de vehículos está vacía</p>
                    <p className="text-[11px]">Añade camiones, carretillas o coches para comprarlos todos juntos en una sola operación.</p>
                  </div>
                ) : (
                  cart.map(item => (
                    <div key={item.vehicleType} className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <img 
                          src={resolveImageUrl(item.imageUrl, 'vehicle', item.title)} 
                          alt={item.title} 
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-xl object-cover border border-slate-200" 
                          onError={(e) => {
                            const target = e.currentTarget as HTMLImageElement;
                            if (target.src !== SVG_FALLBACK) target.src = SVG_FALLBACK;
                          }}
                        />
                        <div>
                          <h4 className="font-bold text-slate-900 text-xs leading-snug">{item.title}</h4>
                          <span className="text-[11px] text-slate-500 font-mono">{formatNumber(item.basePrice)} € / un. (+IVA)</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5">
                          <button 
                            onClick={() => updateCartQuantity(item.vehicleType, -1)}
                            className="p-1 text-slate-500 hover:text-slate-900"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="px-2 text-xs font-extrabold font-mono text-slate-900">{item.quantity}</span>
                          <button 
                            onClick={() => updateCartQuantity(item.vehicleType, 1)}
                            className="p-1 text-slate-500 hover:text-slate-900"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <button 
                          onClick={() => removeFromCart(item.vehicleType)}
                          className="p-1.5 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition"
                          title="Eliminar de la cesta"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Checkout Footer */}
              {cart.length > 0 && (
                <div className="p-5 border-t border-slate-200 bg-slate-50 space-y-4">
                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Base imponible total:</span>
                      <span className="font-mono font-bold text-slate-900">{formatNumber(cartBaseSubtotal)} €</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>IVA soportado (21%):</span>
                      <span className="font-mono font-bold text-slate-900">{formatNumber(cartIvaTotal)} €</span>
                    </div>
                    <div className="flex justify-between text-sm pt-2 border-t border-slate-200 font-extrabold">
                      <span className="text-slate-900">Total operación cesta:</span>
                      <span className="font-mono text-blue-700 font-black text-base">{formatNumber(cartGrandTotal)} €</span>
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-500 pt-0.5">
                      <span>Saldo banco disponible:</span>
                      <span className="font-mono font-bold">{formatNumber(currentUser.balance)} €</span>
                    </div>
                  </div>

                  {cartError && (
                    <div className="bg-red-50 text-red-900 p-3 rounded-2xl border border-red-200 text-xs flex items-start gap-2 font-medium">
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <span>{cartError}</span>
                    </div>
                  )}

                  {cartSuccess && (
                    <div className="bg-emerald-50 text-emerald-900 p-3 rounded-2xl border border-emerald-200 text-xs flex items-start gap-2 font-medium">
                      <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{cartSuccess}</span>
                    </div>
                  )}

                  <button
                    onClick={handleBuyCart}
                    disabled={isBuyingCart || !!cartSuccess}
                    className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-xs transition shadow-xs flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isBuyingCart ? (
                      <span>Procesando compra de cesta...</span>
                    ) : (
                      <>
                        <CreditCard className="w-4 h-4" />
                        <span>Comprar todo en una sola operación ({cartTotalItemsCount} u.)</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SINGLE PURCHASE CONFIRMATION MODAL */}
        {selectedVehicle && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-5 animate-in fade-in duration-200">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Truck className="w-5 h-5 text-blue-600" />
                  <span>Confirmación de compra de vehículo</span>
                </h3>
                <button
                  onClick={() => setSelectedVehicle(null)}
                  className="text-slate-400 hover:text-slate-600 text-sm font-bold p-1"
                >
                  ✕
                </button>
              </div>

              <div className="flex items-center gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <img 
                  src={resolveImageUrl(selectedVehicle.imageUrl, 'vehicle', selectedVehicle.title)} 
                  alt={selectedVehicle.title} 
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 rounded-xl object-cover border border-slate-200 shrink-0" 
                  onError={(e) => {
                    const target = e.currentTarget as HTMLImageElement;
                    if (target.src !== SVG_FALLBACK) target.src = SVG_FALLBACK;
                  }}
                />
                <div>
                  <h4 className="font-bold text-slate-900 text-sm">{selectedVehicle.title}</h4>
                  <p className="text-xs text-slate-500 mt-0.5">{selectedVehicle.categoryLabel}</p>
                </div>
              </div>

              {/* Invoice breakdown */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Base imponible:</span>
                  <span className="font-mono font-bold text-slate-900">{formatNumber(selectedVehicle.basePrice)} €</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">IVA soportado (21%):</span>
                  <span className="font-mono font-bold text-slate-900">{formatNumber(selectedVehicle.basePrice * 0.21)} €</span>
                </div>
                <div className="border-t border-slate-200 pt-2 flex justify-between text-sm">
                  <span className="font-bold text-slate-900">Importe total factura:</span>
                  <strong className="font-mono text-blue-700 font-extrabold">{formatNumber(selectedVehicle.basePrice * 1.21)} €</strong>
                </div>
                <div className="flex justify-between text-[11px] text-slate-500 pt-1">
                  <span>Saldo actual en cuenta:</span>
                  <span className="font-mono font-semibold">{formatNumber(currentUser.balance)} €</span>
                </div>
              </div>

              {purchaseError && (
                <div className="bg-red-50 text-red-900 p-3 rounded-2xl border border-red-200 text-xs flex items-start gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{purchaseError}</span>
                </div>
              )}

              {purchaseSuccess && (
                <div className="bg-emerald-50 text-emerald-900 p-3 rounded-2xl border border-emerald-200 text-xs flex items-start gap-2 font-medium">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{purchaseSuccess}</span>
                </div>
              )}

              <div className="flex items-center gap-3 pt-2">
                <button
                  onClick={() => setSelectedVehicle(null)}
                  disabled={isBuying}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleBuyVehicle}
                  disabled={isBuying || !!purchaseSuccess}
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition shadow-xs flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isBuying ? (
                    <span>Procesando pago...</span>
                  ) : (
                    <>
                      <CreditCard className="w-4 h-4" />
                      <span>Confirmar y pagar</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
