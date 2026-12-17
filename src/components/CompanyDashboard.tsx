/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useStudentSession } from "../context/StudentSessionContext.js";
import {
  fetchModuleData,
  getCachedModuleData,
  invalidateModule,
  VEHICLES_MODULE_CACHE_TTL_MS,
} from "../lib/studentModuleData.js";
import {
  User,
  PropertyAcquisition,
  PaymentObligation,
  BankLoan,
  AmortizationRow,
  MachineryAcquisition,
  PurchasedVehicle,
  HiredEmployee,
  PayrollRecord,
  TaxObligation,
  ElectricityContract,
  ElectricityBill,
  NaveFloorPlan,
  TelecomContract,
  TelecomInvoice,
  OfficePurchaseOrder,
  RawMaterialOrder,
  RawMaterialInventory,
  RawMaterialNaveInventory,
  FiniquitoData,
  StudentSessionData,
  RentalInstallmentInvoice,
} from "../types.js";
import {
  Briefcase,
  Landmark,
  Building2,
  ShieldCheck,
  ArrowLeft,
  RefreshCw,
  Euro,
  Calendar,
  FileText,
  CheckCircle2,
  Clock,
  AlertTriangle,
  AlertCircle,
  Layers,
  CreditCard,
  Receipt,
  ChevronRight,
  ExternalLink,
  X,
  Info,
  Calculator,
  Wrench,
  Factory,
  Users,
  DollarSign,
  UserCheck,
  UserMinus,
  Download,
  Zap,
  LayoutGrid,
  PhoneCall,
  ShoppingBag,
  ShoppingCart,
  Truck,
  Package,
  Boxes,
  Plus,
  Trash2,
  Archive,
} from "lucide-react";
import DocumentViewerModal, {
  DocumentViewerData,
} from "./DocumentViewerModal.js";
import PayrollHistorySection from "./PayrollHistorySection.js";
import LoanAmortizationTable from "./LoanAmortizationTable.js";
import Footer from "./Footer.js";
import { NaveFloorPlanViewer } from "./NaveFloorPlanViewer.js";
import { ElectricitySupplyCard } from "./ElectricitySupplyCard.js";
import { ElectricityAssetTab } from "./ElectricityAssetTab.js";
import { TelecomInvoiceModal } from "./TelecomInvoiceModal.js";
import { OfficeInvoiceModal } from "./OfficeInvoiceModal.js";
import { formatNumber, cleanSpanishTitle } from "../lib/formatters.js";
import {
  calculateSpanishDistanceKm,
  calculateRequestedPallets,
  calculateExteriorTransportAccounting,
  calculateOwnVehicleFuelAccounting,
  FINISHED_PRODUCT_UNIT_WEIGHT_KG,
  roundCurrency2,
} from "../lib/spanishDistances.js";
import { OFFICE_STORE_CATALOG } from "../lib/officeStoreData.js";
import { resolveImageUrl, SVG_FALLBACK } from "../lib/imageAssets.js";
import { computeRentalInstallmentPeriod } from "../lib/rentalInvoicing.js";
import { authFetch } from "../lib/authHeaders.js";
import {
  getLoanScheduleSummary,
  getCachedLoanSchedule,
  fetchLoanScheduleOnDemand,
} from "../lib/loanSchedule.js";

// ================= MULTI-PRODUCT STUDENT STOCK TRANSFER HELPERS (PHASE M2) =================

type TransferItemLine = {
  id: string;
  itemKey: string;
  quantity: string | number;
};

type TransferCatalogUnit = "kg" | "u";

interface TransferCatalogOption {
  key: string;
  label: string;
  unit: TransferCatalogUnit;
  isKg: boolean;
}

const TRANSFER_LEVEL1_CATALOG: TransferCatalogOption[] = [
  { key: "ironKg", label: "Fragmentos de hierro", unit: "kg", isKg: true },
  { key: "plasticKg", label: "Pellets de plástico", unit: "kg", isKg: true },
  { key: "epoxiKg", label: "Pegamento epoxi", unit: "kg", isKg: true },
  { key: "varillas_punta_estrella", label: "Varillas con punta estrella", unit: "u", isKg: false },
  { key: "varillas_punta_plana", label: "Varillas con punta plana", unit: "u", isKg: false },
  { key: "destornilladores_punta_estrella", label: "Destornilladores con punta estrella", unit: "u", isKg: false },
  { key: "destornilladores_punta_plana", label: "Destornilladores con punta plana", unit: "u", isKg: false },
];

const TRANSFER_LEVEL23_CATALOG: TransferCatalogOption[] = [
  { key: "destornilladores_punta_estrella", label: "Destornilladores con punta estrella", unit: "u", isKg: false },
  { key: "destornilladores_punta_plana", label: "Destornilladores con punta plana", unit: "u", isKg: false },
];

const TRANSFER_CANONICAL_ALIAS_MAP: Record<string, string> = {
  varillas_punta_estrella: "varillas_punta_estrella",
  varillas_hierro_punta: "varillas_punta_estrella",
  varillas_punta_plana: "varillas_punta_plana",
  varillas_metal_punta: "varillas_punta_plana",
  destornilladores_punta_estrella: "destornilladores_punta_estrella",
  destornilladores_hierro: "destornilladores_punta_estrella",
  ironScrewdriversUnits: "destornilladores_punta_estrella",
  destornilladores_punta_plana: "destornilladores_punta_plana",
  destornilladores_metal: "destornilladores_punta_plana",
  metalScrewdriversUnits: "destornilladores_punta_plana",
  productos_ensamblados: "productos_ensamblados",
  producedScrewdriversUnits: "productos_ensamblados",
  ironKg: "ironKg",
  metalKg: "metalKg",
  plasticKg: "plasticKg",
  epoxiKg: "epoxiKg",
};

function getTransferCatalogForLevel(level?: number): TransferCatalogOption[] {
  return level === 1 ? TRANSFER_LEVEL1_CATALOG : TRANSFER_LEVEL23_CATALOG;
}

function normalizeTransferItemCanonicalKey(rawKey: string): string {
  const trimmed = String(rawKey || "").trim();
  return TRANSFER_CANONICAL_ALIAS_MAP[trimmed] || "";
}

function roundTransferKg3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function generateClientTransferIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `tstock_${crypto.randomUUID()}`;
  }
  let randHex = "";
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    randHex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  } else {
    randHex = Math.random().toString(36).slice(2, 12);
  }
  return `tstock_${Date.now().toString(36)}_${randHex}`;
}

function getStockForTransferCanonicalKey(
  stocks: Record<string, number>,
  canonicalKey: string
): number {
  return Number(stocks[canonicalKey] ?? 0) || 0;
}

interface TransferLineValidationResult {
  id: string;
  canonicalKey: string;
  isEmptyKey: boolean;
  isEmptyQty: boolean;
  isDuplicate: boolean;
  isIncompatibleAssembled: boolean;
  parsedQty: number;
  isKg: boolean;
  unit: TransferCatalogUnit;
  availableStock: number;
  error: string | null;
}

interface TransferShipmentValidationSummary {
  lineResults: TransferLineValidationResult[];
  hasErrors: boolean;
  hasDuplicates: boolean;
  firstError: string | null;
  totalKg: number;
  finishedUnits: number;
  totalWeightKg: number;
  validApiItems: Array<{ itemKey: string; quantity: number }>;
}

function validateTransferItemLines(
  lines: TransferItemLine[],
  allowedCatalog: TransferCatalogOption[],
  stocks: Record<string, number>
): TransferShipmentValidationSummary {
  const allowedKeys = new Set(allowedCatalog.map((opt) => opt.key));
  const catalogByKey = new Map(allowedCatalog.map((opt) => [opt.key, opt]));
  const canonicalCounts = new Map<string, number>();

  for (const line of lines) {
    const canonical = normalizeTransferItemCanonicalKey(line.itemKey);
    if (canonical) {
      canonicalCounts.set(canonical, (canonicalCounts.get(canonical) || 0) + 1);
    }
  }

  const hasAssembled = (canonicalCounts.get("productos_ensamblados") || 0) > 0;
  const hasSpecificScrewdriver =
    (canonicalCounts.get("destornilladores_punta_estrella") || 0) > 0 ||
    (canonicalCounts.get("destornilladores_punta_plana") || 0) > 0;

  let totalKg = 0;
  let finishedUnits = 0;
  let hasDuplicates = false;
  let firstError: string | null = null;
  const validApiItems: Array<{ itemKey: string; quantity: number }> = [];

  const lineResults: TransferLineValidationResult[] = lines.map((line) => {
    const rawKey = String(line.itemKey || "").trim();
    const isEmptyKey = !rawKey;
    const canonicalKey = normalizeTransferItemCanonicalKey(rawKey);
    const catalogOpt = catalogByKey.get(canonicalKey) || null;
    const isAllowed = Boolean(canonicalKey) && allowedKeys.has(canonicalKey);
    const isKg = catalogOpt ? catalogOpt.isKg : ["ironKg", "metalKg", "plasticKg", "epoxiKg"].includes(canonicalKey);
    const unit: TransferCatalogUnit = isKg ? "kg" : "u";
    const availableStock = canonicalKey ? getStockForTransferCanonicalKey(stocks, canonicalKey) : 0;

    const rawQtyStr =
      line.quantity === null || line.quantity === undefined
        ? ""
        : String(line.quantity).trim();
    const isEmptyQty = rawQtyStr === "";
    const parsedNum = isEmptyQty ? NaN : Number(rawQtyStr);
    const isDuplicate = Boolean(canonicalKey) && (canonicalCounts.get(canonicalKey) || 0) > 1;
    const isIncompatibleAssembled =
      hasAssembled &&
      hasSpecificScrewdriver &&
      (canonicalKey === "productos_ensamblados" ||
        canonicalKey === "destornilladores_punta_estrella" ||
        canonicalKey === "destornilladores_punta_plana");

    if (isDuplicate) hasDuplicates = true;

    let error: string | null = null;
    let parsedQty = 0;

    if (isEmptyKey) {
      error = "Selecciona un producto para esta línea.";
    } else if (!canonicalKey || !isAllowed) {
      error = "El producto seleccionado no está disponible para tu nivel.";
    } else if (isDuplicate) {
      error = `Producto duplicado (${catalogOpt?.label || canonicalKey}). Elimina la línea repetida o elige otro producto.`;
    } else if (isIncompatibleAssembled) {
      error = 'No se puede combinar "productos_ensamblados" con destornilladores específicos.';
    } else if (isEmptyQty) {
      error = "Introduce una cantidad mayor que 0.";
    } else if (!Number.isFinite(parsedNum) || parsedNum <= 0) {
      error = "La cantidad debe ser un número válido mayor que 0.";
    } else if (!isKg && !Number.isInteger(parsedNum)) {
      error = "La cantidad para productos por unidades debe ser un número entero positivo.";
    } else if (isKg && Math.abs(parsedNum * 1000 - Math.round(parsedNum * 1000)) > 1e-6) {
      error = "La cantidad en kg admite como máximo 3 decimales.";
    } else {
      parsedQty = isKg ? roundTransferKg3(parsedNum) : parsedNum;
      if (parsedQty <= 0) {
        error = "La cantidad debe ser mayor que 0.";
      } else if (parsedQty > availableStock) {
        error = isKg
          ? `Stock insuficiente (disponibles: ${formatNumber(availableStock)} kg).`
          : `Stock insuficiente (disponibles: ${formatNumber(availableStock, 0)} u.).`;
      } else {
        if (isKg) totalKg = roundTransferKg3(totalKg + parsedQty);
        else finishedUnits += parsedQty;
        validApiItems.push({ itemKey: canonicalKey, quantity: parsedQty });
      }
    }

    if (error && !firstError) firstError = error;

    return {
      id: line.id,
      canonicalKey,
      isEmptyKey,
      isEmptyQty,
      isDuplicate,
      isIncompatibleAssembled,
      parsedQty,
      isKg,
      unit,
      availableStock,
      error,
    };
  });

  if (lines.length === 0) {
    firstError = "Debes incluir al menos un producto en el envío.";
  }

  const totalWeightKg = roundCurrency2(
    totalKg + finishedUnits * FINISHED_PRODUCT_UNIT_WEIGHT_KG
  );

  return {
    lineResults,
    hasErrors: Boolean(firstError) || lines.length === 0,
    hasDuplicates,
    firstError,
    totalKg,
    finishedUnits,
    totalWeightKg,
    validApiItems,
  };
}

function buildTransferAttemptSignature(params: {
  senderId: string;
  recipientId: string;
  fromNaveId: string;
  destinationNaveId: string;
  transportMethod: string;
  items: Array<{ itemKey: string; quantity: number }>;
}): string {
  const sortedItems = [...params.items]
    .map((it) => ({
      itemKey: normalizeTransferItemCanonicalKey(it.itemKey) || it.itemKey,
      quantity: it.quantity,
    }))
    .sort((a, b) => a.itemKey.localeCompare(b.itemKey) || a.quantity - b.quantity)
    .map((it) => `${it.itemKey}:${it.quantity}`)
    .join("|");
  return `${params.senderId}::${params.recipientId}::${params.fromNaveId}::${params.destinationNaveId}::${params.transportMethod}::${sortedItems}`;
}

interface CompanyDashboardProps {
  currentUser: User;
  initialTab?:
    | "owned"
    | "rented"
    | "machinery"
    | "employees"
    | "obligations"
    | "loans"
    | "energia"
    | "telecom"
    | "muebles_informatica"
    | "inventory";
  onBackToHub: () => void;
  onGoToBank?: () => void;
  onUserBalanceUpdated?: (newBalance: number) => void;
}

interface CompanyDataResponse {
  company: {
    id: string;
    name: string;
    username: string;
    accountNumber: string;
    balance: number;
    role: string;
  };
  summary: {
    bankBalance: number;
    ownedPropertiesCount: number;
    rentedPropertiesCount: number;
    totalRealEstateAssetsValue: number;
    totalLandValue: number;
    totalBuildingValue: number;
    annualBuildingDepreciation: number;
    totalMachineryAssetsValue?: number;
    machineryCount?: number;
    totalObligationsPendingAmount?: number;
    totalLoansPendingAmount?: number;
    totalLoansPendingPrincipal?: number;
    totalPendingTaxAmount?: number;
    totalPendingObligations: number;
    totalMonthlyRentCommitments: number;
    activeLoansCount?: number;
    hiredEmployeesCount?: number;
  };
  acquisitions: PropertyAcquisition[];
  obligations: PaymentObligation[];
  rentalInvoices?: RentalInstallmentInvoice[];
  loans?: BankLoan[];
  machineryAcquisitions?: MachineryAcquisition[];
  purchasedVehicles?: PurchasedVehicle[];
  hiredEmployees?: HiredEmployee[];
  payrollRecords?: PayrollRecord[];
  taxObligations?: TaxObligation[];
  naveFloorPlans?: NaveFloorPlan[];
}

function buildInventoryDataFromSession(inv: RawMaterialInventory | null) {
  if (!inv) return null;
  const rawMaterials = {
    fragmentos_hierro_kg: inv.ironKg || 0,
    fragmentos_metal_kg: inv.metalKg || 0,
    pellets_plastico_kg: inv.plasticKg || 0,
    pegamento_epoxi_kg: inv.epoxiKg || 0,
  };
  const producedGoods = {
    rodProductionMode: (inv as any).rodProductionMode || null,
    varillas_punta: inv.producedRodsUnits || 0,
    varillas_punta_estrella: (inv as any).producedStarRodsUnits || (inv as any).producedIronRodsUnits || 0,
    varillas_punta_plana: (inv as any).producedFlatRodsUnits || (inv as any).producedMetalRodsUnits || 0,
    varillas_hierro_punta: (inv as any).producedStarRodsUnits || (inv as any).producedIronRodsUnits || 0,
    varillas_metal_punta: (inv as any).producedFlatRodsUnits || (inv as any).producedMetalRodsUnits || 0,
    productos_ensamblados: inv.producedScrewdriversUnits || 0,
    destornilladores_punta_estrella: (inv as any).starScrewdriversUnits || (inv as any).ironScrewdriversUnits || 0,
    destornilladores_punta_plana: (inv as any).flatScrewdriversUnits || (inv as any).metalScrewdriversUnits || 0,
    destornilladores_hierro: (inv as any).starScrewdriversUnits || (inv as any).ironScrewdriversUnits || 0,
    destornilladores_metal: (inv as any).flatScrewdriversUnits || (inv as any).metalScrewdriversUnits || 0,
    producedScrewdriversUnits: inv.producedScrewdriversUnits || 0,
  };
  return {
    inventory: inv,
    rawMaterials,
    producedGoods,
  };
}

function buildCompanyDataFromSession(
  session: StudentSessionData,
  currentUser: User,
): CompanyDataResponse {
  const acquisitions = session.company?.acquisitions || [];
  const machineryAcquisitions = session.company?.machinery || [];
  const hiredEmployees = session.company?.employees || [];
  const purchasedVehicles: PurchasedVehicle[] = [];
  const rentalInvoices = session.company?.rentalInvoices || [];
  const obligations = session.paymentObligations || [];
  const loans = session.loans || [];
  const user = session.user || currentUser;

  const ownedProperties = acquisitions.filter(
    (a) => a.operation === "compra",
  );
  const rentedProperties = acquisitions.filter(
    (a) => a.operation === "alquiler",
  );

  let totalRealEstateAssetsValue = 0;
  let totalLandValue = 0;
  let totalBuildingValue = 0;
  for (const prop of ownedProperties) {
    const base = prop.basePrice || 0;
    const landPart = (base * (prop.landPercentage || 0)) / 100;
    const buildingPart = base - landPart;
    totalRealEstateAssetsValue += base;
    totalLandValue += landPart;
    totalBuildingValue += buildingPart;
  }

  let totalMachineryAssetsValue = 0;
  for (const m of machineryAcquisitions) {
    totalMachineryAssetsValue += m.basePrice || 0;
  }

  const annualBuildingDepreciation = Number(
    (totalBuildingValue * 0.02).toFixed(2),
  );

  const pendingDebtObligations = obligations.filter(
    (o) => o.status === "pendiente" && o.type !== "cuota_alquiler",
  );
  const totalObligationsPendingAmount = Number(
    pendingDebtObligations
      .reduce((acc, o) => acc + (o.amount || 0), 0)
      .toFixed(2),
  );

  let totalLoansPendingAmount = 0;
  let totalLoansPendingPrincipal = 0;
  for (const loan of loans) {
    const loanSummary = getLoanScheduleSummary(loan);
    totalLoansPendingAmount += loanSummary.unpaidAmountSum;
    totalLoansPendingPrincipal += loanSummary.unpaidPrincipalSum;
  }
  totalLoansPendingAmount = Number(totalLoansPendingAmount.toFixed(2));
  totalLoansPendingPrincipal = Number(totalLoansPendingPrincipal.toFixed(2));

  const totalMonthlyRentCommitments = Number(
    rentedProperties
      .reduce((acc, r) => acc + (r.monthlyRent || 0), 0)
      .toFixed(2),
  );
  const totalPendingObligations = Number(
    (totalObligationsPendingAmount + totalLoansPendingAmount).toFixed(2),
  );

  return {
    company: {
      id: user.id,
      name: user.name,
      username: user.username,
      accountNumber: user.accountNumber,
      balance: user.balance,
      role: user.role,
    },
    summary: {
      bankBalance: user.balance,
      ownedPropertiesCount: ownedProperties.length,
      rentedPropertiesCount: rentedProperties.length,
      totalRealEstateAssetsValue: Number(
        totalRealEstateAssetsValue.toFixed(2),
      ),
      totalLandValue: Number(totalLandValue.toFixed(2)),
      totalBuildingValue: Number(totalBuildingValue.toFixed(2)),
      totalMachineryAssetsValue: Number(
        totalMachineryAssetsValue.toFixed(2),
      ),
      annualBuildingDepreciation,
      totalObligationsPendingAmount,
      totalLoansPendingAmount,
      totalLoansPendingPrincipal,
      totalPendingTaxAmount: 0,
      totalPendingObligations,
      totalMonthlyRentCommitments,
      activeLoansCount: loans.length,
      machineryCount: machineryAcquisitions.length,
      hiredEmployeesCount: hiredEmployees.filter(
        (e: any) => e.status !== "despedido",
      ).length,
    },
    acquisitions,
    obligations,
    rentalInvoices,
    loans,
    machineryAcquisitions,
    purchasedVehicles,
    hiredEmployees,
    naveFloorPlans: session.company?.floorPlans || [],
    payrollRecords: Array.isArray((session as any).payrollRecords)
      ? ((session as any).payrollRecords as PayrollRecord[])
      : Array.isArray((session.company as any)?.payrollRecords)
        ? ((session.company as any).payrollRecords as PayrollRecord[])
        : [],
    taxObligations: Array.isArray((session as any).taxObligations)
      ? ((session as any).taxObligations as TaxObligation[])
      : Array.isArray((session.company as any)?.taxObligations)
        ? ((session.company as any).taxObligations as TaxObligation[])
        : [],
  };
}

export function mergeSessionCompanyData(
  prev: CompanyDataResponse | null,
  session: StudentSessionData,
  activeUser: User,
): CompanyDataResponse {
  const computed = buildCompanyDataFromSession(session, activeUser);
  const isSameCompany = Boolean(prev && prev.company?.id === activeUser.id);
  const sessionHasPayrolls =
    Array.isArray((session as any).payrollRecords) ||
    Array.isArray((session.company as any)?.payrollRecords);
  const sessionHasTaxes =
    Array.isArray((session as any).taxObligations) ||
    Array.isArray((session.company as any)?.taxObligations);

  return {
    ...computed,
    payrollRecords: sessionHasPayrolls
      ? computed.payrollRecords || []
      : isSameCompany
        ? prev?.payrollRecords || []
        : [],
    taxObligations: sessionHasTaxes
      ? computed.taxObligations || []
      : isSameCompany
        ? prev?.taxObligations || []
        : [],
  };
}

export default function CompanyDashboard({
  currentUser,
  initialTab = "owned",
  onBackToHub,
  onGoToBank,
  onUserBalanceUpdated,
}: CompanyDashboardProps) {
  const { sessionData, isLoaded, isLoading: isSessionLoading, error: sessionError, lastSyncTimestamp, refreshSession, updateSessionData } = useStudentSession();
  const [data, setData] = useState<CompanyDataResponse | null>(() => {
    if (sessionData) {
      return buildCompanyDataFromSession(sessionData, currentUser);
    }
    return null;
  });
  const [loading, setLoading] = useState<boolean>(!sessionData && isSessionLoading);
  const rentalInvoiceByObligationId = useMemo(() => {
    const map = new Map<string, RentalInstallmentInvoice>();
    for (const inv of data?.rentalInvoices || []) {
      if (inv?.obligationId && !map.has(inv.obligationId)) {
        map.set(inv.obligationId, inv);
      }
    }
    return map;
  }, [data?.rentalInvoices]);
  const fallbackAttemptedRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [payingObligationId, setPayingObligationId] = useState<string | null>(
    null,
  );
  const [payingTaxId, setPayingTaxId] = useState<string | null>(null);
  const [updatingEmpId, setUpdatingEmpId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<
    | "owned"
    | "rented"
    | "machinery"
    | "vehicles"
    | "employees"
    | "obligations"
    | "loans"
    | "energia"
    | "telecom"
    | "muebles_informatica"
    | "inventory"
  >(initialTab);
  const [employeesSubTab, setEmployeesSubTab] = useState<"current" | "history">(
    "current",
  );
  const payrollHistoryCacheRef = useRef<Map<string, PayrollRecord[]>>(
    new Map(),
  );
  const handleUnfilteredPayrollsLoaded = useCallback(
    (records: PayrollRecord[], forStudentId: string) => {
      if (activeUserIdRef.current !== forStudentId) return;
      setData((prev) => {
        if (!prev || prev.company?.id !== forStudentId) return prev;
        return {
          ...prev,
          payrollRecords: records,
        };
      });
    },
    [],
  );

  const VEHICLES_CACHE_KEY = "fleet";
  const initialCachedVehicles = currentUser?.id
    ? getCachedModuleData<PurchasedVehicle[]>(
        "vehicles",
        VEHICLES_CACHE_KEY,
        currentUser.id,
        { ttlMs: VEHICLES_MODULE_CACHE_TTL_MS },
      )
    : undefined;

  const [modularVehicles, setModularVehicles] = useState<PurchasedVehicle[]>(
    () => initialCachedVehicles ?? [],
  );
  const [vehiclesLoaded, setVehiclesLoaded] = useState<boolean>(() =>
    Boolean(initialCachedVehicles),
  );
  const [isVehiclesLoading, setIsVehiclesLoading] = useState<boolean>(false);
  const [vehiclesError, setVehiclesError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const activeUserIdRef = useRef(currentUser?.id || "");
  activeUserIdRef.current = currentUser?.id || "";

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadVehicles = useCallback(
    async (forceRefresh = false): Promise<PurchasedVehicle[] | null> => {
      const targetUserId = currentUser?.id;
      const sessionToken = currentUser?.sessionToken;
      if (!targetUserId) {
        setModularVehicles([]);
        setVehiclesLoaded(false);
        setIsVehiclesLoading(false);
        setVehiclesError("Sesión de usuario no disponible.");
        return null;
      }

      if (!forceRefresh) {
        const cached = getCachedModuleData<PurchasedVehicle[]>(
          "vehicles",
          VEHICLES_CACHE_KEY,
          targetUserId,
          { ttlMs: VEHICLES_MODULE_CACHE_TTL_MS },
        );
        if (cached !== undefined) {
          if (isMountedRef.current && activeUserIdRef.current === targetUserId) {
            setModularVehicles(cached);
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
          module: "vehicles",
          key: VEHICLES_CACHE_KEY,
          ttlMs: VEHICLES_MODULE_CACHE_TTL_MS,
          forceRefresh,
          fetcher: async () => {
            const res = await authFetch(
              `/api/student/vehicles?studentId=${encodeURIComponent(targetUserId)}`,
              {},
              sessionToken,
            );
            const contentType = res.headers.get("content-type") || "";
            const payload = contentType.includes("application/json")
              ? await res.json().catch(() => ({}))
              : {};

            if (!res.ok || !payload?.success || !Array.isArray(payload?.vehicles)) {
              throw new Error(
                payload?.error ||
                  `No se pudieron cargar los vehículos (HTTP ${res.status}).`,
              );
            }
            return payload.vehicles as PurchasedVehicle[];
          },
        });

        if (isMountedRef.current && activeUserIdRef.current === targetUserId) {
          setModularVehicles(freshVehicles);
          setVehiclesLoaded(true);
          setVehiclesError(null);
        }
        return freshVehicles;
      } catch (err: any) {
        console.error("[CompanyDashboard] Error cargando flota modular:", err);
        if (isMountedRef.current && activeUserIdRef.current === targetUserId) {
          setVehiclesError(
            err?.message || "No se pudo cargar tu flota de vehículos.",
          );
        }
        return null;
      } finally {
        if (isMountedRef.current && activeUserIdRef.current === targetUserId) {
          setIsVehiclesLoading(false);
        }
      }
    },
    [currentUser?.id, currentUser?.sessionToken],
  );

  const handleRetryVehicles = useCallback(() => {
    void loadVehicles(true);
  }, [loadVehicles]);

  const handleAssignVehicleWarehouse = async (
    vehicleId: string,
    warehouseIndex?: number,
    propertyId?: string,
    propertyTitle?: string,
    warehouseName?: string,
  ) => {
    try {
      const res = await authFetch(
        `/api/student/vehicles/${vehicleId}/assign-warehouse`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            warehouseIndex,
            propertyId,
            propertyTitle,
            warehouseName,
          }),
        },
        currentUser.sessionToken,
      );
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) {
        setError(result.error || "Error al asignar almacén al vehículo");
        return;
      }
      invalidateModule("vehicles", currentUser.id);
      await loadVehicles(true);
      if (!sessionData) {
        fetchCompanyData(true);
      }
    } catch (err) {
      console.error("Error assigning vehicle warehouse:", err);
    }
  };
  const [activeDocumentModal, setActiveDocumentModal] =
    useState<DocumentViewerData | null>(null);

  // Raw Materials & Inventory State
  const [inventoryData, setInventoryData] = useState<{
    rawMaterials?: { [key: string]: number };
    producedGoods?: { [key: string]: number };
    inventory?: RawMaterialInventory;
    machineryStatuses?: any[];
  } | null>(null);
  const [userOrders, setUserOrders] = useState<RawMaterialOrder[]>([]);
  const [isRefreshingInventory, setIsRefreshingInventory] = useState(false);
  const [inventoryRefreshError, setInventoryRefreshError] = useState<string | null>(null);
  const isFetchingInventoryRef = useRef(false);
  const lastInventorySyncAtRef = useRef<number>(0);

  // Inventory Transfer Modal State
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);

  const needsVehiclesData =
    activeTab === "machinery" ||
    activeTab === "inventory" ||
    activeTab === "employees" ||
    activeTab === "vehicles" ||
    isTransferModalOpen;

  useEffect(() => {
    if (!currentUser?.id) {
      setModularVehicles([]);
      setVehiclesLoaded(false);
      setIsVehiclesLoading(false);
      setVehiclesError(null);
      return;
    }

    const cached = getCachedModuleData<PurchasedVehicle[]>(
      "vehicles",
      VEHICLES_CACHE_KEY,
      currentUser.id,
      { ttlMs: VEHICLES_MODULE_CACHE_TTL_MS },
    );

    if (cached !== undefined) {
      setModularVehicles(cached);
      setVehiclesLoaded(true);
      setVehiclesError(null);
      setIsVehiclesLoading(false);
      return;
    }

    setModularVehicles([]);
    setVehiclesLoaded(false);

    if (needsVehiclesData) {
      void loadVehicles(false);
    } else {
      setIsVehiclesLoading(false);
    }
  }, [currentUser?.id, needsVehiclesData, loadVehicles]);
  const [transferMode, setTransferMode] = useState<'alumno' | 'nave'>('alumno');
  const [fromNaveId, setFromNaveId] = useState<string>('');
  const [toNaveId, setToNaveId] = useState<string>('');
  const [studentsList, setStudentsList] = useState<
    Array<{
      id: string;
      name: string;
      username: string;
      level: number;
      warehouses?: Array<{ id: string; title: string; type: string; address: string; hasForklift?: boolean }>;
    }>
  >([]);
  const [transferRecipientId, setTransferRecipientId] = useState("");
  const [recipientSearch, setRecipientSearch] = useState("");
  const [selectedRecipient, setSelectedRecipient] = useState<{
    id: string;
    name: string;
    username: string;
    level: number;
    warehouses?: Array<{ id: string; title: string; type: string; address: string; hasForklift?: boolean }>;
  } | null>(null);
  const [transferDestinationNaveId, setTransferDestinationNaveId] = useState("");
  const [showRecipientDropdown, setShowRecipientDropdown] = useState(false);
  const [transferItemKey, setTransferItemKey] = useState(
    "destornilladores_hierro",
  );
  const [transferQuantity, setTransferQuantity] = useState<number | string>(
    100,
  );
  const [transferTransportMethod, setTransferTransportMethod] = useState<
    "propio" | "exterior"
  >("exterior");
  const transferLineSeqRef = useRef(0);
  const createEmptyTransferLine = (itemKey = ""): TransferItemLine => {
    transferLineSeqRef.current += 1;
    return {
      id: `tline_${transferLineSeqRef.current}`,
      itemKey,
      quantity: "",
    };
  };
  const [transferItems, setTransferItems] = useState<TransferItemLine[]>([
    { id: "tline_init", itemKey: "", quantity: "" },
  ]);
  const [transferLinesDirty, setTransferLinesDirty] = useState<Record<string, boolean>>({});
  const [transferAttemptedSubmit, setTransferAttemptedSubmit] = useState(false);
  const isTransferSubmittingRef = useRef(false);
  const transferIdempotencyRef = useRef<{ signature: string; key: string } | null>(null);
  const transferCloseTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (transferCloseTimerRef.current !== null) {
        window.clearTimeout(transferCloseTimerRef.current);
        transferCloseTimerRef.current = null;
      }
    };
  }, []);
  const [isTransferring, setIsTransferring] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [transferSuccess, setTransferSuccess] = useState<string | null>(null);
  const [isLoadingStudentsList, setIsLoadingStudentsList] = useState(false);
  const [studentsListError, setStudentsListError] = useState<string | null>(null);
  const studentsListLoadedRef = useRef(false);
  const studentsListPromiseRef = useRef<Promise<void> | null>(null);

  // Employee Dismissal & Finiquito State
  const [dismissModalEmployee, setDismissModalEmployee] = useState<HiredEmployee | null>(null);
  const [dismissModalLoading, setDismissModalLoading] = useState(false);
  const [dismissModalSubmitting, setDismissModalSubmitting] = useState(false);
  const [dismissModalError, setDismissModalError] = useState<string | null>(null);
  const [dismissFiniquitoPreview, setDismissFiniquitoPreview] = useState<FiniquitoData | null>(null);
  const [dismissSuccessMessage, setDismissSuccessMessage] = useState<string | null>(null);

  const fetchStudentsList = async (force = false): Promise<void> => {
    if (!force && studentsListLoadedRef.current) {
      return;
    }
    if (studentsListPromiseRef.current) {
      if (force) {
        try {
          await studentsListPromiseRef.current;
        } catch {
          // Proceed with forced retry
        }
        return fetchStudentsList(true);
      }
      return studentsListPromiseRef.current;
    }

    const runFetch = (async () => {
      setIsLoadingStudentsList(true);
      setStudentsListError(null);
      try {
        const res = await authFetch("/api/students-list", {}, currentUser.sessionToken);
        const contentType = res.headers.get("content-type") || "";
        const data = contentType.includes("application/json")
          ? await res.json().catch(() => ({}))
          : {};
        if (!res.ok || !Array.isArray(data.students)) {
          throw new Error(
            data?.error || "No se pudo cargar la lista de alumnos destinatarios.",
          );
        }
        studentsListLoadedRef.current = true;
        setStudentsList(
          data.students.filter(
            (s: any) => String(s.id) !== String(currentUser.id),
          ),
        );
      } catch (e: any) {
        console.error("Error cargando lista de alumnos:", e);
        setStudentsListError(
          e?.message || "Error al cargar la lista de alumnos destinatarios.",
        );
      } finally {
        setIsLoadingStudentsList(false);
        studentsListPromiseRef.current = null;
      }
    })();

    studentsListPromiseRef.current = runFetch;
    return runFetch;
  };

  const [isUpdatingRodMode, setIsUpdatingRodMode] = useState(false);

  const handleSetRodProductionMode = async (mode: 'estrella' | 'plana') => {
    try {
      setIsUpdatingRodMode(true);
      setInventoryRefreshError(null);
      const res = await authFetch('/api/raw-materials/rod-production-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: currentUser.id, mode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data?.error || 'Error al cambiar el modo de producción de varillas.');
      }
      setInventoryData((prev: any) => ({
        ...prev,
        inventory: data.inventory || prev?.inventory,
        rawMaterials: data.rawMaterials || prev?.rawMaterials,
        producedGoods: data.producedGoods || prev?.producedGoods,
      }));
      lastInventorySyncAtRef.current = Date.now();
      if (updateSessionData && data.inventory) {
        updateSessionData((prev) => ({
          ...prev,
          inventory: data.inventory,
        }));
      }
    } catch (e: any) {
      console.error('Error al cambiar modo de producción de varillas:', e);
      setInventoryRefreshError(e?.message || 'Error al cambiar el modo de producción de varillas.');
    } finally {
      setIsUpdatingRodMode(false);
    }
  };

  const getNaveId = (nave: any): string => {
    if (!nave) return '';
    return String(nave.id ?? nave.propertyId ?? '').trim();
  };

  const handleFromNaveChange = (newFromId: string, naves: any[]) => {
    const normFrom = String(newFromId).trim();
    setFromNaveId(normFrom);
    const normTo = String(toNaveId).trim();
    if (normTo === normFrom || !naves.some(n => getNaveId(n) === normTo)) {
      const alternativeNave = naves.find(n => getNaveId(n) !== normFrom);
      setToNaveId(alternativeNave ? getNaveId(alternativeNave) : '');
    }
  };

  useEffect(() => {
    const userNaves = (data?.acquisitions || []).filter(a =>
      ['nave_industrial', 'almacen', 'almacen_logistico', 'industrial'].includes((a.propertyType || a.type || '').toLowerCase()) ||
      (a.propertyTitle || a.title || '').toLowerCase().includes('nave') ||
      (a.propertyTitle || a.title || '').toLowerCase().includes('almacén') ||
      (a.propertyTitle || a.title || '').toLowerCase().includes('almacen')
    );

    if (userNaves.length === 0) {
      if (fromNaveId !== '') setFromNaveId('');
      if (toNaveId !== '') setToNaveId('');
      return;
    }

    const validNaveIds = new Set(userNaves.map(n => getNaveId(n)));
    let currentFrom = String(fromNaveId).trim();

    if (!validNaveIds.has(currentFrom)) {
      currentFrom = getNaveId(userNaves[0]);
      setFromNaveId(currentFrom);
      const nextTo = userNaves.find(n => getNaveId(n) !== currentFrom);
      setToNaveId(nextTo ? getNaveId(nextTo) : '');
    } else {
      const currentTo = String(toNaveId).trim();
      if (currentTo === currentFrom || !validNaveIds.has(currentTo)) {
        const nextTo = userNaves.find(n => getNaveId(n) !== currentFrom);
        setToNaveId(nextTo ? getNaveId(nextTo) : '');
      }
    }
  }, [data?.acquisitions]);

  const clearTransferCloseTimer = () => {
    if (transferCloseTimerRef.current !== null) {
      window.clearTimeout(transferCloseTimerRef.current);
      transferCloseTimerRef.current = null;
    }
  };

  const resetAlumnoTransferLinesAndIdempotency = () => {
    setTransferItems([createEmptyTransferLine("")]);
    setTransferLinesDirty({});
    setTransferAttemptedSubmit(false);
    transferIdempotencyRef.current = null;
  };

  const handleCloseTransferModal = () => {
    clearTransferCloseTimer();
    setIsTransferModalOpen(false);
    setTransferError(null);
    setTransferSuccess(null);
    resetAlumnoTransferLinesAndIdempotency();
  };

  const computeTransferStocksForOriginNave = (selectedOriginNaveId: string): Record<string, number> => {
    const currentUserNaves = (data?.acquisitions || []).filter(a =>
      ['nave_industrial', 'almacen', 'almacen_logistico', 'industrial'].includes((a.propertyType || a.type || '').toLowerCase()) ||
      (a.propertyTitle || a.title || '').toLowerCase().includes('nave') ||
      (a.propertyTitle || a.title || '').toLowerCase().includes('almacén') ||
      (a.propertyTitle || a.title || '').toLowerCase().includes('almacen')
    );

    const fromNaveInv = selectedOriginNaveId
      ? (inventoryData?.inventory?.naveInventories?.[selectedOriginNaveId] || null)
      : null;

    let varillasEstrellaStock = 0;
    let varillasPlanaStock = 0;
    let destEstrellaStock = 0;
    let destPlanaStock = 0;
    let ironKgStock = 0;
    let metalKgStock = 0;
    let plasticKgStock = 0;
    let epoxiKgStock = 0;

    if (fromNaveInv) {
      ironKgStock = fromNaveInv.ironKg || 0;
      metalKgStock = fromNaveInv.metalKg || 0;
      plasticKgStock = fromNaveInv.plasticKg || 0;
      epoxiKgStock = fromNaveInv.epoxiKg || 0;
      varillasEstrellaStock = (fromNaveInv as any).producedStarRodsUnits ?? (fromNaveInv as any).producedIronRodsUnits ?? 0;
      varillasPlanaStock = (fromNaveInv as any).producedFlatRodsUnits ?? (fromNaveInv as any).producedMetalRodsUnits ?? 0;
      destEstrellaStock = (fromNaveInv as any).starScrewdriversUnits ?? (fromNaveInv as any).ironScrewdriversUnits ?? 0;
      destPlanaStock = (fromNaveInv as any).flatScrewdriversUnits ?? (fromNaveInv as any).metalScrewdriversUnits ?? 0;

      // Fallback if individual nave breakdown shows 0 but stock exists in default_nave or producedGoods
      if (destEstrellaStock === 0 && destPlanaStock === 0) {
        const defInv = inventoryData?.inventory?.naveInventories?.['default_nave'];
        if (defInv) {
          destEstrellaStock = (defInv as any).starScrewdriversUnits ?? (defInv as any).ironScrewdriversUnits ?? 0;
          destPlanaStock = (defInv as any).flatScrewdriversUnits ?? (defInv as any).metalScrewdriversUnits ?? 0;
        }
      }
      if (destEstrellaStock === 0 && destPlanaStock === 0 && (fromNaveInv as any).producedScrewdriversUnits) {
        destEstrellaStock = (fromNaveInv as any).producedScrewdriversUnits;
      }
      if (destEstrellaStock === 0 && destPlanaStock === 0 && (!currentUserNaves || currentUserNaves.length <= 1)) {
        destEstrellaStock =
          inventoryData?.producedGoods?.destornilladores_punta_estrella ??
          inventoryData?.producedGoods?.destornilladores_hierro ??
          (inventoryData?.inventory as any)?.starScrewdriversUnits ??
          (inventoryData?.inventory as any)?.ironScrewdriversUnits ??
          0;
        destPlanaStock =
          inventoryData?.producedGoods?.destornilladores_punta_plana ??
          inventoryData?.producedGoods?.destornilladores_metal ??
          (inventoryData?.inventory as any)?.flatScrewdriversUnits ??
          (inventoryData?.inventory as any)?.metalScrewdriversUnits ??
          0;
      }
    } else {
      varillasEstrellaStock =
        inventoryData?.producedGoods?.varillas_punta_estrella ??
        inventoryData?.producedGoods?.varillas_hierro_punta ??
        inventoryData?.inventory?.producedStarRodsUnits ??
        inventoryData?.inventory?.producedIronRodsUnits ??
        0;
      varillasPlanaStock =
        inventoryData?.producedGoods?.varillas_punta_plana ??
        inventoryData?.producedGoods?.varillas_metal_punta ??
        inventoryData?.inventory?.producedFlatRodsUnits ??
        inventoryData?.inventory?.producedMetalRodsUnits ??
        0;

      if (inventoryData?.producedGoods) {
        destEstrellaStock =
          inventoryData.producedGoods.destornilladores_punta_estrella ??
          inventoryData.producedGoods.destornilladores_hierro ??
          (inventoryData.inventory as any)?.starScrewdriversUnits ??
          (inventoryData.inventory as any)?.ironScrewdriversUnits ??
          0;
        destPlanaStock =
          inventoryData.producedGoods.destornilladores_punta_plana ??
          inventoryData.producedGoods.destornilladores_metal ??
          (inventoryData.inventory as any)?.flatScrewdriversUnits ??
          (inventoryData.inventory as any)?.metalScrewdriversUnits ??
          0;
        if (
          inventoryData.producedGoods.producedScrewdriversUnits &&
          destEstrellaStock === 0 &&
          destPlanaStock === 0
        ) {
          destEstrellaStock =
            inventoryData.producedGoods.producedScrewdriversUnits;
        }
      } else {
        const deliveredBoughtOrders = (userOrders || []).filter(
          (o) =>
            o.studentId === currentUser.id &&
            ["entregado", "finalizado", "facturado"].includes(
              o.status,
            ),
        );

        deliveredBoughtOrders.forEach((ord) => {
          if (ord.items && ord.items.length > 0) {
            ord.items.forEach((it) => {
              const titleLower = (
                it.materialTitle ||
                it.title ||
                ""
              ).toLowerCase();
              if (
                titleLower.includes("plana") ||
                titleLower.includes("metal") ||
                it.materialType === "metal"
              ) {
                destPlanaStock += it.quantity || 0;
              } else {
                destEstrellaStock += it.quantity || 0;
              }
            });
          } else {
            const titleLower = (
              ord.materialTitle || ""
            ).toLowerCase();
            if (
              titleLower.includes("plana") ||
              titleLower.includes("metal") ||
              ord.materialType === "metal"
            ) {
              destPlanaStock += ord.quantity || 0;
            } else {
              destEstrellaStock += ord.quantity || 0;
            }
          }
        });
      }

      ironKgStock =
        inventoryData?.rawMaterials?.fragmentos_hierro_kg ??
        inventoryData?.inventory?.ironKg ??
        0;
      metalKgStock =
        inventoryData?.rawMaterials?.fragmentos_metal_kg ??
        inventoryData?.inventory?.metalKg ??
        0;
      plasticKgStock =
        inventoryData?.rawMaterials?.pellets_plastico_kg ??
        inventoryData?.inventory?.plasticKg ??
        0;
      epoxiKgStock =
        inventoryData?.rawMaterials?.pegamento_epoxi_kg ??
        inventoryData?.inventory?.epoxiKg ??
        0;
    }

    return {
      ironKg: ironKgStock,
      metalKg: metalKgStock,
      plasticKg: plasticKgStock,
      epoxiKg: epoxiKgStock,
      varillas_punta_estrella: varillasEstrellaStock,
      varillas_punta_plana: varillasPlanaStock,
      destornilladores_punta_estrella: destEstrellaStock,
      destornilladores_punta_plana: destPlanaStock,
      productos_ensamblados: destEstrellaStock + destPlanaStock,
    };
  };

  const handleOpenTransferModal = (initialFromNaveId?: string, mode?: "alumno" | "nave") => {
    clearTransferCloseTimer();
    const targetMode = mode || "alumno";
    if (targetMode === "alumno") {
      fetchStudentsList();
    }
    setRecipientSearch("");
    setSelectedRecipient(null);
    setShowRecipientDropdown(false);
    setTransferRecipientId("");
    setTransferMode(targetMode);

    const userNaves = (data?.acquisitions || []).filter(a =>
      ['nave_industrial', 'almacen', 'almacen_logistico', 'industrial'].includes((a.propertyType || a.type || '').toLowerCase()) ||
      (a.propertyTitle || a.title || '').toLowerCase().includes('nave') ||
      (a.propertyTitle || a.title || '').toLowerCase().includes('almacén') ||
      (a.propertyTitle || a.title || '').toLowerCase().includes('almacen')
    );

    if (userNaves.length > 0) {
      const normInitialFrom = initialFromNaveId ? String(initialFromNaveId).trim() : '';
      const selectedFrom = (normInitialFrom && userNaves.some(n => getNaveId(n) === normInitialFrom))
        ? normInitialFrom
        : getNaveId(userNaves[0]);
      setFromNaveId(selectedFrom);
      const availableToNaves = userNaves.filter(n => getNaveId(n) !== selectedFrom);
      if (availableToNaves.length > 0) {
        setToNaveId(getNaveId(availableToNaves[0]));
      } else {
        setToNaveId('');
      }
    } else {
      setFromNaveId('');
      setToNaveId('');
    }

    if (currentUser.level === 1) {
      setTransferItemKey("ironKg");
    } else {
      const normInitialFrom = initialFromNaveId ? String(initialFromNaveId).trim() : '';
      const selectedFrom = userNaves.length > 0 ? ((normInitialFrom && userNaves.some(n => getNaveId(n) === normInitialFrom)) ? normInitialFrom : getNaveId(userNaves[0])) : '';
      const fromInv = selectedFrom ? (inventoryData?.inventory?.naveInventories?.[selectedFrom] || inventoryData?.inventory?.naveInventories?.['default_nave']) : null;
      const starStock = (fromInv as any)?.starScrewdriversUnits ?? (fromInv as any)?.ironScrewdriversUnits ?? (inventoryData?.producedGoods?.destornilladores_punta_estrella || 0);
      const flatStock = (fromInv as any)?.flatScrewdriversUnits ?? (fromInv as any)?.metalScrewdriversUnits ?? (inventoryData?.producedGoods?.destornilladores_punta_plana || 0);
      if (starStock === 0 && flatStock > 0) {
        setTransferItemKey("destornilladores_punta_plana");
      } else {
        setTransferItemKey("destornilladores_punta_estrella");
      }
    }

    // Initialize student multi-line mode cleanly with a single empty line and fresh idempotency state
    resetAlumnoTransferLinesAndIdempotency();

    setIsTransferModalOpen(true);
    setTransferError(null);
    setTransferSuccess(null);
  };

  const handleAddTransferItemLine = () => {
    const allowedCatalog = getTransferCatalogForLevel(currentUser.level);
    if (transferItems.length >= allowedCatalog.length) return;
    const usedCanonical = new Set(
      transferItems.map((it) => normalizeTransferItemCanonicalKey(it.itemKey)).filter(Boolean)
    );
    const nextAvailable = allowedCatalog.find((opt) => !usedCanonical.has(opt.key));
    setTransferItems((prev) => [
      ...prev,
      createEmptyTransferLine(nextAvailable ? nextAvailable.key : ""),
    ]);
    setTransferError(null);
  };

  const handleUpdateTransferItemLine = (
    lineId: string,
    patch: Partial<Pick<TransferItemLine, "itemKey" | "quantity">>
  ) => {
    setTransferItems((prev) =>
      prev.map((line) => (line.id === lineId ? { ...line, ...patch } : line))
    );
    setTransferLinesDirty((prev) => ({ ...prev, [lineId]: true }));
    setTransferError(null);
  };

  const handleRemoveTransferItemLine = (lineId: string) => {
    setTransferItems((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((line) => line.id !== lineId);
    });
    setTransferLinesDirty((prev) => {
      if (!prev[lineId]) return prev;
      const next = { ...prev };
      delete next[lineId];
      return next;
    });
    setTransferError(null);
  };

  const handleExecuteTransfer = async () => {
    if (isTransferSubmittingRef.current || isTransferring) return;
    setTransferError(null);
    setTransferSuccess(null);

    if (transferMode === 'nave') {
      const qty = Number(transferQuantity);
      if (isNaN(qty) || qty <= 0) {
        setTransferError("Por favor introduce una cantidad válida mayor a 0.");
        return;
      }

      const normFrom = String(fromNaveId).trim();
      const normTo = String(toNaveId).trim();

      if (!normFrom || !normTo) {
        setTransferError("Por favor selecciona la nave de origen y la nave de destino.");
        return;
      }
      if (normFrom === normTo) {
        setTransferError("La nave de origen y la nave de destino deben ser diferentes.");
        return;
      }

      isTransferSubmittingRef.current = true;
      setIsTransferring(true);
      try {
        const res = await authFetch("/api/inventory/transfer-nave-stock", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            studentId: currentUser.id,
            fromNaveId: normFrom,
            toNaveId: normTo,
            itemKey: transferItemKey,
            quantity: qty,
            transportMethod: transferTransportMethod,
          }),
        }, currentUser.sessionToken);

        const result = await res.json();
        if (res.ok && result.success) {
          setTransferSuccess(result.message);
          if (sessionData && refreshSession) {
            await refreshSession();
          } else {
            fetchInventoryData();
            fetchCompanyData(true);
          }
          if (typeof result.newBalance === "number") {
            onUserBalanceUpdated?.(result.newBalance);
          }
          clearTransferCloseTimer();
          transferCloseTimerRef.current = window.setTimeout(() => {
            transferCloseTimerRef.current = null;
            setIsTransferModalOpen(false);
            setTransferSuccess(null);
          }, 1800);
        } else {
          setTransferError(
            result.error || "Error procesando el traslado de existencias.",
          );
        }
      } catch (err) {
        setTransferError("Error de red al realizar el traslado de existencias.");
      } finally {
        isTransferSubmittingRef.current = false;
        setIsTransferring(false);
      }
      return;
    }

    // Mode 'alumno': multi-product shipment using items[] + explicit idempotency key
    setTransferAttemptedSubmit(true);

    const normRecipientId = String(transferRecipientId || "").trim();
    if (!normRecipientId) {
      setTransferError("Por favor selecciona el alumno destinatario.");
      return;
    }
    if (normRecipientId === String(currentUser.id).trim()) {
      setTransferError("No puedes enviarte existencias a ti mismo.");
      return;
    }
    if (transferTransportMethod !== "exterior" && transferTransportMethod !== "propio") {
      setTransferError("Por favor selecciona un método de transporte válido.");
      return;
    }

    const normFromNave = String(fromNaveId || "").trim();
    const normDestNave = String(transferDestinationNaveId || "").trim();
    const allowedCatalog = getTransferCatalogForLevel(currentUser.level);
    const originStocks = computeTransferStocksForOriginNave(normFromNave);
    const validation = validateTransferItemLines(transferItems, allowedCatalog, originStocks);

    if (validation.hasErrors) {
      setTransferError(
        validation.firstError || "Revisa los productos y cantidades del envío antes de confirmar."
      );
      return;
    }

    const attemptSignature = buildTransferAttemptSignature({
      senderId: String(currentUser.id),
      recipientId: normRecipientId,
      fromNaveId: normFromNave,
      destinationNaveId: normDestNave,
      transportMethod: transferTransportMethod,
      items: validation.validApiItems,
    });

    let idempotencyKey: string;
    if (
      transferIdempotencyRef.current &&
      transferIdempotencyRef.current.signature === attemptSignature
    ) {
      // Reuse exact same key when retrying identical operation (e.g. after network error/timeout)
      idempotencyKey = transferIdempotencyRef.current.key;
    } else {
      idempotencyKey = generateClientTransferIdempotencyKey();
      transferIdempotencyRef.current = {
        signature: attemptSignature,
        key: idempotencyKey,
      };
    }

    isTransferSubmittingRef.current = true;
    setIsTransferring(true);
    try {
      const payload = {
        senderId: currentUser.id,
        recipientId: normRecipientId,
        fromNaveId: normFromNave || undefined,
        destinationNaveId: normDestNave || undefined,
        transportMethod: transferTransportMethod,
        idempotencyKey,
        items: validation.validApiItems,
      };

      const res = await authFetch("/api/inventory/transfer-stock", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-idempotency-key": idempotencyKey,
        },
        body: JSON.stringify(payload),
      }, currentUser.sessionToken);

      const result = await res.json();
      if (res.ok && result.success) {
        transferIdempotencyRef.current = null;
        setTransferSuccess(result.message);
        if (sessionData && refreshSession) {
          await refreshSession();
        } else {
          fetchInventoryData();
          fetchCompanyData(true);
        }
        if (typeof result.newBalance === "number") {
          onUserBalanceUpdated?.(result.newBalance);
        }
        clearTransferCloseTimer();
        transferCloseTimerRef.current = window.setTimeout(() => {
          transferCloseTimerRef.current = null;
          setIsTransferModalOpen(false);
          setTransferSuccess(null);
          resetAlumnoTransferLinesAndIdempotency();
        }, 1800);
      } else {
        // Clear key on definitive 4xx rejection; keep it on 5xx where outcome may be unknown
        if (res.status >= 400 && res.status < 500) {
          transferIdempotencyRef.current = null;
        }
        setTransferError(
          result.error || "Error procesando el traslado de existencias.",
        );
      }
    } catch (err) {
      // Network error / timeout: outcome is unknown, keep transferIdempotencyRef intact for safe retry
      setTransferError("Error de red al realizar el envío de existencias. Puedes reintentar la operación de forma segura.");
    } finally {
      isTransferSubmittingRef.current = false;
      setIsTransferring(false);
    }
  };

  const fetchInventoryData = async () => {
    if (isFetchingInventoryRef.current) return;
    isFetchingInventoryRef.current = true;
    setIsRefreshingInventory(true);
    setInventoryRefreshError(null);
    try {
      const [res, ordersRes] = await Promise.all([
        authFetch(`/api/raw-materials/inventory?studentId=${encodeURIComponent(currentUser.id)}`, {}, currentUser.sessionToken),
        authFetch(`/api/raw-materials/orders?studentId=${encodeURIComponent(currentUser.id)}`, {}, currentUser.sessionToken),
      ]);
      const invContentType = res.headers.get("content-type") || "";
      const json = invContentType.includes("application/json")
        ? await res.json().catch(() => ({}))
        : {};

      if (!res.ok || json.success === false) {
        throw new Error(
          json?.error || "Error al calcular y actualizar las existencias en el servidor.",
        );
      }

      let nextOrders: RawMaterialOrder[] | null = null;
      if (ordersRes.ok) {
        const ordContentType = ordersRes.headers.get("content-type") || "";
        const ordersJson = ordContentType.includes("application/json")
          ? await ordersRes.json().catch(() => ({}))
          : {};
        if (ordersJson.orders) {
          nextOrders = ordersJson.orders;
          setUserOrders(ordersJson.orders);
        }
      }

      setInventoryData(json);
      lastInventorySyncAtRef.current = Date.now();

      if (updateSessionData && json.inventory) {
        updateSessionData((prev) => ({
          ...prev,
          inventory: json.inventory,
          rawMaterialOrders: nextOrders ?? prev.rawMaterialOrders,
          company: Array.isArray(json.machineryStatuses)
            ? {
                ...prev.company,
                machinery: prev.company.machinery.map((m) => {
                  const updatedStatus = json.machineryStatuses.find(
                    (ms: any) => ms.id === m.id,
                  );
                  return updatedStatus
                    ? {
                        ...m,
                        status: updatedStatus.status,
                        relocationStatus:
                          updatedStatus.relocationStatus ?? m.relocationStatus,
                        installedAtNaveId:
                          updatedStatus.installedAtNaveId ?? m.installedAtNaveId,
                        installedAtNaveTitle:
                          updatedStatus.installedAtNaveTitle ?? m.installedAtNaveTitle,
                      }
                    : m;
                }),
              }
            : prev.company,
        }));
      }
    } catch (e: any) {
      console.error("[CompanyDashboard] Error actualizando existencias:", e);
      setInventoryRefreshError(
        e?.message || "No se pudo actualizar el stock en la base de datos.",
      );
    } finally {
      isFetchingInventoryRef.current = false;
      setIsRefreshingInventory(false);
    }
  };

  // Modal for detailed breakdown of debts by operation origin
  const [showDebtDetailsModal, setShowDebtDetailsModal] = useState(false);
  const [showMachineryInfoModal, setShowMachineryInfoModal] = useState(false);
  const [debtFilterOrigin, setDebtFilterOrigin] = useState<
    "all" | "loans" | "obligations"
  >("all");
  const [selectedLoanForTable, setSelectedLoanForTable] =
    useState<BankLoan | null>(null);
  const [loadedLoanSchedules, setLoadedLoanSchedules] = useState<
    Record<string, AmortizationRow[]>
  >({});
  const [isLoadingLoanSchedules, setIsLoadingLoanSchedules] = useState(false);
  const [loanSchedulesError, setLoanSchedulesError] = useState<string | null>(null);
  const [loanSchedulesRetryTick, setLoanSchedulesRetryTick] = useState(0);
  const [selectedPropertyForPayments, setSelectedPropertyForPayments] =
    useState<PropertyAcquisition | null>(null);

  useEffect(() => {
    setLoadedLoanSchedules({});
    setIsLoadingLoanSchedules(false);
    setLoanSchedulesError(null);
  }, [currentUser.id]);

  useEffect(() => {
    if (activeTab !== "obligations") return;
    const activeLoans = (data?.loans || []).filter((l) => l.status === "active");
    if (activeLoans.length === 0) {
      setIsLoadingLoanSchedules(false);
      setLoanSchedulesError(null);
      return;
    }

    const cachedUpdates: Record<string, AmortizationRow[]> = {};
    const missingLoans: BankLoan[] = [];

    for (const loan of activeLoans) {
      if (Array.isArray(loan.schedule)) {
        cachedUpdates[loan.id] = loan.schedule;
        continue;
      }
      const cached = getCachedLoanSchedule(loan, currentUser.sessionToken);
      if (cached) {
        cachedUpdates[loan.id] = cached;
        continue;
      }
      missingLoans.push(loan);
    }

    if (Object.keys(cachedUpdates).length > 0) {
      setLoadedLoanSchedules((prev) => ({ ...prev, ...cachedUpdates }));
    }

    if (missingLoans.length === 0) {
      setIsLoadingLoanSchedules(false);
      setLoanSchedulesError(null);
      return;
    }

    let cancelled = false;
    setIsLoadingLoanSchedules(true);
    setLoanSchedulesError(null);

    Promise.all(
      missingLoans.map(async (loan) => {
        const rows = await fetchLoanScheduleOnDemand(loan, currentUser.sessionToken);
        return { loanId: loan.id, rows };
      })
    )
      .then((results) => {
        if (cancelled) return;
        setLoadedLoanSchedules((prev) => {
          const next = { ...prev };
          for (const item of results) {
            next[item.loanId] = item.rows;
          }
          return next;
        });
        setIsLoadingLoanSchedules(false);
        setLoanSchedulesError(null);
      })
      .catch((err: any) => {
        if (cancelled) return;
        setIsLoadingLoanSchedules(false);
        setLoanSchedulesError(
          err?.message || "No se pudieron cargar todas las cuotas de los préstamos."
        );
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, data?.loans, currentUser.id, currentUser.sessionToken, loanSchedulesRetryTick]);

  // Electricity & Floor Plan State
  const [selectedNaveForFloorPlan, setSelectedNaveForFloorPlan] =
    useState<PropertyAcquisition | null>(null);
  const [electricityContracts, setElectricityContracts] = useState<
    ElectricityContract[]
  >([]);
  const [electricityContract, setElectricityContract] = useState<
    ElectricityContract | undefined
  >(undefined);
  const [electricityBills, setElectricityBills] = useState<ElectricityBill[]>(
    [],
  );
  const [naveFloorPlans, setNaveFloorPlans] = useState<NaveFloorPlan[]>([]);

  // Machinery Relocation State
  const [relocateModalMachinery, setRelocateModalMachinery] =
    useState<MachineryAcquisition | null>(null);
  const [targetRelocateNaveId, setTargetRelocateNaveId] = useState<string>("");
  const [relocateError, setRelocateError] = useState<string | null>(null);
  const [relocateSuccess, setRelocateSuccess] = useState<string | null>(null);
  const [isRelocatingSubmitting, setIsRelocatingSubmitting] = useState(false);

  const handleConfirmRelocation = async () => {
    if (!relocateModalMachinery || !targetRelocateNaveId) return;
    setIsRelocatingSubmitting(true);
    setRelocateError(null);
    setRelocateSuccess(null);

    try {
      const res = await authFetch(
        `/api/student/machinery/${relocateModalMachinery.id}/relocate`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetNaveId: targetRelocateNaveId,
            studentId: currentUser.id,
          }),
        },
      );
      const result = await res.json();
      if (!res.ok || !result.success) {
        setRelocateError(
          result.error || "No se pudo iniciar el traslado de la maquinaria.",
        );
      } else {
        setRelocateSuccess(result.message);
        if (sessionData && refreshSession) {
          await refreshSession();
        } else {
          await fetchCompanyData();
        }
        setTimeout(() => {
          setRelocateModalMachinery(null);
          setRelocateSuccess(null);
        }, 2500);
      }
    } catch (err: any) {
      setRelocateError(err.message || "Error al comunicar con el servidor.");
    } finally {
      setIsRelocatingSubmitting(false);
    }
  };

  // Telecom & Office Store State
  const [telecomContracts, setTelecomContracts] = useState<TelecomContract[]>(
    [],
  );
  const [telecomInvoices, setTelecomInvoices] = useState<TelecomInvoice[]>([]);
  const [officeOrders, setOfficeOrders] = useState<OfficePurchaseOrder[]>([]);
  const [selectedTelecomInvoiceModal, setSelectedTelecomInvoiceModal] =
    useState<TelecomInvoice | null>(null);
  const [selectedOfficeOrderModal, setSelectedOfficeOrderModal] =
    useState<OfficePurchaseOrder | null>(null);

  const fetchTelecomAndOfficeData = async () => {
    try {
      const [tcRes, tiRes, ordRes] = await Promise.all([
        authFetch(`/api/telecom/contracts?studentId=${currentUser.id}`, {}, currentUser.sessionToken),
        authFetch(`/api/telecom/invoices?studentId=${currentUser.id}`, {}, currentUser.sessionToken),
        authFetch(`/api/office-store/orders?studentId=${currentUser.id}`, {}, currentUser.sessionToken),
      ]);
      if (
        tcRes.ok &&
        tcRes.headers.get("content-type")?.includes("application/json")
      ) {
        const tcData = await tcRes.json();
        setTelecomContracts(tcData.contracts || []);
      }
      if (
        tiRes.ok &&
        tiRes.headers.get("content-type")?.includes("application/json")
      ) {
        const tiData = await tiRes.json();
        setTelecomInvoices(tiData.invoices || []);
      }
      if (
        ordRes.ok &&
        ordRes.headers.get("content-type")?.includes("application/json")
      ) {
        const ordData = await ordRes.json();
        setOfficeOrders(ordData.orders || []);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const fetchElectricityData = async () => {
    try {
      const [cRes, bRes, fRes] = await Promise.all([
        authFetch(`/api/electricity/contracts?studentId=${currentUser.id}`, {}, currentUser.sessionToken),
        authFetch(`/api/electricity/bills?studentId=${currentUser.id}`, {}, currentUser.sessionToken),
        authFetch(`/api/electricity/floor-plans?studentId=${currentUser.id}`, {}, currentUser.sessionToken),
      ]);
      if (
        cRes.ok &&
        cRes.headers.get("content-type")?.includes("application/json")
      ) {
        const cJson = await cRes.json();
        const contracts = cJson.contracts || [];
        setElectricityContracts(contracts);
        if (contracts.length > 0) {
          setElectricityContract(contracts[0]);
        }
      }
      if (
        bRes.ok &&
        bRes.headers.get("content-type")?.includes("application/json")
      ) {
        const bJson = await bRes.json();
        setElectricityBills(bJson.bills || []);
      }
      if (
        fRes.ok &&
        fRes.headers.get("content-type")?.includes("application/json")
      ) {
        const fJson = await fRes.json();
        setNaveFloorPlans(fJson.floorPlans || []);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const fetchCompanyData = async (isSilent = false) => {
    if (!isSilent && !data) {
      setLoading(true);
    }
    try {
      const res = await authFetch(`/api/company/${currentUser.id}?fresh=true`, {
        headers: { "x-bypass-cache": "true" },
      }, currentUser.sessionToken);
      if (!res.ok)
        throw new Error("Error al cargar la información patrimonial");
      const contentType = res.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
        throw new Error("Respuesta del servidor no válida (no es JSON)");
      }
      const json = await res.json();
      setData(json);
      if (json.company?.balance !== undefined && onUserBalanceUpdated) {
        onUserBalanceUpdated(json.company.balance);
      }
    } catch (err: any) {
      setError(err.message || "Error de servidor");
    } finally {
      if (!isSilent) {
        setLoading(false);
      }
    }
  };

  // Reset fallback attempt ref and memory payroll history cache when user changes
  useEffect(() => {
    fallbackAttemptedRef.current = false;
    payrollHistoryCacheRef.current.clear();
    setEmployeesSubTab("current");
  }, [currentUser.id]);

  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const onUserBalanceUpdatedRef = useRef(onUserBalanceUpdated);
  onUserBalanceUpdatedRef.current = onUserBalanceUpdated;

  // Sincronización de datos patrimoniales, suministros y existencias desde StudentSessionContext
  useEffect(() => {
    if (sessionData) {
      const activeUser = currentUserRef.current;
      setData((prev) => mergeSessionCompanyData(prev, sessionData, activeUser));

      const contracts = sessionData.electricity?.contracts || [];
      setElectricityContracts(contracts);
      if (contracts.length > 0) {
        setElectricityContract((prev) => prev || contracts[0]);
      }
      setElectricityBills(sessionData.electricity?.bills || []);
      setNaveFloorPlans(sessionData.company?.floorPlans || []);

      setTelecomContracts(sessionData.telecom?.contracts || []);
      setTelecomInvoices(sessionData.telecom?.invoices || []);

      setOfficeOrders(sessionData.officeOrders || []);

      if (sessionData.inventory) {
        setInventoryData(buildInventoryDataFromSession(sessionData.inventory));
      }
      setUserOrders(sessionData.rawMaterialOrders || []);

      if (sessionData.user?.balance !== undefined && onUserBalanceUpdatedRef.current) {
        const nextBalance = Number(sessionData.user.balance);
        if (Number.isFinite(nextBalance) && nextBalance !== Number(activeUser.balance)) {
          onUserBalanceUpdatedRef.current(nextBalance);
        }
      }

      setLoading(false);
      setError(null);
    }
  }, [sessionData]);

  // Mecanismo de respaldo: únicamente si sessionData no está disponible tras finalizar la carga del contexto con error
  useEffect(() => {
    if (sessionData) return;
    if (isSessionLoading || (!isLoaded && !sessionError)) return;
    if (fallbackAttemptedRef.current) return;

    fallbackAttemptedRef.current = true;
    console.warn(
      "[CompanyDashboard] sessionData no disponible en StudentSessionContext. Ejecutando mecanismo de respaldo individual.",
    );
    fetchCompanyData();
    fetchElectricityData();
    fetchTelecomAndOfficeData();
    fetchInventoryData();
  }, [sessionData, isSessionLoading, isLoaded, sessionError, currentUser.id]);

  // Calcular y sincronizar producción pendiente al entrar en la pestaña Existencias (Nivel 1),
  // evitando duplicar la llamada si session-init o una actualización reciente ocurrió hace < 5s.
  useEffect(() => {
    if (activeTab !== "inventory") return;
    if ((currentUser.level || 1) !== 1) return;
    if (isSessionLoading) return;
    const latestSync = Math.max(lastSyncTimestamp || 0, lastInventorySyncAtRef.current || 0);
    if (latestSync > 0 && Date.now() - latestSync < 5000) return;
    fetchInventoryData();
  }, [activeTab, currentUser.id, currentUser.level, isSessionLoading]);

  const handleOpenDismissModal = async (emp: HiredEmployee) => {
    setDismissModalEmployee(emp);
    setDismissModalError(null);
    setDismissFiniquitoPreview(null);
    setDismissModalLoading(true);

    try {
      const res = await authFetch(`/api/student/employees/${emp.id}/calculate-finiquito`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId: currentUser.id }),
      }, currentUser.sessionToken);
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Error al calcular la liquidación del finiquito");
      }
      setDismissFiniquitoPreview(json.finiquitoData);
    } catch (err: any) {
      setDismissModalError(err.message || "Error al calcular el finiquito");
    } finally {
      setDismissModalLoading(false);
    }
  };

  const handleConfirmDismissal = async () => {
    if (!dismissModalEmployee) return;
    setDismissModalSubmitting(true);
    setDismissModalError(null);

    try {
      const res = await authFetch(`/api/student/employees/${dismissModalEmployee.id}/dismiss`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId: currentUser.id }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Error al tramitar el despido");
      }

      const hadAssignedVehicle = Boolean(dismissModalEmployee.assignedVehicleId);
      if (hadAssignedVehicle) {
        invalidateModule("vehicles", currentUser.id);
      }

      if (sessionData && refreshSession) {
        await refreshSession();
      } else {
        await fetchCompanyData(true);
      }
      if (hadAssignedVehicle) {
        await loadVehicles(true);
      }
      if (json.newBalance !== undefined && onUserBalanceUpdated) {
        onUserBalanceUpdated(json.newBalance);
      }

      const totalPaid = json.finiquito?.totalFiniquito || 0;
      setDismissSuccessMessage(`Despido de ${dismissModalEmployee.employeeName} tramitado con éxito. Finiquito liquidado y abonado: ${formatNumber(totalPaid)} €.`);
      setDismissModalEmployee(null);
      setDismissFiniquitoPreview(null);
      setTimeout(() => setDismissSuccessMessage(null), 8000);
    } catch (err: any) {
      setDismissModalError(err.message || "Error al tramitar el despido");
    } finally {
      setDismissModalSubmitting(false);
    }
  };

  const handleSaveFloorPlan = async (plan: Partial<NaveFloorPlan>) => {
    const res = await authFetch("/api/electricity/floor-plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...plan, studentId: currentUser.id }),
    }, currentUser.sessionToken);
    if (res.ok) {
      if (sessionData && refreshSession) {
        await refreshSession();
      } else {
        await fetchElectricityData();
      }
    }
  };

  const handleContractElectricity = async (
    propertyId: string,
    propertyTitle: string,
    powerKw: number,
  ) => {
    const res = await authFetch("/api/electricity/contract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        studentId: currentUser.id,
        propertyId,
        propertyTitle,
        contractedPowerKw: powerKw,
      }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data && data.contract) {
        setElectricityContract(data.contract);
        setElectricityContracts((prev) => {
          const filtered = (prev || []).filter((c) => c.id !== data.contract.id);
          return [data.contract, ...filtered];
        });
      }
      if (sessionData && refreshSession) {
        await refreshSession();
      } else {
        await fetchElectricityData();
        await fetchCompanyData();
      }
    }
  };

  const handleDownloadPayrollDetail = (
    periodName: string,
    employees: HiredEmployee[],
  ) => {
    if (!employees || employees.length === 0) return;

    let totalGrossSum = 0;
    let totalIRPFSum = 0;
    let totalSSEmpSum = 0;
    let totalNetSum = 0;
    let totalSSCompSum = 0;

    const curNow = new Date();
    const curY = curNow.getFullYear();
    const curM = curNow.getMonth() + 1;

    const empLines = employees
      .map((emp, i) => {
        let isFirstMonth = false;
        let hireDay = 1;
        if (emp.hireDate) {
          const parts = emp.hireDate.split("T")[0].split("-");
          const hy = parseInt(parts[0], 10);
          const hm = parseInt(parts[1], 10);
          hireDay = parseInt(parts[2], 10);
          isFirstMonth = hy === curY && hm === curM;
        }
        const daysInMonth = new Date(curY, curM, 0).getDate();
        const daysWorked = isFirstMonth
          ? Math.max(1, daysInMonth - hireDay + 1)
          : daysInMonth;
        const gross = isFirstMonth
          ? Math.round(
              (emp.grossSalaryMonthly / daysInMonth) * daysWorked * 100,
            ) / 100
          : emp.grossSalaryMonthly;
        const irpf = Math.round(gross * 0.17 * 100) / 100;
        const ssEmp = Math.round(gross * 0.0648 * 100) / 100;
        const net = Math.round((gross - irpf - ssEmp) * 100) / 100;
        const ssComp = Math.round(gross * 0.75 * 100) / 100;

        totalGrossSum += gross;
        totalIRPFSum += irpf;
        totalSSEmpSum += ssEmp;
        totalNetSum += net;
        totalSSCompSum += ssComp;

        return `${i + 1}. ${emp.employeeName} (Edad: ${emp.age} años)
   Fecha de contratación: ${emp.hireDate ? emp.hireDate.split("T")[0] : "N/A"}
   Días computados en mes: ${daysWorked} días ${isFirstMonth ? "(Proporcional primer mes)" : "(100% Mes completo)"}
   Sueldo bruto: ${formatNumber(gross)} €
   Retención IRPF (17%): ${formatNumber(irpf)} €
   Seguridad Social empleado (6,48%): ${formatNumber(ssEmp)} €
   Sueldo líquido / neto a cobrar: ${formatNumber(net)} €
   Aportación Seguridad Social empresa (75%): ${formatNumber(ssComp)} €`;
      })
      .join("\n\n");

    const textContent = `===================================================================
DETALLE Y RESUMEN DE NÓMINAS DE LA EMPRESA
===================================================================
Empresa: ${currentUser.name}
Cuenta IBAN: ${currentUser.accountNumber}
Periodo: ${periodName}
Fecha de emisión: ${new Date().toLocaleDateString("es-ES")}

-------------------------------------------------------------------
DESGLOSE POR EMPLEADO:
-------------------------------------------------------------------
${empLines}

-------------------------------------------------------------------
RESUMEN TOTAL DE LA EMPRESA (${employees.length} empleados):
-------------------------------------------------------------------
Total sueldos brutos: ${formatNumber(totalGrossSum)} €
Total IRPF a retener e ingresar en Hacienda (AEAT): ${formatNumber(totalIRPFSum)} €
Total Seguridad Social a retener empleados (TGSS): ${formatNumber(totalSSEmpSum)} €
Total sueldos líquidos a abonar a los empleados: ${formatNumber(totalNetSum)} €
Total gasto en Seguridad Social a cargo de la empresa (75%): ${formatNumber(totalSSCompSum)} €
Gasto total de personal para la empresa: ${formatNumber(totalGrossSum + totalSSCompSum)} €
===================================================================`;

    const blob = new Blob([textContent], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Detalle_Nominas_${currentUser.name.replace(/\s+/g, "_")}_${periodName.replace(/\s+/g, "_")}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const getUpcoming24MonthsPayments = () => {
    if (!data) return [];
    const now = new Date();
    const maxDate = new Date();
    maxDate.setMonth(maxDate.getMonth() + 24);

    const items: Array<{
      id: string;
      concept: string;
      origin: string;
      amount: number;
      dueDate: string;
      status: "pendiente" | "pagado" | "vencido";
    }> = [];

    // 1. Payment obligations (Pagarés, letras, alquileres, maquinaria)
    (data.obligations || []).forEach((ob) => {
      const d = new Date(ob.dueDate);
      if (d <= maxDate) {
        let concept = `${ob.type === "pagare" ? "Pagaré" : ob.type === "letra_cambio" ? "Letra de cambio" : "Cuota de alquiler"} (${ob.installmentNumber || 1}/${ob.totalInstallments || 12}): ${ob.propertyTitle}`;
        if (ob.type === "alquiler" || ob.type === "cuota_alquiler") {
          concept = `Cuota de alquiler n.º ${ob.installmentNumber || 1} de ${ob.propertyTitle}`;
        } else if (ob.type === "compra" || ob.type === "compra_inmueble") {
          concept = `Pago aplazado de compra de ${ob.propertyTitle} (Cuota ${ob.installmentNumber || 1}/${ob.totalInstallments || 12})`;
        } else if (
          ob.type === "maquinaria" ||
          (ob.propertyTitle &&
            (ob.propertyTitle.toLowerCase().includes("línea") ||
              ob.propertyTitle.toLowerCase().includes("maquina") ||
              ob.propertyTitle.toLowerCase().includes("máquina")))
        ) {
          concept = `Pago aplazado de la máquina ${ob.propertyTitle} (Cuota ${ob.installmentNumber || 1}/${ob.totalInstallments || 24})`;
        }

        items.push({
          id: ob.id,
          concept,
          origin:
            ob.type === "pagare"
              ? "Pagaré comercial"
              : ob.type === "letra_cambio"
                ? "Letra de cambio"
                : "Alquiler de inmueble",
          amount: ob.amount,
          dueDate: ob.dueDate,
          status: ob.status,
        });
      }
    });

    // 2. Tax and Social Security obligations
    (data.taxObligations || []).forEach((tax) => {
      const d = new Date(tax.dueDate);
      if (d <= maxDate) {
        const isIRPF = tax.type === "irpf";
        const origin =
          isIRPF || tax.agency === "AEAT"
            ? "Hacienda Pública (AEAT)"
            : "Seguridad Social (TGSS)";
        items.push({
          id: tax.id,
          concept:
            tax.concept ||
            (isIRPF ? "Retenciones IRPF de nóminas (17%)" : "Seguridad Social"),
          origin,
          amount: tax.amount,
          dueDate: tax.dueDate,
          status: tax.status,
        });
      }
    });

    // 3. Bank Loan amortization schedules (for active loans)
    (data.loans || [])
      .filter((l) => l.status === "active")
      .forEach((loan) => {
        const loanSchedule = Array.isArray(loan.schedule)
          ? loan.schedule
          : loadedLoanSchedules[loan.id] ||
            getCachedLoanSchedule(loan, currentUser.sessionToken) ||
            [];
        loanSchedule.forEach((row) => {
          const d = new Date(row.dueDate);
          if (d <= maxDate && !row.paid) {
            const installmentNum =
              row.period || (row as any).installmentNumber || 1;
            items.push({
              id: `loan-${loan.id}-${installmentNum}`,
              concept: `Cuota ${installmentNum}/${loan.termMonths} de préstamo hipotecario (${loan.collateral?.propertyTitle || "Garantía inmobiliaria"})`,
              origin: "Préstamo hipotecario",
              amount: row.payment,
              dueDate: row.dueDate,
              status: "pendiente",
            });
          }
        });
      });

    // 4. Upcoming monthly net payrolls, Seguridad Social (TGSS on 20th of next month, separated) and IRPF (AEAT on 15th of month following quarter)
    const studentEmps = data.hiredEmployees || [];
    if (studentEmps.length > 0) {
      const getGrossForMonth = (tMonth: number, tYear: number) => {
        let gSum = 0;
        studentEmps.forEach((e) => {
          if (!e.hireDate) {
            gSum += e.grossSalaryMonthly;
          } else {
            const parts = e.hireDate.split("T")[0].split("-");
            const hYear = parseInt(parts[0], 10);
            const hMonth = parseInt(parts[1], 10);
            const hDay = parseInt(parts[2], 10);

            if (tYear < hYear || (tYear === hYear && tMonth < hMonth)) {
              return; // Not hired yet
            }
            if (hYear === tYear && hMonth === tMonth) {
              const daysInMonth = new Date(tYear, tMonth, 0).getDate();
              const daysWorked = Math.max(1, daysInMonth - hDay + 1);
              gSum += (e.grossSalaryMonthly / daysInMonth) * daysWorked;
            } else {
              gSum += e.grossSalaryMonthly;
            }
          }
        });
        return Math.round(gSum * 100) / 100;
      };

      // Map to aggregate quarterly IRPF: key "YEAR-Q", value: total IRPF
      const quarterlyIRPFMap: {
        [key: string]: {
          amount: number;
          dueDate: Date;
          qNum: number;
          targetYear: number;
        };
      } = {};

      for (let m = 0; m < 24; m++) {
        const refDate = new Date(
          now.getFullYear(),
          now.getMonth() + m,
          1,
          9,
          0,
          0,
        );
        const targetYear = refDate.getFullYear();
        const targetMonth = refDate.getMonth() + 1; // 1-based

        const pDate = new Date(targetYear, targetMonth - 1, 26, 9, 0, 0); // 26th of corresponding targetMonth
        const ssDueDate = new Date(targetYear, targetMonth, 20, 9, 0, 0); // 20th of month following targetMonth

        let monthGross = 0;
        let empIndex = 0;

        studentEmps.forEach((e) => {
          empIndex++;
          let eGross = 0;

          if (!e.hireDate) {
            eGross = e.grossSalaryMonthly;
          } else {
            const parts = e.hireDate.split("T")[0].split("-");
            const hireYear = parseInt(parts[0], 10);
            const hireMonth = parseInt(parts[1], 10);
            const hireDay = parseInt(parts[2], 10);

            if (
              targetYear < hireYear ||
              (targetYear === hireYear && targetMonth < hireMonth)
            ) {
              // Not hired yet
              return;
            }
            if (hireYear === targetYear && hireMonth === targetMonth) {
              const daysInMonth = new Date(
                targetYear,
                targetMonth,
                0,
              ).getDate();
              const daysWorked = Math.max(1, daysInMonth - hireDay + 1);
              eGross = (e.grossSalaryMonthly / daysInMonth) * daysWorked;
            } else {
              eGross = e.grossSalaryMonthly;
            }
          }

          monthGross += eGross;

          const eIRPF = Math.round(eGross * 0.17 * 100) / 100;
          const eSSEmp = Math.round(eGross * 0.0648 * 100) / 100;
          const eNet = Math.round((eGross - eIRPF - eSSEmp) * 100) / 100;

          const empName = e.employeeName || e.name || "Empleado";
          const isAlreadyPaid = (data.payrollRecords || []).some(pr => 
            pr.studentId === currentUser.id && 
            pr.periodMonth === targetMonth && 
            pr.periodYear === targetYear &&
            ((pr.paidEmployeeIds && pr.paidEmployeeIds.includes(e.id)) || 
             (pr.employeeBreakdown && pr.employeeBreakdown.some((b: any) => b.employeeId === e.id || b.employeeName?.toLowerCase().trim() === empName.toLowerCase().trim())) ||
             (!pr.paidEmployeeIds && !pr.employeeBreakdown && pr.status === 'paid'))
          ) || (data.transfers || []).some(t =>
            (t.senderId === currentUser.id || t.senderAccount === currentUser.accountNumber) &&
            (t.receiverId === `empleado-${e.id}` || t.receiverId === e.id || t.receiverName?.toLowerCase().trim() === empName.toLowerCase().trim() || t.concept?.toLowerCase().includes(empName.toLowerCase().trim())) &&
            (t.concept?.includes(`Mes ${targetMonth}/${targetYear}`) || t.concept?.includes(`${targetMonth}/${targetYear}`)) &&
            (t.concept?.toLowerCase().includes('nómina') || t.concept?.toLowerCase().includes('nomina'))
          );

          // 4a. Individual Net Payroll per employee on Day 26 of corresponding month
          if (!isAlreadyPaid && pDate >= now && pDate <= maxDate && eNet > 0) {
            items.push({
              id: `payroll-net-${e.id || empIndex}-${targetYear}-${targetMonth}`,
              concept: `Nómina neta - ${empName} (Mes ${targetMonth}/${targetYear})`,
              origin: "Nóminas de personal",
              amount: eNet,
              dueDate: pDate.toISOString(),
              status: "pendiente",
            });
          }
        });

        monthGross = Math.round(monthGross * 100) / 100;

        if (monthGross > 0) {
          const monthSSEmp = Math.round(monthGross * 0.0648 * 100) / 100;
          const monthSSComp = Math.round(monthGross * 0.75 * 100) / 100; // 75%

          // 4b. TGSS SS tax payments due on 20th of following month - SEPARATED (Empleado 6,48% / Empresa 75%)
          if (ssDueDate >= now && ssDueDate <= maxDate) {
            const followingMonth = ssDueDate.getMonth(); // 0-indexed
            const followingYear = ssDueDate.getFullYear();

            const hasSsEmpInDb = (data.taxObligations || []).some(
              (t) =>
                (t.type === "ss_employee" || t.type === "ss") &&
                new Date(t.dueDate).getFullYear() === followingYear &&
                new Date(t.dueDate).getMonth() === followingMonth,
            );

            const hasSsCompInDb = (data.taxObligations || []).some(
              (t) =>
                t.type === "ss_company" &&
                new Date(t.dueDate).getFullYear() === followingYear &&
                new Date(t.dueDate).getMonth() === followingMonth,
            );

            if (!hasSsEmpInDb && monthSSEmp > 0) {
              items.push({
                id: `payroll-ss-emp-${m}`,
                concept: `Cuotas Seguridad Social Trabajador (6,48%) Mes ${targetMonth}/${targetYear}`,
                origin: "Seguridad Social (TGSS)",
                amount: monthSSEmp,
                dueDate: ssDueDate.toISOString(),
                status: "pendiente",
              });
            }

            if (!hasSsCompInDb && monthSSComp > 0) {
              items.push({
                id: `payroll-ss-comp-${m}`,
                concept: `Aportación patronal Seguridad Social (75%) Mes ${targetMonth}/${targetYear}`,
                origin: "Seguridad Social (TGSS)",
                amount: monthSSComp,
                dueDate: ssDueDate.toISOString(),
                status: "pendiente",
              });
            }
          }

          // 4c. Quarterly AEAT IRPF accumulator - Due on 15th of first month of following quarter
          let qNum = 1;
          let irpfDueDate: Date;
          if (targetMonth >= 10) {
            qNum = 4;
            irpfDueDate = new Date(targetYear + 1, 0, 15, 9, 0, 0); // Jan 15 next year
          } else if (targetMonth >= 7) {
            qNum = 3;
            irpfDueDate = new Date(targetYear, 9, 15, 9, 0, 0); // Oct 15
          } else if (targetMonth >= 4) {
            qNum = 2;
            irpfDueDate = new Date(targetYear, 6, 15, 9, 0, 0); // Jul 15
          } else {
            qNum = 1;
            irpfDueDate = new Date(targetYear, 3, 15, 9, 0, 0); // Apr 15
          }

          const qKey = `IRPF-Q${qNum}-${targetYear}`;

          if (!quarterlyIRPFMap[qKey]) {
            const qGross =
              getGrossForMonth((qNum - 1) * 3 + 1, targetYear) +
              getGrossForMonth((qNum - 1) * 3 + 2, targetYear) +
              getGrossForMonth((qNum - 1) * 3 + 3, targetYear);
            const qIRPFAmount = Math.round(qGross * 0.17 * 100) / 100;
            quarterlyIRPFMap[qKey] = {
              amount: qIRPFAmount,
              dueDate: irpfDueDate,
              qNum,
              targetYear,
            };
          }
        }
      }

      // Add accumulated quarterly IRPF items
      Object.entries(quarterlyIRPFMap).forEach(([qKey, qData], idx) => {
        if (
          qData.dueDate >= now &&
          qData.dueDate <= maxDate &&
          qData.amount > 0
        ) {
          const dueYear = qData.dueDate.getFullYear();
          const dueMonth = qData.dueDate.getMonth();

          const hasIrpfInDb = (data.taxObligations || []).some(
            (t) =>
              t.type === "irpf" &&
              new Date(t.dueDate).getFullYear() === dueYear &&
              new Date(t.dueDate).getMonth() === dueMonth,
          );

          if (!hasIrpfInDb) {
            items.push({
              id: `payroll-irpf-quarterly-${idx}-${qKey}`,
              concept: `Retenciones IRPF de nóminas (17%) Trimestre Q${qData.qNum} ${qData.targetYear}`,
              origin: "Hacienda Pública (AEAT)",
              amount: qData.amount,
              dueDate: qData.dueDate.toISOString(),
              status: "pendiente",
            });
          }
        }
      });
    }

    items.sort(
      (a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime(),
    );
    return items;
  };

  const handlePayObligation = async (obligationId: string) => {
    setPayingObligationId(obligationId);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await authFetch("/api/obligations/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          obligationId,
          studentId: currentUser.id,
        }),
      }, currentUser.sessionToken);

      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error al procesar el pago");

      setSuccessMsg(json.message);
      if (sessionData && refreshSession) {
        await refreshSession();
      } else {
        fetchCompanyData(true);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setPayingObligationId(null);
    }
  };

  const handlePayTaxObligation = async (taxId: string) => {
    setPayingTaxId(taxId);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await authFetch("/api/taxes/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taxId,
          studentId: currentUser.id,
        }),
      });

      const json = await res.json();
      if (!res.ok)
        throw new Error(json.error || "Error al liquidar el impuesto/SS");

      setSuccessMsg(json.message);
      if (sessionData && refreshSession) {
        await refreshSession();
      } else {
        fetchCompanyData(true);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setPayingTaxId(null);
    }
  };

  const handleAssignEmployeeMachineryShift = async (
    employeeId: string,
    machineryId?: string,
    shift?: number,
  ) => {
    setUpdatingEmpId(employeeId);
    setError(null);

    const isUnassign = !machineryId || machineryId === "unassign";

    // Optimistically update local state so UI updates instantly without unmounting/scrolling
    setData((prev) => {
      if (!prev || !prev.hiredEmployees) return prev;
      const targetMac = prev.machineryAcquisitions?.find(
        (m) => m.id === machineryId || m.machineryId === machineryId
      );
      return {
        ...prev,
        hiredEmployees: prev.hiredEmployees.map((emp) =>
          emp.id === employeeId
            ? {
                ...emp,
                assignedMachineryId: isUnassign ? undefined : machineryId,
                assignedMachineryTitle: isUnassign
                  ? undefined
                  : targetMac
                  ? targetMac.title || targetMac.lineTitle
                  : undefined,
                shift: shift || 1,
              }
            : emp
        ),
      };
    });

    try {
      const res = await authFetch(
        `/api/student/employees/${employeeId}/assign-machinery`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            machineryId: isUnassign ? "unassign" : machineryId,
            shift,
            studentId: currentUser.id,
          }),
        },
      );
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || "Error al actualizar asignación del empleado");
      }
      const dataJson = await res.json().catch(() => null);
      if (dataJson?.employee) {
        setData((prev) => {
          if (!prev || !prev.hiredEmployees) return prev;
          return {
            ...prev,
            hiredEmployees: prev.hiredEmployees.map((emp) =>
              emp.id === employeeId ? dataJson.employee : emp
            ),
          };
        });
      }
      if (sessionData && refreshSession) {
        await refreshSession();
      } else {
        await fetchCompanyData(true);
      }
    } catch (err: any) {
      setError(err.message);
      if (sessionData && refreshSession) {
        await refreshSession();
      } else {
        await fetchCompanyData(true);
      }
    } finally {
      setUpdatingEmpId(null);
    }
  };

  const handleAssignEmployeeVehicle = async (
    employeeId: string,
    vehicleId?: string,
    warehouseIndex?: number,
    shift?: number,
  ) => {
    setUpdatingEmpId(employeeId);
    setError(null);

    const isUnassign = !vehicleId || vehicleId === "unassign";

    // Optimistically update local state so UI updates instantly without unmounting/scrolling
    setData((prev) => {
      if (!prev || !prev.hiredEmployees) return prev;
      return {
        ...prev,
        hiredEmployees: prev.hiredEmployees.map((emp) =>
          emp.id === employeeId
            ? {
                ...emp,
                assignedVehicleId: isUnassign ? undefined : vehicleId,
                assignedWarehouseIndex: warehouseIndex,
                shift: shift || 1,
              }
            : emp
        ),
      };
    });

    try {
      const res = await authFetch(
        `/api/student/employees/${employeeId}/assign-vehicle`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            vehicleId: isUnassign ? "unassign" : vehicleId,
            warehouseIndex,
            shift,
            studentId: currentUser.id,
          }),
        },
      );
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || "Error al actualizar asignación del empleado");
      }
      const dataJson = await res.json().catch(() => null);
      invalidateModule("vehicles", currentUser.id);
      if (dataJson?.employee) {
        setData((prev) => {
          if (!prev || !prev.hiredEmployees) return prev;
          return {
            ...prev,
            hiredEmployees: prev.hiredEmployees.map((emp) =>
              emp.id === employeeId ? dataJson.employee : emp
            ),
          };
        });
      }
      await Promise.all([
        loadVehicles(true),
        sessionData && refreshSession
          ? refreshSession()
          : fetchCompanyData(true),
      ]);
    } catch (err: any) {
      setError(err.message);
      if (sessionData && refreshSession) {
        await refreshSession();
      } else {
        await fetchCompanyData(true);
      }
    } finally {
      setUpdatingEmpId(null);
    }
  };

  const handleAutoAssignMachineryShift = (
    machineryId: string,
    shift: number,
  ) => {
    if (updatingEmpId || !data || !data.hiredEmployees) return;
    const unassigned =
      data.hiredEmployees.find(
        (e) =>
          (e.role === "operario" || !e.role) &&
          !e.assignedMachineryId &&
          !e.assignedWarehouseIndex,
      ) ||
      data.hiredEmployees.find(
        (e) => !e.assignedMachineryId && !e.assignedWarehouseIndex,
      );
    if (unassigned) {
      handleAssignEmployeeMachineryShift(unassigned.id, machineryId, shift);
    } else {
      setError("No tienes operarios sin asignar disponibles. Contrata nuevos operarios en la bolsa de empleo o desvincula uno existente.");
    }
  };

  const handleAutoAssignAllEmployees = async () => {
    if (!currentUser?.id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch("/api/student/employees/auto-assign-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId: currentUser.id }),
      }, currentUser.sessionToken);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error al auto-asignar operarios");
      if (sessionData && refreshSession) {
        await refreshSession();
      } else {
        await fetchCompanyData(true);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleUnassignAllEmployees = async () => {
    if (!currentUser?.id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch("/api/student/employees/unassign-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId: currentUser.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error al desvincular operarios");
      if (sessionData && refreshSession) {
        await refreshSession();
      } else {
        await fetchCompanyData(true);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleAutoAssignWarehouseShift = (
    warehouseIndex: number,
    shift: number,
  ) => {
    if (updatingEmpId || !data || !data.hiredEmployees) return;
    const unassigned =
      data.hiredEmployees.find(
        (e) =>
          (e.role === "carretillero" || e.role === "camionero" || (e.role as string) === "conductor") &&
          !e.assignedWarehouseIndex &&
          !e.assignedMachineryId,
      ) ||
      data.hiredEmployees.find(
        (e) => !e.assignedWarehouseIndex && !e.assignedMachineryId,
      );
    if (unassigned) {
      handleAssignEmployeeVehicle(
        unassigned.id,
        unassigned.assignedVehicleId,
        warehouseIndex,
        shift,
      );
    } else {
      setError("No tienes personal logístico sin asignar disponible para este almacén.");
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-800 font-sans flex flex-col">
      {/* Header */}
      <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30 shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={onBackToHub}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer border border-slate-700"
              title="Volver al menú principal"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center font-bold">
                <Briefcase className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base font-bold text-white tracking-tight line-clamp-1">
                  {currentUser.name}
                </h1>
                <p className="text-[11px] text-slate-400">
                  Estado patrimonial y contable de la empresa
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="bg-slate-800/90 px-3 py-1.5 rounded-xl border border-slate-700 text-right">
              <span className="text-[10px] text-slate-400 block uppercase tracking-wider">
                Cuenta bancaria IBAN
              </span>
              <span className="text-xs font-mono font-bold text-slate-200">
                {currentUser.accountNumber}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {/* Banner Messages */}
        {error && (
          <div className="mb-6 p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-medium flex items-center justify-between gap-2 shadow-xs">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              onClick={() => setError(null)}
              className="text-xs underline text-red-600 hover:text-red-900 cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        )}

        {successMsg && (
          <div className="mb-6 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center justify-between gap-2 shadow-xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
            <button
              onClick={() => setSuccessMsg(null)}
              className="text-xs underline text-emerald-600 hover:text-emerald-900 cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        )}

        {loading ? (
          <div className="py-20 text-center">
            <RefreshCw className="w-8 h-8 text-emerald-600 animate-spin mx-auto mb-2" />
            <p className="text-xs text-slate-500">
              Cargando estado financiero de la empresa...
            </p>
          </div>
        ) : !data ? (
          <div className="py-12 text-center text-xs text-slate-500">
            No se encontraron datos de la empresa.
          </div>
        ) : (
          <>
            {/* Balance Overview Stats Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
              {/* Bank Balance */}
              <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-500">
                      Saldo en cuenta bancaria
                    </span>
                    <div className="p-2 bg-amber-50 rounded-xl text-amber-600">
                      <Landmark className="w-4 h-4" />
                    </div>
                  </div>
                  <div className="text-2xl font-black text-slate-900">
                    {formatNumber(data.summary.bankBalance)} €
                  </div>
                  <span className="text-[10px] text-slate-400 mt-1 block">
                    Tesorería disponible en el banco simulado
                  </span>
                </div>
                {onGoToBank && (
                  <div className="mt-4 pt-2 border-t border-slate-100">
                    <button
                      onClick={onGoToBank}
                      className="w-full py-2 bg-amber-800 hover:bg-amber-900 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Landmark className="w-3.5 h-3.5" />
                      <span>Acceder al banco</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Navigation Tabs - Modern Executive Pill Deck Layout */}
            <div className="bg-slate-100/90 border border-slate-200/90 p-2 rounded-2xl shadow-xs mb-6">
              <div className="flex flex-wrap items-center gap-2">
                {[
                  {
                    id: "owned" as const,
                    label: "Inmuebles en propiedad",
                    count: data.acquisitions.filter((a) => a.operation === "compra").length,
                    icon: Building2,
                    badgeColor: "bg-emerald-100 text-emerald-800",
                  },
                  {
                    id: "rented" as const,
                    label: "Inmuebles alquiler",
                    count: data.acquisitions.filter((a) => a.operation === "alquiler").length,
                    icon: FileText,
                    badgeColor: "bg-indigo-100 text-indigo-800",
                  },
                  {
                    id: "machinery" as const,
                    label: "Maquinaria",
                    count: data.machineryAcquisitions?.length || 0,
                    icon: Wrench,
                    badgeColor: "bg-amber-100 text-amber-800",
                  },
                  {
                    id: "vehicles" as const,
                    label: "Vehículos",
                    count: vehiclesLoaded
                      ? modularVehicles.length
                      : isVehiclesLoading
                        ? "..."
                        : vehiclesError
                          ? "!"
                          : null,
                    icon: Truck,
                    badgeColor: "bg-blue-100 text-blue-800",
                  },
                  {
                    id: "inventory" as const,
                    label: "Existencias",
                    count: null,
                    icon: Boxes,
                    badgeColor: "bg-emerald-100 text-emerald-800",
                  },
                  {
                    id: "employees" as const,
                    label: "Empleados",
                    count:
                      data.hiredEmployees?.filter(
                        (e) => e.status !== "despedido",
                      ).length || 0,
                    icon: Users,
                    badgeColor: "bg-blue-100 text-blue-800",
                  },
                  {
                    id: "loans" as const,
                    label: "Préstamos",
                    count: data.loans?.filter((l) => l.status === "active").length || 0,
                    icon: Landmark,
                    badgeColor: "bg-slate-200 text-slate-800",
                  },
                  ...(electricityContract
                    ? [
                        {
                          id: "energia" as const,
                          label: "Energía / luz",
                          count: `${electricityContract.contractedPowerKw} kW`,
                          icon: Zap,
                          badgeColor: "bg-amber-100 text-amber-800",
                        },
                      ]
                    : []),
                  {
                    id: "telecom" as const,
                    label: "Teléfono / internet",
                    count: telecomContracts.length,
                    icon: PhoneCall,
                    badgeColor: "bg-blue-100 text-blue-800",
                  },
                  {
                    id: "muebles_informatica" as const,
                    label: "Muebles / informática",
                    count: officeOrders.length,
                    icon: ShoppingBag,
                    badgeColor: "bg-amber-100 text-amber-800",
                  },
                ].map((tab) => {
                  const isActive = activeTab === tab.id;
                  const IconComponent = tab.icon;

                  return (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all duration-150 cursor-pointer flex items-center gap-2 group ${
                        isActive
                          ? "bg-slate-900 text-white shadow-md ring-1 ring-slate-900/10 scale-[1.01]"
                          : "bg-white/90 hover:bg-white text-slate-700 hover:text-slate-900 border border-slate-200/80 shadow-2xs"
                      }`}
                    >
                      <div
                        className={`p-1 rounded-lg transition-colors ${
                          isActive
                            ? "bg-white/20 text-white"
                            : "bg-slate-100 text-slate-600 group-hover:bg-slate-200/70"
                        }`}
                      >
                        <IconComponent className="w-3.5 h-3.5" />
                      </div>
                      <span>{tab.label}</span>
                      {tab.count !== null && tab.count !== undefined && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold transition-colors ${
                            isActive
                              ? "bg-white/20 text-white"
                              : `${tab.badgeColor} border border-black/5`
                          }`}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* TAB 1: OWNED PROPERTIES */}
            {activeTab === "owned" && (
              <div className="space-y-4">
                {data.acquisitions.filter((a) => a.operation === "compra")
                  .length === 0 ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
                    Tu empresa aún no posee ningún inmueble comercial o
                    industrial en propiedad. Puedes adquirir naves, almacenes o
                    locales desde el portal inmobiliario.
                  </div>
                ) : (
                  <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider">
                            <th className="p-3.5">Inmueble</th>
                            <th className="p-3.5">Ubicación</th>
                            <th className="p-3.5">Superficie</th>
                            <th className="p-3.5">Precio base</th>
                            <th className="p-3.5">IVA (21%)</th>
                            <th className="p-3.5">
                              Desglose suelo / edificación
                            </th>
                            <th className="p-3.5">Modalidad pago</th>
                            <th className="p-3.5 text-right">
                              Acciones y documentos
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-medium">
                          {data.acquisitions
                            .filter((a) => a.operation === "compra")
                            .map((acq) => {
                              const landVal =
                                (acq.basePrice * acq.landPercentage) / 100;
                              const buildVal = acq.basePrice - landVal;
                              const isNave =
                                acq.propertyType === "nave_industrial" ||
                                acq.propertyType === "almacen" ||
                                acq.propertyType === "almacén" ||
                                acq.propertyType === "almacen_logistico" ||
                                acq.type === "nave_industrial" ||
                                acq.type === "almacen" ||
                                acq.propertyTitle
                                  ?.toLowerCase()
                                  .includes("nave") ||
                                acq.propertyTitle
                                  ?.toLowerCase()
                                  .includes("almacén") ||
                                acq.propertyTitle
                                  ?.toLowerCase()
                                  .includes("almacen");

                              return (
                                <tr
                                  key={acq.id}
                                  className="hover:bg-slate-50/80 transition"
                                >
                                  <td className="p-3.5">
                                    <div className="flex items-center gap-2">
                                      <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold">
                                        <Building2 className="w-4 h-4" />
                                      </div>
                                      <div>
                                        <span className="font-bold text-slate-900 block">
                                          {acq.propertyTitle}
                                        </span>
                                        <span className="text-[10px] text-slate-400">
                                          Comprado el{" "}
                                          {new Date(
                                            acq.purchaseDate,
                                          ).toLocaleDateString("es-ES")}
                                        </span>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="p-3.5 text-slate-600">
                                    {acq.location}
                                  </td>
                                  <td className="p-3.5 font-bold">
                                    {acq.surfaceM2} m²
                                  </td>
                                  <td className="p-3.5 font-bold text-slate-900">
                                    {formatNumber(acq.basePrice)} €
                                  </td>
                                  <td className="p-3.5 text-slate-600">
                                    {formatNumber(acq.ivaAmount)} €
                                  </td>
                                  <td className="p-3.5">
                                    <div className="text-[11px] space-y-0.5">
                                      <span className="block text-slate-700">
                                        Suelo ({acq.landPercentage}%):{" "}
                                        <strong>
                                          {formatNumber(landVal)} €
                                        </strong>
                                      </span>
                                      <span className="block text-slate-500">
                                        Edificación ({100 - acq.landPercentage}
                                        %):{" "}
                                        <strong>
                                          {formatNumber(buildVal)} €
                                        </strong>
                                      </span>
                                    </div>
                                  </td>
                                  <td className="p-3.5">
                                    <span
                                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                                        acq.paymentMethod === "contado"
                                          ? "bg-emerald-100 text-emerald-800"
                                          : "bg-amber-100 text-amber-800"
                                      }`}
                                    >
                                      {acq.paymentMethod === "contado"
                                        ? "Al contado"
                                        : "Pago aplazado"}
                                    </span>
                                  </td>
                                  <td className="p-3.5 text-right space-x-2">
                                    {isNave && (
                                      <button
                                        onClick={() =>
                                          setSelectedNaveForFloorPlan(acq)
                                        }
                                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[11px] font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                                        title="Ver y distribuir la superficie entre almacén y oficinas"
                                      >
                                        <LayoutGrid className="w-3.5 h-3.5 text-blue-200" />
                                        <span>Plano de distribución</span>
                                      </button>
                                    )}
                                    <button
                                      onClick={() =>
                                        setSelectedPropertyForPayments(acq)
                                      }
                                      className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-[11px] font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                                      title="Ver historial y desglose de pagos realizados y pendientes"
                                    >
                                      <CreditCard className="w-3.5 h-3.5 text-emerald-300" />
                                      <span>Detalle de pagos</span>
                                    </button>
                                    <button
                                      onClick={() =>
                                        setActiveDocumentModal({
                                          type: "property_invoice",
                                          acquisition: acq,
                                        })
                                      }
                                      className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[11px] font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                                    >
                                      <Receipt className="w-3.5 h-3.5 text-amber-400" />
                                      <span>Ver factura</span>
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: RENTED PROPERTIES */}
            {activeTab === "rented" && (
              <div className="space-y-4">
                {data.acquisitions.filter((a) => a.operation === "alquiler")
                  .length === 0 ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
                    No dispones de contratos de alquiler vigentes.
                  </div>
                ) : (
                  <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider">
                            <th className="p-3.5">Inmueble</th>
                            <th className="p-3.5">Ubicación</th>
                            <th className="p-3.5">Superficie</th>
                            <th className="p-3.5">Renta base mensual</th>
                            <th className="p-3.5">IVA (21%)</th>
                            <th className="p-3.5">Fianza pagada</th>
                            <th className="p-3.5">Modalidad de pago</th>
                            <th className="p-3.5 text-right">Acciones</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-medium">
                          {data.acquisitions
                            .filter((a) => a.operation === "alquiler")
                            .map((acq) => {
                              const baseRent =
                                acq.basePrice ||
                                (acq.monthlyRent ? acq.monthlyRent / 1.21 : 0);
                              const ivaRent = acq.monthlyRent
                                ? acq.monthlyRent - baseRent
                                : baseRent * 0.21;
                              const deposit = acq.depositPaid || baseRent * 2;
                              const isNave =
                                acq.propertyType === "nave_industrial" ||
                                acq.propertyType === "almacen" ||
                                acq.propertyType === "almacén" ||
                                acq.propertyType === "almacen_logistico" ||
                                acq.type === "nave_industrial" ||
                                acq.type === "almacen" ||
                                acq.propertyTitle
                                  ?.toLowerCase()
                                  .includes("nave") ||
                                acq.propertyTitle
                                  ?.toLowerCase()
                                  .includes("almacén") ||
                                acq.propertyTitle
                                  ?.toLowerCase()
                                  .includes("almacen");

                              return (
                                <tr
                                  key={acq.id}
                                  className="hover:bg-slate-50/80 transition"
                                >
                                  <td className="p-3.5">
                                    <div className="flex items-center gap-2">
                                      <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center font-bold">
                                        <Building2 className="w-4 h-4" />
                                      </div>
                                      <div>
                                        <span className="font-bold text-slate-900 block">
                                          {acq.propertyTitle}
                                        </span>
                                        <span className="text-[10px] text-slate-400">
                                          Arrendado desde{" "}
                                          {new Date(
                                            acq.purchaseDate,
                                          ).toLocaleDateString("es-ES")}
                                        </span>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="p-3.5 text-slate-600">
                                    {acq.location}
                                  </td>
                                  <td className="p-3.5 font-bold">
                                    {acq.surfaceM2} m²
                                  </td>
                                  <td className="p-3.5 font-bold text-slate-900">
                                    {formatNumber(baseRent)} €/mes
                                  </td>
                                  <td className="p-3.5 text-slate-600">
                                    {formatNumber(ivaRent)} €/mes
                                  </td>
                                  <td className="p-3.5 font-bold text-amber-900">
                                    {formatNumber(deposit)} €
                                  </td>
                                  <td className="p-3.5">
                                    <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                                      Domiciliación bancaria
                                    </span>
                                  </td>
                                  <td className="p-3.5 text-right space-x-2">
                                    {isNave && (
                                      <button
                                        onClick={() =>
                                          setSelectedNaveForFloorPlan(acq)
                                        }
                                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[11px] font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                                        title="Ver y distribuir la superficie entre almacén y oficinas"
                                      >
                                        <LayoutGrid className="w-3.5 h-3.5 text-blue-200" />
                                        <span>Plano de distribución</span>
                                      </button>
                                    )}
                                    <button
                                      onClick={() =>
                                        setSelectedPropertyForPayments(acq)
                                      }
                                      className="px-3 py-1.5 bg-indigo-700 hover:bg-indigo-800 text-white rounded-xl text-[11px] font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                                      title="Ver historial y desglose de pagos realizados y pendientes por fechas, vencimiento y estado"
                                    >
                                      <CreditCard className="w-3.5 h-3.5 text-indigo-300" />
                                      <span>Detalle de pagos</span>
                                    </button>
                                    <button
                                      onClick={() =>
                                        setActiveDocumentModal({
                                          type: "property_invoice",
                                          acquisition: acq,
                                        })
                                      }
                                      title="Ver factura inicial del contrato de arrendamiento (fianza + 1.ª mensualidad)"
                                      className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[11px] font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                                    >
                                      <Receipt className="w-3.5 h-3.5 text-amber-400" />
                                      <span>Ver factura</span>
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 7: ENERGIA / LUZ */}
            {activeTab === "energia" && (
              <div className="space-y-6">
                <ElectricitySupplyCard
                  acquisitions={data.acquisitions}
                  machinery={data.machineryAcquisitions || []}
                  employees={data.hiredEmployees || []}
                  floorPlans={naveFloorPlans}
                  contracts={electricityContracts}
                  currentContract={electricityContract}
                  onContractSupply={handleContractElectricity}
                />

                <ElectricityAssetTab
                  acquisitions={data.acquisitions}
                  machinery={data.machineryAcquisitions || []}
                  contract={electricityContract}
                  contracts={electricityContracts}
                  bills={electricityBills}
                  studentName={currentUser.name}
                  onOpenContractCard={() => {}}
                />
              </div>
            )}

            {/* TAB 3: MACHINERY */}
            {activeTab === "machinery" && (
              <div className="space-y-4">
                {!data.machineryAcquisitions ||
                data.machineryAcquisitions.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
                    Tu empresa aún no dispone de maquinaria industrial. Puedes
                    adquirir líneas de producción desde la sección de
                    Maquinaria.
                  </div>
                ) : (
                  <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-xs">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider">
                            <th className="p-3.5">Maquinaria</th>
                            <th className="p-3.5">Ubicación instalación</th>
                            <th className="p-3.5">Capacidad producción</th>
                            <th className="p-3.5">Inversión base</th>
                            <th className="p-3.5">IVA (21%)</th>
                            <th className="p-3.5">
                              <div className="flex items-center gap-1.5">
                                <span>Estado maquinaria</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShowMachineryInfoModal(true)
                                  }
                                  className="p-1 hover:bg-slate-200 rounded-full text-slate-500 hover:text-amber-700 transition cursor-pointer"
                                  title="Ver definición de estados de la maquinaria"
                                >
                                  <Info className="w-3.5 h-3.5 text-amber-600" />
                                </button>
                              </div>
                            </th>
                            <th className="p-3.5">Modalidad de pago</th>
                            <th className="p-3.5 text-right">Acciones</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-medium">
                          {data.machineryAcquisitions.map((mac) => {
                            const isPendingEnergy =
                              mac.status === "pendiente_energia";
                            const isAssembly =
                              mac.status === "montaje" || mac.status === "en_montaje";
                            const baseVal =
                              mac.basePrice || mac.totalPrice / 1.21;
                            const ivaVal =
                              mac.ivaAmount || mac.totalPrice - baseVal;

                            return (
                              <tr
                                key={mac.id}
                                className="hover:bg-slate-50/80 transition"
                              >
                                <td className="p-3.5">
                                  <div className="flex items-center gap-2">
                                    <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center font-bold">
                                      <Wrench className="w-4 h-4" />
                                    </div>
                                    <div>
                                      <span className="font-bold text-slate-900 block">
                                        {mac.title}
                                      </span>
                                      <span className="text-[10px] text-amber-800 font-semibold">
                                        {mac.optionTitle}
                                      </span>
                                    </div>
                                  </div>
                                </td>
                                <td className="p-3.5 text-slate-600">
                                  {mac.installationNaveTitle} (
                                  {mac.installationSurfaceM2} m²)
                                </td>
                                <td className="p-3.5 font-bold font-mono text-amber-900">
                                  {mac.productionCapacityUnitsPerHour} unid /
                                  hora
                                </td>
                                <td className="p-3.5 font-bold text-slate-900">
                                  {formatNumber(baseVal)} €
                                </td>
                                <td className="p-3.5 text-slate-600">
                                  {formatNumber(ivaVal)} €
                                </td>
                                <td className="p-3.5">
                                  {(() => {
                                    if (isPendingEnergy) {
                                      return (
                                        <div className="flex flex-col gap-1 items-start">
                                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-rose-100 text-rose-800 border border-rose-300 flex items-center gap-1">
                                            <Zap className="w-3 h-3 text-rose-600" />
                                            Montaje pausado (Falta Luz)
                                          </span>
                                          <button
                                            onClick={() =>
                                              setActiveTab("energia")
                                            }
                                            className="text-[10px] text-amber-700 font-bold hover:underline cursor-pointer"
                                          >
                                            Contratar Luz (
                                            {mac.requiredPowerKW || 35} kW)
                                          </button>
                                        </div>
                                      );
                                    }

                                    if (isAssembly) {
                                      return (
                                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-amber-100 text-amber-800 border border-amber-300 animate-pulse">
                                          En montaje (8 horas)
                                        </span>
                                      );
                                    }

                                    // Mounted! Calculate operational requirements & producing shifts
                                    const assignedOperators = (
                                      data.hiredEmployees || []
                                    ).filter(
                                      (e) => e.assignedMachineryId
                                        ? (String(e.assignedMachineryId) === String(mac.id) || String(e.assignedMachineryId) === String(mac.machineryId))
                                        : Boolean(e.assignedMachineryTitle && (e.assignedMachineryTitle === mac.title || e.assignedMachineryTitle === mac.lineTitle))
                                    );
                                    const mOp = assignedOperators.filter(
                                      (e) => (Number(e.shift) || 1) === 1,
                                    ).length;
                                    const aOp = assignedOperators.filter(
                                      (e) => Number(e.shift) === 2,
                                    ).length;
                                    const nOp = assignedOperators.filter(
                                      (e) => Number(e.shift) === 3,
                                    ).length;

                                    const totalRawKg =
                                      (inventoryData?.rawMaterials
                                        ?.fragmentos_hierro_kg || 0) +
                                      (inventoryData?.rawMaterials
                                        ?.fragmentos_metal_kg || 0) +
                                      (inventoryData?.rawMaterials
                                        ?.pellets_plastico_kg || 0) +
                                      (inventoryData?.rawMaterials
                                        ?.pegamento_epoxi_kg || 0);
                                    const hasRawMaterials = totalRawKg > 0;

                                    if (!vehiclesLoaded) {
                                      return vehiclesError ? (
                                        <div className="flex flex-col gap-1 items-start">
                                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200 inline-flex items-center gap-1">
                                            Error al comprobar flota
                                          </span>
                                          <button
                                            type="button"
                                            onClick={handleRetryVehicles}
                                            className="text-[10px] font-bold text-indigo-700 hover:underline cursor-pointer"
                                          >
                                            Reintentar carga de vehículos
                                          </button>
                                        </div>
                                      ) : (
                                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200 inline-flex items-center gap-1">
                                          Comprobando carretillas...
                                        </span>
                                      );
                                    }

                                    const ownedForklifts = modularVehicles.filter(
                                      (v) =>
                                        v.vehicleType ===
                                        "carretilla_elevadora",
                                    ).length;
                                    const hasForklifts = ownedForklifts >= 1;

                                    const hasElectricity =
                                      (electricityContracts &&
                                        electricityContracts.some(
                                          (e) => e.status === "active",
                                        )) ||
                                      Boolean(electricityContract);

                                    const shift1Producing =
                                      mOp >= 2 &&
                                      hasForklifts &&
                                      hasRawMaterials &&
                                      hasElectricity;
                                    const shift2Producing =
                                      aOp >= 2 &&
                                      hasForklifts &&
                                      hasRawMaterials &&
                                      hasElectricity;
                                    const shift3Producing =
                                      nOp >= 2 &&
                                      hasForklifts &&
                                      hasRawMaterials &&
                                      hasElectricity;

                                    const producingShifts: {
                                      shiftNum: number;
                                      name: string;
                                    }[] = [];
                                    if (shift1Producing)
                                      producingShifts.push({
                                        shiftNum: 1,
                                        name: "Turno 1 (Mañana)",
                                      });
                                    if (shift2Producing)
                                      producingShifts.push({
                                        shiftNum: 2,
                                        name: "Turno 2 (Tarde)",
                                      });
                                    if (shift3Producing)
                                      producingShifts.push({
                                        shiftNum: 3,
                                        name: "Turno 3 (Noche)",
                                      });

                                    if (producingShifts.length > 0) {
                                      return (
                                        <div className="flex flex-col gap-1 items-start">
                                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-emerald-100 text-emerald-800 border border-emerald-300 inline-flex items-center gap-1">
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping"></span>
                                            Operativa - Encendida
                                          </span>
                                          <div className="text-[10px] text-slate-700 space-y-0.5 mt-0.5">
                                            <p className="font-bold text-emerald-800">
                                              Produciendo (Lunes a Viernes):
                                            </p>
                                            {producingShifts.map((ps) => (
                                              <p
                                                key={ps.shiftNum}
                                                className="flex items-center gap-1 text-slate-700 font-semibold"
                                              >
                                                <span className="text-emerald-600 font-bold">
                                                  •
                                                </span>{" "}
                                                {ps.name}
                                              </p>
                                            ))}
                                            <p className="text-[9px] text-slate-500 font-medium italic pt-0.5">
                                              Parada técnica obligatoria los fines de semana (Sáb-Dom).
                                            </p>
                                          </div>
                                        </div>
                                      );
                                    }

                                    const missingReasons: string[] = [];
                                    if (!hasElectricity) {
                                      missingReasons.push(
                                        "Falta contrato de luz activo",
                                      );
                                    }
                                    if (!hasForklifts) {
                                      missingReasons.push(
                                        "Falta carretilla elevadora (mín. 1 en la nave)",
                                      );
                                    }
                                    if (!hasRawMaterials) {
                                      missingReasons.push(
                                        "Falta materia prima almacenada",
                                      );
                                    }
                                    if (mOp < 2 && aOp < 2 && nOp < 2) {
                                      missingReasons.push(
                                        "Faltan operarios (mín. 2 por turno)",
                                      );
                                    } else {
                                      if (mOp > 0 && mOp < 2)
                                        missingReasons.push(
                                          `Turno 1: ${mOp}/2 operarios`,
                                        );
                                      if (aOp > 0 && aOp < 2)
                                        missingReasons.push(
                                          `Turno 2: ${aOp}/2 operarios`,
                                        );
                                      if (nOp > 0 && nOp < 2)
                                        missingReasons.push(
                                          `Turno 3: ${nOp}/2 operarios`,
                                        );
                                    }

                                    return (
                                      <div className="flex flex-col gap-1 items-start">
                                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-slate-200 text-slate-800 border border-slate-300 inline-flex items-center gap-1">
                                          Operativa - Apagada
                                        </span>
                                        <div className="text-[10px] text-slate-500 space-y-0.5 mt-0.5">
                                          {missingReasons.map((reason, idx) => (
                                            <p
                                              key={idx}
                                              className="flex items-center gap-1 text-rose-700 font-medium"
                                            >
                                              <span>•</span> {reason}
                                            </p>
                                          ))}
                                        </div>
                                      </div>
                                    );
                                  })()}
                                </td>
                                <td className="p-3.5">
                                  <span
                                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                                      mac.paymentMethod === "contado"
                                        ? "bg-emerald-100 text-emerald-800"
                                        : "bg-amber-100 text-amber-800"
                                    }`}
                                  >
                                    {mac.paymentMethod === "contado"
                                      ? "Al contado"
                                      : "Pago aplazado"}
                                  </span>
                                </td>
                                <td className="p-3.5 text-right space-x-2">
                                  <button
                                    onClick={() => {
                                      setRelocateModalMachinery(mac);
                                      setTargetRelocateNaveId("");
                                      setRelocateError(null);
                                      setRelocateSuccess(null);
                                    }}
                                    disabled={Boolean(
                                      mac.relocationStatus &&
                                      mac.relocationStatus !== "completed",
                                    )}
                                    className="px-3 py-1.5 bg-indigo-700 hover:bg-indigo-800 text-white rounded-xl text-[11px] font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                                    title="Cambiar o trasladar esta máquina a otra nave industrial"
                                  >
                                    <Truck className="w-3.5 h-3.5 text-indigo-300" />
                                    <span>Cambiar / trasladar de nave</span>
                                  </button>
                                  <button
                                    onClick={() =>
                                      setSelectedPropertyForPayments(mac as any)
                                    }
                                    className="px-3 py-1.5 bg-amber-700 hover:bg-amber-800 text-white rounded-xl text-[11px] font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                                    title="Ver detalle de pagos a realizar por fechas, vencimiento y estado"
                                  >
                                    <CreditCard className="w-3.5 h-3.5 text-amber-300" />
                                    <span>Detalle de pagos</span>
                                  </button>
                                  <button
                                    onClick={() =>
                                      setActiveDocumentModal({
                                        type: "machinery_invoice",
                                        machineryAcquisition: mac,
                                      })
                                    }
                                    className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[11px] font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                                    title="Ver factura oficial de la compra anterior de la maquinaria"
                                  >
                                    <Receipt className="w-3.5 h-3.5 text-amber-400" />
                                    <span>Factura compra</span>
                                  </button>
                                  {(mac.relocationInvoices?.length > 0 ||
                                    mac.relocationInvoice) && (
                                    <button
                                      onClick={() =>
                                        setActiveDocumentModal({
                                          type: "machinery_relocation_invoice",
                                          machineryAcquisition: mac,
                                          relocationInvoice:
                                            mac.relocationInvoices?.[0] ||
                                            mac.relocationInvoice,
                                        })
                                      }
                                      className="px-3 py-1.5 bg-indigo-900 hover:bg-indigo-800 text-white rounded-xl text-[11px] font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                                      title="Ver y descargar factura oficial del servicio de traslado, transporte y montaje"
                                    >
                                      <Truck className="w-3.5 h-3.5 text-indigo-300" />
                                      <span>Factura traslado</span>
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB INVENTORY: ALMACÉN Y ESTADO DE PRODUCCIÓN / MERCADERÍAS */}
            {activeTab === "inventory" &&
              (() => {
                const studentLevel = currentUser.level || 1;
                const isLevel1 = studentLevel === 1;

                // Calculate delivered orders purchased by student in Mercado
                const deliveredBoughtOrders = userOrders.filter(
                  (o) =>
                    o.studentId === currentUser.id &&
                    ["entregado", "finalizado", "facturado"].includes(o.status),
                );

                // Calculate Destornilladores con Punta Estrella and Destornilladores con Punta Plana
                let destornilladoresEstrella = 0;
                let destornilladoresPlana = 0;

                if (inventoryData?.producedGoods) {
                  destornilladoresEstrella =
                    inventoryData.producedGoods.destornilladores_punta_estrella ??
                    inventoryData.producedGoods.destornilladores_hierro ??
                    0;
                  destornilladoresPlana =
                    inventoryData.producedGoods.destornilladores_punta_plana ??
                    inventoryData.producedGoods.destornilladores_metal ??
                    0;
                  if (
                    inventoryData.producedGoods.producedScrewdriversUnits &&
                    destornilladoresEstrella === 0 &&
                    destornilladoresPlana === 0
                  ) {
                    destornilladoresEstrella =
                      inventoryData.producedGoods.producedScrewdriversUnits;
                  }
                } else {
                  deliveredBoughtOrders.forEach((ord) => {
                    if (ord.items && ord.items.length > 0) {
                      ord.items.forEach((it) => {
                        const titleLower = (
                          it.materialTitle || ""
                        ).toLowerCase();
                        if (
                          titleLower.includes("plana") ||
                          titleLower.includes("metal") ||
                          it.materialType === "metal"
                        ) {
                          destornilladoresPlana += it.quantity || 0;
                        } else {
                          destornilladoresEstrella += it.quantity || 0;
                        }
                      });
                    } else {
                      const titleLower = (
                        ord.materialTitle || ""
                      ).toLowerCase();
                      if (
                        titleLower.includes("plana") ||
                        titleLower.includes("metal") ||
                        ord.materialType === "metal"
                      ) {
                        destornilladoresPlana += ord.quantity || 0;
                      } else {
                        destornilladoresEstrella += ord.quantity || 0;
                      }
                    }
                  });
                }

                const destornilladoresHierro = destornilladoresEstrella;
                const destornilladoresMetal = destornilladoresPlana;

                const warehouseProperties = (data?.acquisitions || []).filter((a) => {
                  const pType = (a.propertyType || a.type || "").toLowerCase();
                  const title = (a.propertyTitle || a.title || "").toLowerCase();
                  return (
                    ["nave_industrial", "almacen", "almacen_logistico", "industrial", "warehouse"].includes(pType) ||
                    title.includes("nave") ||
                    title.includes("almacen") ||
                    title.includes("almacén")
                  );
                });

                return (
                  <div className="space-y-6">
                    {/* Top Header Banner */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-900 text-white p-5 rounded-2xl border border-slate-800 shadow-md">
                      <div>
                        <h3 className="text-lg font-bold font-display flex items-center gap-2">
                          <Boxes className="w-5 h-5 text-emerald-400" />
                          <span>
                            {isLevel1
                              ? "Almacenes de materia prima y productos terminados"
                              : "Almacén de mercaderías y gestión de stock"}
                          </span>
                        </h3>
                        <p className="text-xs text-slate-300 mt-1">
                          {isLevel1
                            ? "El inventario de materias primas se consume y los productos terminados se fabrican automáticamente por hora de simulación en función de los turnos de la maquinaria operativa."
                            : "Consulta tu stock de mercaderías adquiridas en el Mercado y el historial de recepciones de mercancía."}
                        </p>
                      </div>
                      <button
                        onClick={() => fetchInventoryData()}
                        disabled={isRefreshingInventory}
                        className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-xs cursor-pointer self-start sm:self-auto"
                      >
                        <RefreshCw className={`w-4 h-4 ${isRefreshingInventory ? "animate-spin" : ""}`} />
                        <span>{isRefreshingInventory ? "Actualizando stock..." : "Actualizar stock"}</span>
                      </button>
                    </div>

                    {inventoryRefreshError && (
                      <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-xs font-medium flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                          <span>{inventoryRefreshError}</span>
                        </div>
                        <button
                          onClick={() => setInventoryRefreshError(null)}
                          className="text-red-500 hover:text-red-700 font-bold cursor-pointer"
                          aria-label="Cerrar aviso de error"
                        >
                          ✕
                        </button>
                      </div>
                    )}

                    {/* Section 1: Materia prima almacenada (SOLO NIVEL 1) */}
                    {isLevel1 && (
                      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                        <h4 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-4 flex items-center gap-2">
                          <Package className="w-4 h-4 text-amber-600" />
                          <span>
                            Materia prima en almacén (inputs de fabricación)
                          </span>
                        </h4>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                            <p className="text-xs font-semibold text-slate-500">
                              Fragmentos de hierro
                            </p>
                            <p className="text-xl font-bold font-mono text-slate-900 mt-1">
                              {formatNumber(
                                inventoryData?.rawMaterials
                                  ?.fragmentos_hierro_kg ??
                                  inventoryData?.inventory?.ironKg ??
                                  0,
                                2
                              )}{" "}
                              <span className="text-xs text-slate-500">kg</span>
                            </p>
                            <p className="text-[11px] text-slate-400 mt-1">
                              Pallets de 1.000 kg
                            </p>
                          </div>

                          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                            <p className="text-xs font-semibold text-slate-500">
                              Pellets de plástico
                            </p>
                            <p className="text-xl font-bold font-mono text-slate-900 mt-1">
                              {formatNumber(
                                inventoryData?.rawMaterials
                                  ?.pellets_plastico_kg ??
                                  inventoryData?.inventory?.plasticKg ??
                                  0,
                                2
                              )}{" "}
                              <span className="text-xs text-slate-500">kg</span>
                            </p>
                            <p className="text-[11px] text-slate-400 mt-1">
                              Sacos de 25 kg (40/palet)
                            </p>
                          </div>

                          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                            <p className="text-xs font-semibold text-slate-500">
                              Pegamento epoxi
                            </p>
                            <p className="text-xl font-bold font-mono text-slate-900 mt-1">
                              {formatNumber(
                                inventoryData?.rawMaterials
                                  ?.pegamento_epoxi_kg ??
                                  inventoryData?.inventory?.epoxiKg ??
                                  0,
                                2
                              )}{" "}
                              <span className="text-xs text-slate-500">kg</span>
                            </p>
                            <p className="text-[11px] text-slate-400 mt-1">
                              Latas de 5 kg
                            </p>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Section 2: Productos Fabricados / Mercaderías */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                        <h4 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                          <Factory className="w-4 h-4 text-emerald-600" />
                          <span>
                            {isLevel1 ? "Productos fabricados" : "Mercaderías"}
                          </span>
                        </h4>

                        <button
                          onClick={() => handleOpenTransferModal()}
                          className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-4 py-2 rounded-xl shadow transition-all self-start sm:self-auto"
                        >
                          <Truck className="w-4 h-4" />
                          <span>Enviar existencias a otro alumno</span>
                        </button>
                      </div>

                      {isLevel1 ? (
                        (() => {
                          const currentRodMode =
                            inventoryData?.producedGoods?.rodProductionMode ??
                            inventoryData?.inventory?.rodProductionMode ??
                            null;
                          const isProducingEstrella = currentRodMode === "estrella";
                          const isProducingPlana = currentRodMode === "plana";

                          const starRods =
                            inventoryData?.producedGoods?.varillas_punta_estrella ??
                            inventoryData?.producedGoods?.varillas_hierro_punta ??
                            inventoryData?.inventory?.producedStarRodsUnits ??
                            inventoryData?.inventory?.producedIronRodsUnits ??
                            0;

                          const flatRods =
                            inventoryData?.producedGoods?.varillas_punta_plana ??
                            inventoryData?.producedGoods?.varillas_metal_punta ??
                            inventoryData?.inventory?.producedFlatRodsUnits ??
                            inventoryData?.inventory?.producedMetalRodsUnits ??
                            0;

                          const line1OpCount = (data?.machineryAcquisitions || []).filter(
                            (m) => m.category === "metal_hierro" && m.status === "operativa" && (!m.relocationStatus || m.relocationStatus === "completed")
                          ).length || 1;

                          const line2OpCount = (data?.machineryAcquisitions || []).filter(
                            (m) => (m.category === "plastico_montaje" || m.category === "plastico_ensamblaje") && m.status === "operativa" && (!m.relocationStatus || m.relocationStatus === "completed")
                          ).length || 1;

                          return (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                              {/* Varillas con Punta Estrella */}
                              <div className={`border rounded-xl p-4 flex flex-col justify-between transition-all ${
                                isProducingEstrella
                                  ? "bg-amber-50/80 border-amber-300 ring-2 ring-amber-400/40"
                                  : "bg-slate-50/60 border-slate-200"
                              }`}>
                                <div>
                                  <div className="flex items-center justify-between">
                                    <p className="text-xs font-bold text-amber-950 uppercase">
                                      Varillas con punta estrella
                                    </p>
                                    {isProducingEstrella && (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-200 text-amber-900 border border-amber-300 uppercase animate-pulse">
                                        Activo
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-2xl font-black font-mono text-amber-700 mt-1">
                                    {formatNumber(starRods, 0)}{" "}
                                    <span className="text-xs font-normal text-amber-800">
                                      unidades
                                    </span>
                                  </p>
                                  <p className="text-xs text-slate-600 mt-2">
                                    • Producción: 100 u/hora por máquina en Línea 1
                                    {line1OpCount > 1 ? ` (Capacidad Total: ${line1OpCount * 100} u/h con ${line1OpCount} máquinas).` : "."}
                                    <br />• Consumo: 49,5g de fragmentos de hierro por varilla.
                                  </p>
                                </div>
                                <button
                                  onClick={() => handleSetRodProductionMode("estrella")}
                                  disabled={isUpdatingRodMode}
                                  className={`mt-4 w-full py-2 px-3 rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                                    isProducingEstrella
                                      ? "bg-amber-600 hover:bg-amber-700 text-white border border-amber-700 shadow-md ring-2 ring-amber-400/50"
                                      : "bg-white hover:bg-amber-100/70 text-slate-700 border border-slate-300"
                                  }`}
                                >
                                  {isProducingEstrella ? (
                                    <>
                                      <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                                      <span>Produciendo</span>
                                    </>
                                  ) : (
                                    <span>Producir</span>
                                  )}
                                </button>
                              </div>

                              {/* Varillas con Punta Plana */}
                              <div className={`border rounded-xl p-4 flex flex-col justify-between transition-all ${
                                isProducingPlana
                                  ? "bg-emerald-50/80 border-emerald-300 ring-2 ring-emerald-400/40"
                                  : "bg-slate-50/60 border-slate-200"
                              }`}>
                                <div>
                                  <div className="flex items-center justify-between">
                                    <p className="text-xs font-bold text-emerald-950 uppercase">
                                      Varillas con punta plana
                                    </p>
                                    {isProducingPlana && (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-200 text-emerald-900 border border-emerald-300 uppercase animate-pulse">
                                        Activo
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-2xl font-black font-mono text-emerald-700 mt-1">
                                    {formatNumber(flatRods, 0)}{" "}
                                    <span className="text-xs font-normal text-emerald-800">
                                      unidades
                                    </span>
                                  </p>
                                  <p className="text-xs text-slate-600 mt-2">
                                    • Producción: 100 u/hora por máquina en Línea 1
                                    {line1OpCount > 1 ? ` (Capacidad Total: ${line1OpCount * 100} u/h con ${line1OpCount} máquinas).` : "."}
                                    <br />• Consumo: 49,5g de fragmentos de hierro por varilla.
                                  </p>
                                </div>
                                <button
                                  onClick={() => handleSetRodProductionMode("plana")}
                                  disabled={isUpdatingRodMode}
                                  className={`mt-4 w-full py-2 px-3 rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                                    isProducingPlana
                                      ? "bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-700 shadow-md ring-2 ring-emerald-400/50"
                                      : "bg-white hover:bg-emerald-100/70 text-slate-700 border border-slate-300"
                                  }`}
                                >
                                  {isProducingPlana ? (
                                    <>
                                      <span className="w-2 h-2 rounded-full bg-white animate-ping" />
                                      <span>Produciendo</span>
                                    </>
                                  ) : (
                                    <span>Producir</span>
                                  )}
                                </button>
                              </div>

                              {/* Destornilladores con Punta Estrella */}
                              <div className="bg-indigo-50/50 border border-indigo-200 rounded-xl p-4 flex flex-col justify-between">
                                <div>
                                  <p className="text-xs font-bold text-indigo-900 uppercase">
                                    Destornilladores con punta estrella
                                  </p>
                                  <p className="text-2xl font-black font-mono text-indigo-700 mt-1">
                                    {formatNumber(destornilladoresEstrella, 0)}{" "}
                                    <span className="text-xs font-normal text-indigo-800">
                                      unidades
                                    </span>
                                  </p>
                                  <p className="text-xs text-slate-600 mt-2">
                                    • Producción: 120 u/hora por máquina en Línea 2
                                    {line2OpCount > 1 ? ` (Capacidad Total: ${line2OpCount * 120} u/h con ${line2OpCount} máquinas).` : "."}
                                    <br />• Consumo: 1 varilla punta estrella + 27,5g plástico + 0,5g epoxi.
                                  </p>
                                </div>
                              </div>

                              {/* Destornilladores con Punta Plana */}
                              <div className="bg-blue-50/50 border border-blue-200 rounded-xl p-4 flex flex-col justify-between">
                                <div>
                                  <p className="text-xs font-bold text-blue-900 uppercase">
                                    Destornilladores con punta plana
                                  </p>
                                  <p className="text-2xl font-black font-mono text-blue-700 mt-1">
                                    {formatNumber(destornilladoresPlana, 0)}{" "}
                                    <span className="text-xs font-normal text-blue-800">
                                      unidades
                                    </span>
                                  </p>
                                  <p className="text-xs text-slate-600 mt-2">
                                    • Producción: 120 u/hora por máquina en Línea 2
                                    {line2OpCount > 1 ? ` (Capacidad Total: ${line2OpCount * 120} u/h con ${line2OpCount} máquinas).` : "."}
                                    <br />• Consumo: 1 varilla punta plana + 27,5g plástico + 0,5g epoxi.
                                  </p>
                                </div>
                              </div>
                            </div>
                          );
                        })()
                      ) : (
                        /* NIVEL 2 Y 3: MERCADERÍAS */
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="bg-emerald-50/50 border border-emerald-200 rounded-xl p-5 shadow-xs">
                            <div className="flex items-center justify-between">
                              <div>
                                <p className="text-xs font-bold text-emerald-900 uppercase tracking-wide">
                                  Destornilladores con punta estrella
                                </p>
                                <p className="text-3xl font-black font-mono text-emerald-700 mt-2">
                                  {formatNumber(destornilladoresEstrella, 0)}{" "}
                                  <span className="text-sm font-semibold text-emerald-800">
                                    unidades
                                  </span>
                                </p>
                              </div>
                              <span className="text-[10px] font-extrabold px-2.5 py-1 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-300 uppercase">
                                Mercadería comercial
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 mt-3 border-t border-emerald-200/60 pt-2">
                              Adquiridos en el Mercado y recibidos en almacén
                              para comercialización.
                            </p>
                          </div>

                          <div className="bg-blue-50/50 border border-blue-200 rounded-xl p-5 shadow-xs">
                            <div className="flex items-center justify-between">
                              <div>
                                <p className="text-xs font-bold text-blue-900 uppercase tracking-wide">
                                  Destornilladores con punta plana
                                </p>
                                <p className="text-3xl font-black font-mono text-blue-700 mt-2">
                                  {formatNumber(destornilladoresPlana, 0)}{" "}
                                  <span className="text-sm font-semibold text-blue-800">
                                    unidades
                                  </span>
                                </p>
                              </div>
                              <span className="text-[10px] font-extrabold px-2.5 py-1 rounded-md bg-blue-100 text-blue-800 border border-blue-300 uppercase">
                                Mercadería comercial
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 mt-3 border-t border-blue-200/60 pt-2">
                              Adquiridos en el Mercado y recibidos en almacén
                              para comercialización.
                            </p>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Section 3: Desglose Específico de Existencias por Inmueble con Almacén */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                        <div>
                          <h4 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                            <Building2 className="w-4 h-4 text-indigo-600" />
                            <span>Desglose de existencias por inmueble con almacén</span>
                          </h4>
                          <p className="text-xs text-slate-500 mt-1">
                            Detalle del inventario almacenado de forma independiente en cada una de tus naves industriales y almacenes con control de ocupación volumétrica y paletización.
                          </p>
                        </div>

                        {warehouseProperties.length > 1 && (
                          <button
                            onClick={() => handleOpenTransferModal(undefined, "nave")}
                            className="inline-flex items-center gap-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold px-3.5 py-2 rounded-xl transition-all self-start sm:self-auto cursor-pointer"
                          >
                            <Truck className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Trasladar entre almacenes</span>
                          </button>
                        )}
                      </div>

                      {/* Standards & Palletization Ratio Banner */}
                      <div className="p-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-2xl border border-indigo-800/60 shadow-sm space-y-3">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-indigo-500/20 text-indigo-300 flex items-center justify-center font-bold">
                              <Layers className="w-4 h-4 text-indigo-400" />
                            </div>
                            <span className="text-xs font-bold uppercase tracking-wider text-indigo-200">
                              Estándares de Almacenamiento, Paletización y Capacidad
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-indigo-300 bg-indigo-900/60 px-2.5 py-0.5 rounded-full border border-indigo-700/50">
                            Regla: 25 Palets / 30 m²
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                          <div className="bg-slate-800/80 p-2.5 rounded-xl border border-slate-700/80">
                            <span className="text-[10px] text-slate-400 block font-bold uppercase">📐 Capacidad por Superficie</span>
                            <span className="font-bold text-emerald-400 text-[13px]">25 palets / 30 m²</span>
                            <span className="text-[10px] text-slate-300 block mt-0.5">0,833 palets por cada m² de zona de almacén.</span>
                          </div>
                          <div className="bg-slate-800/80 p-2.5 rounded-xl border border-slate-700/80">
                            <span className="text-[10px] text-slate-400 block font-bold uppercase">⚖️ Fragmentos de hierro</span>
                            <span className="font-bold text-amber-400 text-[13px]">1.000 kg / palet</span>
                            <span className="text-[10px] text-slate-300 block mt-0.5">1 palet europeo de fragmentos = 1.000 kg.</span>
                          </div>
                          <div className="bg-slate-800/80 p-2.5 rounded-xl border border-slate-700/80">
                            <span className="text-[10px] text-slate-400 block font-bold uppercase">📦 Pellets de plástico</span>
                            <span className="font-bold text-blue-400 text-[13px]">1.000 kg / palet</span>
                            <span className="text-[10px] text-slate-300 block mt-0.5">40 sacos de 25 kg = 1.000 kg por palet.</span>
                          </div>
                          <div className="bg-slate-800/80 p-2.5 rounded-xl border border-slate-700/80">
                            <span className="text-[10px] text-slate-400 block font-bold uppercase">🔩 Destornilladores / Varillas</span>
                            <span className="font-bold text-indigo-400 text-[13px]">10.000 u. / palet</span>
                            <span className="text-[10px] text-slate-300 block mt-0.5">Capacidad de 10.000 unidades por palet.</span>
                          </div>
                        </div>
                      </div>

                      {warehouseProperties.length === 0 ? (
                        /* No user warehouse property registered yet - Show default warehouse card */
                        (() => {
                          const defaultInv = inventoryData?.inventory?.naveInventories?.['default_nave'] || inventoryData?.inventory;
                          const dIron = defaultInv?.ironKg || 0;
                          const dPlastic = defaultInv?.plasticKg || 0;
                          const dEpoxi = defaultInv?.epoxiKg || 0;
                          const dStarRods = defaultInv?.producedStarRodsUnits ?? defaultInv?.producedIronRodsUnits ?? 0;
                          const dFlatRods = defaultInv?.producedFlatRodsUnits ?? defaultInv?.producedMetalRodsUnits ?? 0;
                          const dStarScrewdrivers = defaultInv?.starScrewdriversUnits ?? defaultInv?.ironScrewdriversUnits ?? 0;
                          const dFlatScrewdrivers = defaultInv?.flatScrewdriversUnits ?? defaultInv?.metalScrewdriversUnits ?? 0;

                          const dTotalWeight = dIron + dPlastic + dEpoxi;
                          const dTotalUnits = (isLevel1 ? dStarRods + dFlatRods : 0) + dStarScrewdrivers + dFlatScrewdrivers;

                          const storageM2 = 65;
                          const maxPallets = Math.max(1, Math.floor((storageM2 / 30) * 25));

                          const ironPallets = dIron / 1000;
                          const plasticPallets = dPlastic / 1000;
                          const epoxiPallets = dEpoxi / 1000;
                          const rawMaterialsPallets = ironPallets + plasticPallets + epoxiPallets;

                          const rodsPallets = (isLevel1 ? dStarRods + dFlatRods : 0) / 10000;
                          const screwdriversPallets = (dStarScrewdrivers + dFlatScrewdrivers) / 10000;
                          const finishedGoodsPallets = rodsPallets + screwdriversPallets;

                          const totalOccupiedPallets = rawMaterialsPallets + finishedGoodsPallets;
                          const occupiedPercentage = maxPallets > 0 ? (totalOccupiedPallets / maxPallets) * 100 : 0;
                          const clampedOccupiedPercentage = Math.min(100, Math.max(0, occupiedPercentage));
                          const freePercentage = Math.max(0, 100 - occupiedPercentage);
                          const freePallets = Math.max(0, maxPallets - totalOccupiedPallets);
                          const clampedFreePercentage = Math.max(0, 100 - clampedOccupiedPercentage);

                          return (
                            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-4">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/80 pb-3">
                                <div className="flex items-center gap-2.5">
                                  <div className="w-9 h-9 rounded-xl bg-slate-200 text-slate-700 flex items-center justify-center font-bold shrink-0">
                                    <Boxes className="w-5 h-5 text-slate-600" />
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <h5 className="font-bold text-slate-900 text-sm">
                                        Almacén Principal por Defecto
                                      </h5>
                                      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 uppercase">
                                        Asignación Central
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-slate-500">
                                      Ubicación central asignada para el estocaje de la empresa.
                                    </p>
                                  </div>
                                </div>
                              </div>

                              {/* Capacity and Occupancy Bar */}
                              <div className="bg-white border border-slate-200/90 rounded-xl p-4 space-y-3 shadow-xs">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <span className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                                        <Layers className="w-3.5 h-3.5 text-indigo-600" />
                                        <span>Capacidad y ocupación del almacén</span>
                                      </span>
                                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold border border-slate-200">
                                        Superficie: {storageM2} m²
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-slate-500 mt-0.5">
                                      Proporción: <strong>25 palets / 30 m²</strong> ({maxPallets} palets máx. en {storageM2} m²).
                                    </p>
                                  </div>

                                  <div className="flex items-center gap-2 flex-wrap">
                                    <div className={`px-2.5 py-1 rounded-lg border text-xs font-bold font-mono flex items-center gap-1.5 ${
                                      occupiedPercentage > 100
                                        ? "bg-rose-50 border-rose-200 text-rose-700"
                                        : occupiedPercentage > 85
                                        ? "bg-amber-50 border-amber-200 text-amber-700"
                                        : "bg-indigo-50 border-indigo-200 text-indigo-700"
                                    }`}>
                                      <span className={`w-2 h-2 rounded-full ${
                                        occupiedPercentage > 100
                                          ? "bg-rose-500 animate-pulse"
                                          : occupiedPercentage > 85
                                          ? "bg-amber-500"
                                          : "bg-indigo-500"
                                      }`} />
                                      <span>Ocupado: {occupiedPercentage.toFixed(1)}%</span>
                                      <span className="text-[10px] text-slate-500 font-normal">({totalOccupiedPallets.toFixed(2)} pal.)</span>
                                    </div>

                                    <div className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-bold font-mono flex items-center gap-1.5">
                                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                                      <span>Libre: {freePercentage.toFixed(1)}%</span>
                                      <span className="text-[10px] text-emerald-600 font-normal">({freePallets.toFixed(2)} pal.)</span>
                                    </div>
                                  </div>
                                </div>

                                {/* Progress Bar */}
                                <div className="space-y-1.5">
                                  <div className="h-4 w-full bg-slate-100 rounded-full overflow-hidden flex border border-slate-200 shadow-inner">
                                    <div
                                      style={{ width: `${clampedOccupiedPercentage}%` }}
                                      className={`h-full transition-all duration-500 flex items-center justify-center text-[10px] font-bold text-white ${
                                        occupiedPercentage > 100
                                          ? "bg-gradient-to-r from-rose-500 to-rose-600"
                                          : occupiedPercentage > 85
                                          ? "bg-gradient-to-r from-amber-500 to-amber-600"
                                          : "bg-gradient-to-r from-indigo-500 to-indigo-600"
                                      }`}
                                      title={`Ocupado: ${occupiedPercentage.toFixed(1)}% (${totalOccupiedPallets.toFixed(2)} palets)`}
                                    >
                                      {clampedOccupiedPercentage >= 15 && (
                                        <span className="px-1 truncate">{occupiedPercentage.toFixed(1)}% Ocupado</span>
                                      )}
                                    </div>

                                    <div
                                      style={{ width: `${clampedFreePercentage}%` }}
                                      className="h-full bg-emerald-500/80 transition-all duration-500 flex items-center justify-center text-[10px] font-bold text-white"
                                      title={`Libre: ${freePercentage.toFixed(1)}% (${freePallets.toFixed(2)} palets)`}
                                    >
                                      {clampedFreePercentage >= 15 && (
                                        <span className="px-1 truncate">{freePercentage.toFixed(1)}% Libre</span>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                                    <span>0 palets (0%)</span>
                                    <span className="font-bold text-slate-700">
                                      Total ocupado: {totalOccupiedPallets.toFixed(2)} / {maxPallets} palets
                                    </span>
                                    <span>Capacidad máx: {maxPallets} palets (100%)</span>
                                  </div>
                                </div>

                                {occupiedPercentage > 100 && (
                                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-medium flex items-center gap-1.5">
                                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                                    <span>
                                      ⚠️ <strong>Exceso de Capacidad:</strong> Superas la capacidad máxima por +{(totalOccupiedPallets - maxPallets).toFixed(2)} palets (+{((occupiedPercentage - 100)).toFixed(1)}%).
                                    </span>
                                  </div>
                                )}

                                {/* Pallet Conversion Breakdown */}
                                <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
                                  <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/70">
                                    <span className="text-slate-500 block text-[10px]">⚖️ Fragmentos hierro (1.000 kg/palet)</span>
                                    <span className="font-bold font-mono text-slate-800">
                                      {formatNumber(dIron, 1)} kg → {ironPallets.toFixed(2)} palets
                                    </span>
                                  </div>
                                  <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/70">
                                    <span className="text-slate-500 block text-[10px]">📦 Pellets plástico (1.000 kg / 40 sacos)</span>
                                    <span className="font-bold font-mono text-slate-800">
                                      {formatNumber(dPlastic, 1)} kg → {plasticPallets.toFixed(2)} palets
                                    </span>
                                  </div>
                                  <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/70">
                                    <span className="text-slate-500 block text-[10px]">🧪 Pegamento epoxi (1.000 kg/palet)</span>
                                    <span className="font-bold font-mono text-slate-800">
                                      {formatNumber(dEpoxi, 1)} kg → {epoxiPallets.toFixed(2)} palets
                                    </span>
                                  </div>
                                  <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/70">
                                    <span className="text-slate-500 block text-[10px]">🔩 Destornilladores y varillas (10.000 u./palet)</span>
                                    <span className="font-bold font-mono text-slate-800">
                                      {formatNumber(dTotalUnits, 0)} u. → {finishedGoodsPallets.toFixed(2)} palets
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                                {/* Inputs / Raw Materials */}
                                {isLevel1 && (
                                  <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 space-y-2">
                                    <p className="font-bold text-slate-700 uppercase tracking-wide text-[10px] flex items-center gap-1">
                                      <Package className="w-3.5 h-3.5 text-amber-600" />
                                      <span>Materias primas almacenadas</span>
                                    </p>
                                    <div className="grid grid-cols-3 gap-2 pt-1 text-slate-800 font-mono text-xs">
                                      <div>
                                        <span className="text-[10px] font-sans text-slate-400 block">Hierro</span>
                                        <span className="font-bold">{formatNumber(dIron, 1)} kg</span>
                                      </div>
                                      <div>
                                        <span className="text-[10px] font-sans text-slate-400 block">Plástico</span>
                                        <span className="font-bold">{formatNumber(dPlastic, 1)} kg</span>
                                      </div>
                                      <div>
                                        <span className="text-[10px] font-sans text-slate-400 block">Epoxi</span>
                                        <span className="font-bold">{formatNumber(dEpoxi, 1)} kg</span>
                                      </div>
                                    </div>
                                  </div>
                                )}

                                {/* Finished Goods */}
                                <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 space-y-2">
                                  <p className="font-bold text-slate-700 uppercase tracking-wide text-[10px] flex items-center gap-1">
                                    <Factory className="w-3.5 h-3.5 text-emerald-600" />
                                    <span>{isLevel1 ? "Productos fabricados" : "Mercaderías"}</span>
                                  </p>
                                  <div className="grid grid-cols-2 gap-2 pt-1 text-slate-800 font-mono text-xs">
                                    {isLevel1 && (
                                      <>
                                        <div>
                                          <span className="text-[10px] font-sans text-slate-400 block">Varillas estrella</span>
                                          <span className="font-bold text-amber-700">{formatNumber(dStarRods, 0)} u.</span>
                                        </div>
                                        <div>
                                          <span className="text-[10px] font-sans text-slate-400 block">Varillas plana</span>
                                          <span className="font-bold text-emerald-700">{formatNumber(dFlatRods, 0)} u.</span>
                                        </div>
                                      </>
                                    )}
                                    <div>
                                      <span className="text-[10px] font-sans text-slate-400 block">Destornilladores estrella</span>
                                      <span className="font-bold text-indigo-700">{formatNumber(dStarScrewdrivers, 0)} u.</span>
                                    </div>
                                    <div>
                                      <span className="text-[10px] font-sans text-slate-400 block">Destornilladores plana</span>
                                      <span className="font-bold text-blue-700">{formatNumber(dFlatScrewdrivers, 0)} u.</span>
                                    </div>
                                  </div>
                                </div>
                              </div>

                              <div className="p-3 bg-amber-50/80 border border-amber-200/70 rounded-xl text-[11px] text-amber-800 flex items-start gap-2">
                                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                <span>
                                  <strong>Aviso inmobiliario:</strong> Para disponer de existencias separadas e independientes por edificio, adquiere o alquila naves industriales o almacenes logísticos desde el portal inmobiliario.
                                </span>
                              </div>
                            </div>
                          );
                        })()
                      ) : (
                        /* User has 1 or more registered warehouse properties */
                        <div className="space-y-4">
                          {warehouseProperties.map((acq) => {
                            const naveInv = inventoryData?.inventory?.naveInventories?.[acq.id] || null;
                            const iron = naveInv?.ironKg || 0;
                            const plastic = naveInv?.plasticKg || 0;
                            const epoxi = naveInv?.epoxiKg || 0;
                            const starRods = naveInv?.producedStarRodsUnits ?? naveInv?.producedIronRodsUnits ?? 0;
                            const flatRods = naveInv?.producedFlatRodsUnits ?? naveInv?.producedMetalRodsUnits ?? 0;
                            const starScrewdrivers = naveInv?.starScrewdriversUnits ?? naveInv?.ironScrewdriversUnits ?? 0;
                            const flatScrewdrivers = naveInv?.flatScrewdriversUnits ?? naveInv?.metalScrewdriversUnits ?? 0;

                            const totalWeight = iron + plastic + epoxi;
                            const totalUnits = (isLevel1 ? starRods + flatRods : 0) + starScrewdrivers + flatScrewdrivers;

                            const propTitle = acq.propertyTitle || acq.title || "Inmueble Almacén";
                            const isOwned = acq.operation === "compra";
                            const pType = (acq.propertyType || acq.type || "").toLowerCase();
                            const isLogisticsWarehouse = pType.includes("almacen") || pType.includes("almacén");
                            const typeLabel = isLogisticsWarehouse ? "Almacén logístico" : "Nave industrial";
                            const locationStr = acq.location || acq.municipality || "Polígono Industrial";

                            // Determine storage surface M2
                            let storageM2 = 0;
                            if (isLogisticsWarehouse) {
                              storageM2 = Number(acq.surfaceM2 || acq.m2 || 300);
                            } else {
                              const matchedPlan = (naveFloorPlans || []).find(
                                (p) =>
                                  String(p.acquisitionId) === String(acq.id) ||
                                  String(p.propertyId) === String(acq.id) ||
                                  String(p.propertyId) === String(acq.propertyId) ||
                                  (p.propertyTitle && acq.propertyTitle && p.propertyTitle.trim().toLowerCase() === acq.propertyTitle.trim().toLowerCase())
                              );
                              if (matchedPlan) {
                                const raw = Number(matchedPlan.rawMaterialsStorageM2);
                                const fin = Number(matchedPlan.finishedGoodsStorageM2);
                                const semi = Number(matchedPlan.semiFinishedStorageM2);
                                const totalPlanStorage = (isNaN(raw) ? 0 : raw) + (isNaN(fin) ? 0 : fin) + (isNaN(semi) ? 0 : semi);
                                storageM2 = totalPlanStorage > 0 ? totalPlanStorage : (Number(matchedPlan.storageZoneM2) || 65);
                              } else {
                                storageM2 = 65;
                              }
                            }
                            if (!storageM2 || storageM2 <= 0) {
                              storageM2 = 65;
                            }

                            // Pallet capacities & conversions: 25 pallets per 30 m2 of warehouse
                            const maxPallets = Math.max(1, Math.floor((storageM2 / 30) * 25));

                            const ironPallets = iron / 1000;
                            const plasticPallets = plastic / 1000;
                            const epoxiPallets = epoxi / 1000;
                            const rawMaterialsPallets = ironPallets + plasticPallets + epoxiPallets;

                            const rodsPallets = (isLevel1 ? starRods + flatRods : 0) / 10000;
                            const screwdriversPallets = (starScrewdrivers + flatScrewdrivers) / 10000;
                            const finishedGoodsPallets = rodsPallets + screwdriversPallets;

                            const totalOccupiedPallets = rawMaterialsPallets + finishedGoodsPallets;
                            const occupiedPercentage = maxPallets > 0 ? (totalOccupiedPallets / maxPallets) * 100 : 0;
                            const clampedOccupiedPercentage = Math.min(100, Math.max(0, occupiedPercentage));
                            const freePercentage = Math.max(0, 100 - occupiedPercentage);
                            const freePallets = Math.max(0, maxPallets - totalOccupiedPallets);
                            const clampedFreePercentage = Math.max(0, 100 - clampedOccupiedPercentage);

                            return (
                              <div
                                key={acq.id}
                                className="bg-slate-50 hover:bg-slate-100/70 transition-all border border-slate-200 rounded-2xl p-5 space-y-4 shadow-xs"
                              >
                                {/* Header of Property Card */}
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
                                  <div className="flex items-start gap-3">
                                    <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold shrink-0 mt-0.5">
                                      <Building2 className="w-5 h-5 text-indigo-600" />
                                    </div>
                                    <div>
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <h5 className="font-bold text-slate-900 text-sm">
                                          {propTitle}
                                        </h5>
                                        <span
                                          className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full uppercase border ${
                                            isOwned
                                              ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                                              : "bg-blue-100 text-blue-800 border-blue-300"
                                          }`}
                                        >
                                          {isOwned ? "En Propiedad" : "Alquiler"}
                                        </span>
                                        <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700 border border-slate-300 uppercase">
                                          {typeLabel}
                                        </span>
                                        {(acq.surfaceM2 || acq.m2) && (
                                          <span className="text-[10px] font-mono font-semibold text-slate-500">
                                            {acq.surfaceM2 || acq.m2} m² totales
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                                        <span>📍 {locationStr}</span>
                                      </p>
                                    </div>
                                  </div>

                                  {warehouseProperties.length > 1 && (
                                    <button
                                      onClick={() => handleOpenTransferModal(acq.id, "nave")}
                                      className="px-3 py-1.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-slate-200 hover:border-indigo-300 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs self-start sm:self-auto"
                                    >
                                      <Truck className="w-3.5 h-3.5 text-indigo-600" />
                                      <span>Trasladar desde aquí</span>
                                    </button>
                                  )}
                                </div>

                                {/* Capacity & Occupancy Visual Progress Bar */}
                                <div className="bg-white border border-slate-200/90 rounded-xl p-4 space-y-3 shadow-xs">
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                    <div>
                                      <div className="flex items-center gap-2">
                                        <span className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                                          <Layers className="w-3.5 h-3.5 text-indigo-600" />
                                          <span>Capacidad y ocupación del almacén</span>
                                        </span>
                                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-bold border border-indigo-200">
                                          Zona Almacén: {storageM2} m²
                                        </span>
                                      </div>
                                      <p className="text-[11px] text-slate-500 mt-0.5">
                                        Proporción estándar: <strong>25 palets por cada 30 m²</strong> de almacén ({maxPallets} palets máx. en {storageM2} m²).
                                      </p>
                                    </div>

                                    <div className="flex items-center gap-2 flex-wrap">
                                      <div className={`px-2.5 py-1 rounded-lg border text-xs font-bold font-mono flex items-center gap-1.5 ${
                                        occupiedPercentage > 100
                                          ? "bg-rose-50 border-rose-200 text-rose-700"
                                          : occupiedPercentage > 85
                                          ? "bg-amber-50 border-amber-200 text-amber-700"
                                          : "bg-indigo-50 border-indigo-200 text-indigo-700"
                                      }`}>
                                        <span className={`w-2 h-2 rounded-full ${
                                          occupiedPercentage > 100
                                            ? "bg-rose-500 animate-pulse"
                                            : occupiedPercentage > 85
                                            ? "bg-amber-500"
                                            : "bg-indigo-500"
                                        }`} />
                                        <span>Ocupado: {occupiedPercentage.toFixed(1)}%</span>
                                        <span className="text-[10px] text-slate-500 font-normal">({totalOccupiedPallets.toFixed(2)} pal.)</span>
                                      </div>

                                      <div className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-bold font-mono flex items-center gap-1.5">
                                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                                        <span>Libre: {freePercentage.toFixed(1)}%</span>
                                        <span className="text-[10px] text-emerald-600 font-normal">({freePallets.toFixed(2)} pal.)</span>
                                      </div>
                                    </div>
                                  </div>

                                  {/* Progress Bar */}
                                  <div className="space-y-1.5">
                                    <div className="h-4 w-full bg-slate-100 rounded-full overflow-hidden flex border border-slate-200 shadow-inner">
                                      {/* Occupied Segment */}
                                      <div
                                        style={{ width: `${clampedOccupiedPercentage}%` }}
                                        className={`h-full transition-all duration-500 flex items-center justify-center text-[10px] font-bold text-white ${
                                          occupiedPercentage > 100
                                            ? "bg-gradient-to-r from-rose-500 to-rose-600"
                                            : occupiedPercentage > 85
                                            ? "bg-gradient-to-r from-amber-500 to-amber-600"
                                            : "bg-gradient-to-r from-indigo-500 to-indigo-600"
                                        }`}
                                        title={`Ocupado: ${occupiedPercentage.toFixed(1)}% (${totalOccupiedPallets.toFixed(2)} palets)`}
                                      >
                                        {clampedOccupiedPercentage >= 15 && (
                                          <span className="px-1 truncate">{occupiedPercentage.toFixed(1)}% ocupado</span>
                                        )}
                                      </div>

                                      {/* Free Segment */}
                                      <div
                                        style={{ width: `${clampedFreePercentage}%` }}
                                        className="h-full bg-emerald-500/80 transition-all duration-500 flex items-center justify-center text-[10px] font-bold text-white"
                                        title={`Libre: ${freePercentage.toFixed(1)}% (${freePallets.toFixed(2)} palets)`}
                                      >
                                        {clampedFreePercentage >= 15 && (
                                          <span className="px-1 truncate">{freePercentage.toFixed(1)}% libre</span>
                                        )}
                                      </div>
                                    </div>

                                    {/* Sub-bar Pallet Counts */}
                                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                                      <span>0 palets (0%)</span>
                                      <span className="font-bold text-slate-700">
                                        Total ocupado: {totalOccupiedPallets.toFixed(2)} / {maxPallets} palets
                                      </span>
                                      <span>Capacidad máx: {maxPallets} palets (100%)</span>
                                    </div>
                                  </div>

                                  {/* Overcapacity Warning if applicable */}
                                  {occupiedPercentage > 100 && (
                                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-medium flex items-center gap-1.5">
                                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                                      <span>
                                        ⚠️ <strong>Exceso de capacidad:</strong> Superas la capacidad máxima de este almacén por +{(totalOccupiedPallets - maxPallets).toFixed(2)} palets (+{((occupiedPercentage - 100)).toFixed(1)}%).
                                      </span>
                                    </div>
                                  )}

                                  {/* Detailed Pallet Breakdown & Rules Reminder */}
                                  <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
                                    <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/70">
                                      <span className="text-slate-500 block text-[10px]">⚖️ Fragmentos hierro (1.000 kg/palet)</span>
                                      <span className="font-bold font-mono text-slate-800">
                                        {formatNumber(iron, 1)} kg → {ironPallets.toFixed(2)} palets
                                      </span>
                                    </div>
                                    <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/70">
                                      <span className="text-slate-500 block text-[10px]">📦 Pellets plástico (1.000 kg / 40 sacos)</span>
                                      <span className="font-bold font-mono text-slate-800">
                                        {formatNumber(plastic, 1)} kg → {plasticPallets.toFixed(2)} palets
                                      </span>
                                    </div>
                                    <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/70">
                                      <span className="text-slate-500 block text-[10px]">🧪 Pegamento epoxi (1.000 kg/palet)</span>
                                      <span className="font-bold font-mono text-slate-800">
                                        {formatNumber(epoxi, 1)} kg → {epoxiPallets.toFixed(2)} palets
                                      </span>
                                    </div>
                                    <div className="bg-slate-50 p-2 rounded-lg border border-slate-200/70">
                                      <span className="text-slate-500 block text-[10px]">🔩 Destornilladores y varillas (10.000 u./palet)</span>
                                      <span className="font-bold font-mono text-slate-800">
                                        {formatNumber(totalUnits, 0)} u. → {finishedGoodsPallets.toFixed(2)} palets
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                {/* Inventory Items in this Property */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                                  {/* Raw Materials / Inputs */}
                                  {isLevel1 && (
                                    <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 space-y-2">
                                      <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                                        <p className="font-bold text-amber-900 uppercase tracking-wide text-[10px] flex items-center gap-1">
                                          <Package className="w-3.5 h-3.5 text-amber-600" />
                                          <span>Materias primas (inputs)</span>
                                        </p>
                                        <span className="text-[10px] font-mono text-slate-400">
                                          Total: {formatNumber(totalWeight, 1)} kg
                                        </span>
                                      </div>

                                      <div className="grid grid-cols-3 gap-2 pt-1 text-slate-800 font-mono text-xs">
                                        <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                                          <span className="text-[10px] font-sans text-slate-500 block">Hierro</span>
                                          <span className="font-bold text-slate-900">{formatNumber(iron, 1)} kg</span>
                                        </div>
                                        <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                                          <span className="text-[10px] font-sans text-slate-500 block">Plástico</span>
                                          <span className="font-bold text-slate-900">{formatNumber(plastic, 1)} kg</span>
                                        </div>
                                        <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                                          <span className="text-[10px] font-sans text-slate-500 block">Epoxi</span>
                                          <span className="font-bold text-slate-900">{formatNumber(epoxi, 1)} kg</span>
                                        </div>
                                      </div>
                                    </div>
                                  )}

                                  {/* Finished Goods / Mercaderías */}
                                  <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 space-y-2">
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                                      <p className="font-bold text-emerald-900 uppercase tracking-wide text-[10px] flex items-center gap-1">
                                        <Factory className="w-3.5 h-3.5 text-emerald-600" />
                                        <span>{isLevel1 ? "Productos fabricados" : "Mercaderías"}</span>
                                      </p>
                                      <span className="text-[10px] font-mono text-slate-400">
                                        Total: {formatNumber(totalUnits, 0)} u.
                                      </span>
                                    </div>

                                    <div className={`grid ${isLevel1 ? "grid-cols-2" : "grid-cols-2"} gap-2 pt-1 text-slate-800 font-mono text-xs`}>
                                      {isLevel1 && (
                                        <>
                                          <div className="bg-amber-50/60 p-2 rounded-lg border border-amber-100">
                                            <span className="text-[10px] font-sans text-amber-900 block truncate">Varillas estrella</span>
                                            <span className="font-bold text-amber-700">{formatNumber(starRods, 0)} u.</span>
                                          </div>
                                          <div className="bg-emerald-50/60 p-2 rounded-lg border border-emerald-100">
                                            <span className="text-[10px] font-sans text-emerald-900 block truncate">Varillas plana</span>
                                            <span className="font-bold text-emerald-700">{formatNumber(flatRods, 0)} u.</span>
                                          </div>
                                        </>
                                      )}
                                      <div className="bg-indigo-50/60 p-2 rounded-lg border border-indigo-100">
                                        <span className="text-[10px] font-sans text-indigo-900 block truncate">Dest. estrella</span>
                                        <span className="font-bold text-indigo-700">{formatNumber(starScrewdrivers, 0)} u.</span>
                                      </div>
                                      <div className="bg-blue-50/60 p-2 rounded-lg border border-blue-100">
                                        <span className="text-[10px] font-sans text-blue-900 block truncate">Dest. plana</span>
                                        <span className="font-bold text-blue-700">{formatNumber(flatScrewdrivers, 0)} u.</span>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    {isLevel1 && (
                      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                        <h4 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-4 flex items-center gap-2">
                          <Wrench className="w-4 h-4 text-amber-600" />
                          <span>
                            Rendimiento y Producción Estimada por Turno
                          </span>
                        </h4>

                        {data?.machineryAcquisitions &&
                        data.machineryAcquisitions.length > 0 ? (
                          <div className="space-y-4">
                            {data.machineryAcquisitions.map((mac) => {
                              const locationTitle =
                                mac.installationNaveTitle ||
                                mac.installedAtNaveTitle ||
                                mac.installedNaveTitle ||
                                "Nave industrial";
                              const isRelocating =
                                mac.relocationStatus &&
                                mac.relocationStatus !== "completed";

                              return (
                                <div
                                  key={mac.id}
                                  className="p-5 rounded-2xl border border-slate-200 bg-slate-50 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs"
                                >
                                  <div className="space-y-1.5">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <p className="font-bold text-slate-900 text-sm">
                                        {mac.lineTitle ||
                                          mac.title ||
                                          mac.machineryTitle}
                                      </p>
                                      {mac.status === "operativa" &&
                                        !isRelocating &&
                                        (() => {
                                          const assignedOperators = (
                                            data.hiredEmployees || []
                                          ).filter(
                                            (e) => e.assignedMachineryId
                                              ? (String(e.assignedMachineryId) === String(mac.id) || String(e.assignedMachineryId) === String(mac.machineryId))
                                              : Boolean(e.assignedMachineryTitle && (e.assignedMachineryTitle === mac.title || e.assignedMachineryTitle === mac.lineTitle))
                                          );
                                          const mOp = assignedOperators.filter(
                                            (e) => (Number(e.shift) || 1) === 1,
                                          ).length;
                                          const aOp = assignedOperators.filter(
                                            (e) => Number(e.shift) === 2,
                                          ).length;
                                          const nOp = assignedOperators.filter(
                                            (e) => Number(e.shift) === 3,
                                          ).length;

                                          const totalRawKg =
                                            (inventoryData?.rawMaterials
                                              ?.fragmentos_hierro_kg || 0) +
                                            (inventoryData?.rawMaterials
                                              ?.fragmentos_metal_kg || 0) +
                                            (inventoryData?.rawMaterials
                                              ?.pellets_plastico_kg || 0) +
                                            (inventoryData?.rawMaterials
                                              ?.pegamento_epoxi_kg || 0);
                                          const hasRawMaterials = totalRawKg > 0;

                                          if (!vehiclesLoaded) {
                                            return vehiclesError ? (
                                              <button
                                                type="button"
                                                onClick={handleRetryVehicles}
                                                className="text-[10px] font-bold text-rose-800 bg-rose-100 border border-rose-300 px-2.5 py-0.5 rounded-full flex items-center gap-1 cursor-pointer hover:bg-rose-200"
                                              >
                                                Flota no verificada · Reintentar
                                              </button>
                                            ) : (
                                              <span className="text-[10px] font-bold text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                                                Comprobando flota...
                                              </span>
                                            );
                                          }

                                          const ownedForklifts = modularVehicles.filter(
                                            (v) =>
                                              v.vehicleType ===
                                              "carretilla_elevadora",
                                          ).length;
                                          const hasForklifts = ownedForklifts >= 1;

                                          const hasElectricity =
                                            (electricityContracts &&
                                              electricityContracts.some(
                                                (e) => e.status === "active",
                                              )) ||
                                            Boolean(electricityContract);

                                          const shift1Producing =
                                            mOp >= 2 &&
                                            hasForklifts &&
                                            hasRawMaterials &&
                                            hasElectricity;
                                          const shift2Producing =
                                            aOp >= 2 &&
                                            hasForklifts &&
                                            hasRawMaterials &&
                                            hasElectricity;
                                          const shift3Producing =
                                            nOp >= 2 &&
                                            hasForklifts &&
                                            hasRawMaterials &&
                                            hasElectricity;

                                          const isProducing =
                                            shift1Producing ||
                                            shift2Producing ||
                                            shift3Producing;

                                          if (isProducing) {
                                            return (
                                              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />{" "}
                                                Operativa - Encendida
                                              </span>
                                            );
                                          }

                                          return (
                                            <span className="text-[10px] font-bold text-slate-800 bg-slate-200 border border-slate-300 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                                              Operativa - Apagada
                                            </span>
                                          );
                                        })()}
                                      {(mac.status === "montaje" ||
                                        mac.status === "en_montaje") &&
                                        !isRelocating && (
                                          <span className="text-[10px] font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                                            <Wrench className="w-3 h-3 text-amber-600 animate-spin" />{" "}
                                            En Montaje Inicial
                                          </span>
                                        )}
                                      {mac.relocationStatus ===
                                        "desmontaje" && (
                                        <span className="text-[10px] font-bold text-indigo-800 bg-indigo-100 border border-indigo-300 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                                          <Clock className="w-3 h-3 text-indigo-600" />{" "}
                                          Desmontaje en curso (4 horas)
                                        </span>
                                      )}
                                      {mac.relocationStatus === "remontaje" && (
                                        <span className="text-[10px] font-bold text-violet-800 bg-violet-100 border border-violet-300 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                                          <Wrench className="w-3 h-3 text-violet-600" />{" "}
                                          Remontaje en destino (4 horas)
                                        </span>
                                      )}
                                    </div>

                                    <p className="text-xs text-slate-600 flex items-center gap-1">
                                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                                      <span>
                                        Ubicación actual:{" "}
                                        <strong>{locationTitle}</strong>
                                      </span>
                                    </p>

                                    {isRelocating && (
                                      <p className="text-[11px] text-indigo-700 bg-indigo-50 border border-indigo-200 px-3 py-1 rounded-xl flex items-center gap-1.5 font-medium">
                                        <Truck className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                                        <span>
                                          Traslado programado a:{" "}
                                          <strong>
                                            {mac.relocationTargetNaveTitle}
                                          </strong>
                                        </span>
                                      </p>
                                    )}
                                  </div>

                                  <div className="flex flex-col md:items-end gap-2.5 shrink-0">
                                    <div className="text-left md:text-right">
                                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">
                                        Capacidad nominal
                                      </span>
                                      <span className="text-sm font-mono font-extrabold text-slate-900">
                                        {mac.productionCapacityUnitsPerHour ||
                                          360}{" "}
                                        unid / hora
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500">
                            No tienes ninguna línea de maquinaria adquirida
                            actualmente.
                          </p>
                        )}
                      </div>
                    )}


                  </div>
                );
              })()}

            {/* TAB 4: HIRED EMPLOYEES & PAYROLL BREAKDOWN */}
            {activeTab === "employees" && (
              <div className="space-y-6">
                {(() => {
                  const hiredList = data.hiredEmployees || [];
                  const activeHiredList = hiredList.filter(e => e.status !== 'despedido');
                  const dismissedHiredList = hiredList.filter(e => e.status === 'despedido');
                  const curNow = new Date();
                  const curYear = curNow.getFullYear();
                  const curMonth = curNow.getMonth() + 1;

                  const totalGrossMonthly = activeHiredList.reduce((sum, e) => {
                    if (!e.hireDate) return sum + e.grossSalaryMonthly;
                    const parts = e.hireDate.split("T")[0].split("-");
                    const hireYear = parseInt(parts[0], 10);
                    const hireMonth = parseInt(parts[1], 10);
                    const hireDay = parseInt(parts[2], 10);

                    if (
                      curYear < hireYear ||
                      (curYear === hireYear && curMonth < hireMonth)
                    ) {
                      return sum; // Future hire -> not active in current month
                    }
                    if (hireYear === curYear && hireMonth === curMonth) {
                      const daysInMonth = new Date(
                        curYear,
                        curMonth,
                        0,
                      ).getDate();
                      const daysWorked = Math.max(1, daysInMonth - hireDay + 1);
                      return (
                        sum +
                        Math.round(
                          (e.grossSalaryMonthly / daysInMonth) *
                            daysWorked *
                            100,
                        ) /
                          100
                      );
                    }
                    return sum + e.grossSalaryMonthly;
                  }, 0);

                  const totalIRPFWithholding =
                    Math.round(totalGrossMonthly * 0.17 * 100) / 100;
                  const totalEmployeeSS =
                    Math.round(totalGrossMonthly * 0.0648 * 100) / 100;
                  const totalNetSalaries =
                    Math.round(
                      (totalGrossMonthly -
                        totalIRPFWithholding -
                        totalEmployeeSS) *
                        100,
                    ) / 100;
                  const totalCompanySS =
                    Math.round(totalGrossMonthly * 0.75 * 100) / 100;
                  const totalCompanyStaffExpense =
                    Math.round((totalGrossMonthly + totalCompanySS) * 100) /
                    100;

                  return (
                    <div className="space-y-6">
                      {/* SUBSELECTOR: PLANTILLA ACTUAL VS HISTÓRICO DE NÓMINAS */}
                      <div className="bg-white rounded-2xl p-2 border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                          <button
                            type="button"
                            onClick={() => setEmployeesSubTab("current")}
                            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                              employeesSubTab === "current"
                                ? "bg-white text-slate-900 shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            <Users className="w-3.5 h-3.5 text-blue-600" />
                            <span>Plantilla actual ({activeHiredList.length})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEmployeesSubTab("history")}
                            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                              employeesSubTab === "history"
                                ? "bg-white text-slate-900 shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            <Archive className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Histórico de nóminas emitidas</span>
                          </button>
                        </div>
                        <span className="text-xs text-slate-500 px-2">
                          {employeesSubTab === "current"
                            ? "Previsión estimada del mes en curso y gestión de plantilla"
                            : "Ejecuciones oficiales emitidas, descarga colectiva e individual en PDF"}
                        </span>
                      </div>

                      {employeesSubTab === "history" ? (
                        <PayrollHistorySection
                          studentId={currentUser.id}
                          companyName={
                            currentUser.name || data?.company?.name || "Empresa"
                          }
                          sessionToken={currentUser.sessionToken}
                          cacheRef={payrollHistoryCacheRef}
                          onOpenDocument={(docData) =>
                            setActiveDocumentModal(docData)
                          }
                          onUnfilteredPayrollsLoaded={
                            handleUnfilteredPayrollsLoaded
                          }
                        />
                      ) : (
                        <>
                      {/* SUCCESS DISMISSAL BANNER */}
                      {dismissSuccessMessage && (
                        <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-4 py-3 rounded-2xl text-xs font-semibold flex items-center justify-between shadow-xs">
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span>{dismissSuccessMessage}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setDismissSuccessMessage(null)}
                            className="text-emerald-700 hover:text-emerald-900 font-bold p-1 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      )}

                      {/* TOP SUMMARY CARDS FOR PAYROLL AND TAXES */}
                      <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                          <div>
                            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                              <Users className="w-5 h-5 text-blue-600" />
                              <span>
                                Resumen de masa salarial y cotizaciones sociales
                                (
                                {curNow.toLocaleDateString("es-ES", {
                                  month: "long",
                                  year: "numeric",
                                })}
                                )
                              </span>
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Plantilla activa:{" "}
                              <strong>
                                {activeHiredList.length} empleados contratados
                              </strong>{" "}
                              {dismissedHiredList.length > 0 && (
                                <span className="text-rose-600 font-semibold">
                                  • {dismissedHiredList.length} {dismissedHiredList.length === 1 ? 'baja tramitada' : 'bajas tramitadas'}
                                </span>
                              )}
                              {" "}• Pago individual de salarios el día 26 del mes correspondiente
                            </p>
                          </div>
                          <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
                            <span className="text-xs bg-blue-50 text-blue-900 px-3 py-1 rounded-full font-bold border border-blue-200">
                              Gastos Corrientes de Personal
                            </span>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                          {/* Card 1: Sueldo Bruto Total */}
                          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 block mb-1">
                              Sueldo bruto total mes
                            </span>
                            <div className="text-lg font-black text-slate-900">
                              {formatNumber(totalGrossMonthly)} €
                            </div>
                            <span className="text-[10px] text-slate-500 mt-1 block font-medium">
                              Suma devengada este mes
                            </span>
                          </div>

                          {/* Card 2: Total IRPF a Retener */}
                          <div className="bg-amber-50/80 border border-amber-200/80 rounded-2xl p-4">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800 block mb-1">
                              IRPF a retener (17%)
                            </span>
                            <div className="text-lg font-black text-amber-900">
                              {formatNumber(totalIRPFWithholding)} €
                            </div>
                            <span className="text-[10px] text-amber-800/80 mt-1 block font-medium">
                              A ingresar en Hacienda (AEAT)
                            </span>
                          </div>

                          {/* Card 3: Seguridad Social Empleado */}
                          <div className="bg-indigo-50/80 border border-indigo-200/80 rounded-2xl p-4">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-800 block mb-1">
                              SS empleado (6,48%)
                            </span>
                            <div className="text-lg font-black text-indigo-900">
                              {formatNumber(totalEmployeeSS)} €
                            </div>
                            <span className="text-[10px] text-indigo-800/80 mt-1 block font-medium">
                              A ingresar en TGSS
                            </span>
                          </div>

                          {/* Card 4: Seguridad Social Empresa */}
                          <div className="bg-violet-50/80 border border-violet-200/80 rounded-2xl p-4">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-violet-800 block mb-1">
                              SS empresa (75%)
                            </span>
                            <div className="text-lg font-black text-violet-900">
                              {formatNumber(totalCompanySS)} €
                            </div>
                            <span className="text-[10px] text-violet-800/80 mt-1 block font-medium">
                              Gasto patronal en TGSS
                            </span>
                          </div>

                          {/* Card 5: Gasto total empresa */}
                          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 block mb-1">
                              Gasto total empresa
                            </span>
                            <div className="text-lg font-black text-emerald-950">
                              {formatNumber(totalCompanyStaffExpense)} €
                            </div>
                            <span className="text-[10px] text-emerald-800/80 mt-1 block font-medium">
                              Sueldo neto: {formatNumber(totalNetSalaries)} €
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* SHIFT HOURS INFO BANNER */}
                      <div className="bg-amber-50/80 border border-amber-200/90 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
                        <div className="flex items-center gap-2.5 font-bold">
                          <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>
                            Horarios oficiales de turnos de trabajo (Lunes a Viernes, ambos inclusive):
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
                          <span className="bg-white/80 border border-amber-300 px-2.5 py-1 rounded-xl shadow-2xs">
                            ☀️ <strong>Turno mañana:</strong> 06:00 a 14:00 h
                          </span>
                          <span className="bg-white/80 border border-amber-300 px-2.5 py-1 rounded-xl shadow-2xs">
                            ⛅ <strong>Turno tarde:</strong> 14:00 a 22:00 h
                          </span>
                          <span className="bg-white/80 border border-amber-300 px-2.5 py-1 rounded-xl shadow-2xs">
                            🌙 <strong>Turno noche:</strong> 22:00 a 06:00 h
                          </span>
                          <span className="bg-amber-100 border border-amber-400/70 text-amber-900 px-2.5 py-1 rounded-xl shadow-2xs font-bold">
                            🛑 <strong>Fines de semana:</strong> Parada sin producción
                          </span>
                        </div>
                      </div>

                      {/* MACHINERY SHIFT COVERAGE SUMMARY */}
                      {data.machineryAcquisitions &&
                        data.machineryAcquisitions.length > 0 && (
                          <div className="space-y-4">
                            <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-100 pb-3 gap-3">
                                <div>
                                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                    <Wrench className="w-4 h-4 text-amber-600" />
                                    <span>
                                      Cobertura de operarios por máquina y turno
                                    </span>
                                  </h3>
                                  <span className="text-xs text-slate-500 font-medium">
                                    Requisito: 2 operarios por turno y máquina (Total requerido: {data.machineryAcquisitions.length * 6} operarios)
                                  </span>
                                </div>

                                <div className="flex items-center gap-2 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={handleAutoAssignAllEmployees}
                                    disabled={loading}
                                    className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-95 disabled:opacity-50"
                                    title="Distribuye automáticamente todos tus operarios en las máquinas (2 por turno: Mañana, Tarde y Noche)"
                                  >
                                    <Zap className="w-3.5 h-3.5" />
                                    <span>⚡ Auto-asignar plantilla completa</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleUnassignAllEmployees}
                                    disabled={loading}
                                    className="px-3 py-1.5 bg-slate-100 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer active:scale-95 disabled:opacity-50"
                                    title="Desvincular todos los operarios de la maquinaria"
                                  >
                                    Desvincular todos
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {data.machineryAcquisitions.map((m, mIdx) => {
                                  const assignedToThisMachine =
                                    activeHiredList.filter(
                                      (e) => e.assignedMachineryId
                                        ? (String(e.assignedMachineryId) === String(m.id) || String(e.assignedMachineryId) === String(m.machineryId))
                                        : Boolean(e.assignedMachineryTitle && (e.assignedMachineryTitle === m.title || e.assignedMachineryTitle === m.lineTitle))
                                    );
                                  const morningEmps = assignedToThisMachine.filter(
                                    (e) => (Number(e.shift) || 1) === 1,
                                  );
                                  const afternoonEmps = assignedToThisMachine.filter(
                                    (e) => Number(e.shift) === 2,
                                  );
                                  const nightEmps = assignedToThisMachine.filter(
                                    (e) => Number(e.shift) === 3,
                                  );

                                  return (
                                    <div
                                      key={m.id}
                                      className="bg-slate-50 rounded-2xl p-4 border border-slate-200 text-xs flex flex-col justify-between"
                                    >
                                      <div>
                                        <div className="flex items-start justify-between gap-2 mb-1">
                                          <div className="flex items-center gap-2 flex-wrap">
                                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-800 border border-blue-200">
                                              Máquina #{mIdx + 1}
                                            </span>
                                            <span className="font-bold text-slate-900 text-sm">
                                              {m.title || m.lineTitle}
                                            </span>
                                          </div>
                                          <span className="text-[10px] font-mono font-bold text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200 shrink-0">
                                            {assignedToThisMachine.length} / 6 operarios
                                          </span>
                                        </div>
                                        <p className="text-[11px] text-slate-500 mb-3">
                                          Ubicación: {m.installationNaveTitle}
                                        </p>
                                      </div>

                                      <div className="grid grid-cols-3 gap-2 mt-2">
                                        {[
                                          { shiftNum: 1, label: "Turno mañana", hours: "06:00 - 14:00 h", emps: morningEmps },
                                          { shiftNum: 2, label: "Turno tarde", hours: "14:00 - 22:00 h", emps: afternoonEmps },
                                          { shiftNum: 3, label: "Turno noche", hours: "22:00 - 06:00 h", emps: nightEmps },
                                        ].map(({ shiftNum, label, hours, emps }) => {
                                          const isCovered = emps.length >= 2;
                                          return (
                                            <div
                                              key={shiftNum}
                                              className={`p-2.5 rounded-xl border flex flex-col justify-between text-center transition ${
                                                isCovered
                                                  ? "bg-emerald-50/70 border-emerald-200 text-emerald-950"
                                                  : "bg-amber-50/70 border-amber-200 text-amber-950"
                                              }`}
                                            >
                                              <div>
                                                <span className="font-bold text-[10px] uppercase tracking-wider block">
                                                  {label}
                                                </span>
                                                <span className="text-[9px] opacity-75 font-semibold block my-0.5">
                                                  {hours}
                                                </span>
                                                <div className="text-base font-extrabold my-0.5">
                                                  {emps.length} / 2
                                                </div>
                                                <span className="text-[9px] font-semibold block mb-1.5">
                                                  {isCovered ? "✅ Cubierto" : `Faltan ${2 - emps.length}`}
                                                </span>

                                                {/* Assigned employee chips with quick unassign */}
                                                {emps.length > 0 && (
                                                  <div className="flex flex-col gap-1 mb-2">
                                                    {emps.map((emp) => (
                                                      <div
                                                        key={emp.id}
                                                        className="flex items-center justify-between gap-1 bg-white/90 border border-slate-200/80 rounded-lg px-1.5 py-0.5 text-[9px] font-medium text-slate-800 shadow-2xs"
                                                      >
                                                        <span className="truncate max-w-[80px] text-left font-medium">
                                                          {emp.employeeName}
                                                        </span>
                                                        <button
                                                          type="button"
                                                          onClick={() => handleAssignEmployeeMachineryShift(emp.id, "unassign", emp.shift || 1)}
                                                          disabled={updatingEmpId === emp.id}
                                                          title="Desvincular este operario del turno"
                                                          className="text-slate-400 hover:text-rose-600 font-bold px-0.5 hover:bg-rose-50 rounded transition cursor-pointer"
                                                        >
                                                          ✕
                                                        </button>
                                                      </div>
                                                    ))}
                                                  </div>
                                                )}
                                              </div>

                                              {emps.length < 2 && (
                                                <button
                                                  type="button"
                                                  onClick={() => handleAutoAssignMachineryShift(m.id, shiftNum)}
                                                  disabled={updatingEmpId !== null}
                                                  title="Haz clic para asignar un operario sin asignar a este turno"
                                                  className="w-full py-1 px-1 rounded-lg text-[9px] font-extrabold bg-blue-600 hover:bg-blue-700 text-white transition cursor-pointer active:scale-95 disabled:opacity-50 mt-1"
                                                >
                                                  + Asignar
                                                </button>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>

                            {/* FORKLIFT & CARRETILLEROS REQUIREMENTS BY WAREHOUSE */}
                            {(() => {
                              const ownedForklifts = modularVehicles.filter(
                                (v) => v.vehicleType === "carretilla_elevadora",
                              ).length;

                              return (
                                <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-100 pb-3 gap-2">
                                    <div>
                                      <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                        <Truck className="w-4 h-4 text-amber-600" />
                                        <span>
                                          Requisito de carretilla elevadora en nave industrial
                                        </span>
                                      </h3>
                                      <p className="text-xs text-slate-500 mt-0.5">
                                        Para que la maquinaria funcione y se puedan recibir compras de materias primas en el inmueble, es necesario disponer de al menos 1 carretilla elevadora contrapesada en propiedad.
                                      </p>
                                    </div>
                                    {!vehiclesLoaded ? (
                                      vehiclesError ? (
                                        <div className="flex items-center gap-2 shrink-0">
                                          <span className="px-3 py-1.5 rounded-xl text-xs font-bold border bg-rose-50 border-rose-200 text-rose-800">
                                            Error cargando flota
                                          </span>
                                          <button
                                            type="button"
                                            onClick={handleRetryVehicles}
                                            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs cursor-pointer transition"
                                          >
                                            Reintentar
                                          </button>
                                        </div>
                                      ) : (
                                        <div className="px-3 py-1.5 rounded-xl text-xs font-bold border shrink-0 bg-slate-50 border-slate-200 text-slate-700">
                                          Comprobando carretilla...
                                        </div>
                                      )
                                    ) : (
                                      <div
                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border shrink-0 ${
                                          ownedForklifts >= 1
                                            ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                                            : "bg-amber-50 border-amber-200 text-amber-900"
                                        }`}
                                      >
                                        Carretilla elevadora: {ownedForklifts} / 1{" "}
                                        {ownedForklifts >= 1
                                          ? "✅ Adquirida"
                                          : "⚠️ Pendiente de compra"}
                                      </div>
                                    )}
                                  </div>

                                  <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 text-xs flex items-center justify-between gap-3">
                                    <div className="space-y-1">
                                      <div className="font-bold text-slate-900">
                                        Estado de maquinaria de logística e inmueble
                                      </div>
                                      <p className="text-[11px] text-slate-500">
                                        {!vehiclesLoaded
                                          ? vehiclesError
                                            ? `No se pudo comprobar tu flota de carretillas: ${vehiclesError}`
                                            : "Consultando tu flota de vehículos y carretillas elevadoras..."
                                          : ownedForklifts >= 1
                                            ? "✓ Dispones de carretilla elevadora asignada a la nave industrial para operativa de almacén y recepción de mercancía."
                                            : "✕ No dispones de carretilla elevadora. Adquiérela en el concesionario de vehículos e industriales para habilitar la nave y las compras."}
                                      </p>
                                    </div>
                                    {vehiclesLoaded && ownedForklifts < 1 && (
                                      <button
                                        type="button"
                                        onClick={onBackToHub}
                                        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs shrink-0 cursor-pointer transition"
                                      >
                                        Ir al concesionario
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        )}

                      {/* LIST OF HIRED EMPLOYEES CARDS */}
                      {activeHiredList.length === 0 ? (
                        <div className="bg-white rounded-3xl p-12 text-center border border-slate-200 shadow-xs">
                          <Briefcase className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                          <h3 className="text-lg font-bold text-slate-800">
                            {dismissedHiredList.length > 0
                              ? "No tienes operarios activos en plantilla actualmente"
                              : "Aún no tienes empleados contratados"}
                          </h3>
                          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                            Accede a la sección Foro de Empleo para contratar
                            operarios e incorporarlos a la plantilla de tu
                            empresa.
                          </p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                          {activeHiredList.map((emp) => {
                            let hireYear = curYear;
                            let hireMonth = curMonth;
                            let hireDay = 1;
                            if (emp.hireDate) {
                              const parts = emp.hireDate
                                .split("T")[0]
                                .split("-");
                              hireYear = parseInt(parts[0], 10);
                              hireMonth = parseInt(parts[1], 10);
                              hireDay = parseInt(parts[2], 10);
                            }
                            const isFirstMonth =
                              hireYear === curYear && hireMonth === curMonth;
                            const daysInMonth = new Date(
                              curYear,
                              curMonth,
                              0,
                            ).getDate();
                            const workedDays = isFirstMonth
                              ? Math.max(1, daysInMonth - hireDay + 1)
                              : daysInMonth;

                            const grossForMonth = isFirstMonth
                              ? Math.round(
                                  (emp.grossSalaryMonthly / daysInMonth) *
                                    workedDays *
                                    100,
                                ) / 100
                              : emp.grossSalaryMonthly;

                            const irpfForMonth =
                              Math.round(grossForMonth * 0.17 * 100) / 100;
                            const ssEmpForMonth =
                              Math.round(grossForMonth * 0.0648 * 100) / 100;
                            const netForMonth =
                              Math.round(
                                (grossForMonth - irpfForMonth - ssEmpForMonth) *
                                  100,
                              ) / 100;
                            const ssCompanyForMonth =
                              Math.round(grossForMonth * 0.75 * 100) / 100;

                            return (
                              <div
                                key={emp.id}
                                className="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-xs flex flex-col justify-between"
                              >
                                <div>
                                  <div className="flex items-center gap-3 mb-3">
                                    <img
                                      src={emp.avatarUrl}
                                      alt={emp.employeeName}
                                      referrerPolicy="no-referrer"
                                      className="w-12 h-12 rounded-2xl object-cover border border-slate-200"
                                      onError={(e) => {
                                        const target = e.currentTarget as HTMLImageElement;
                                        if (target.src !== SVG_FALLBACK) target.src = SVG_FALLBACK;
                                      }}
                                    />
                                    <div>
                                      <div className="flex items-center gap-2">
                                        <h4 className="font-bold text-slate-900 text-sm">
                                          {emp.employeeName}
                                        </h4>
                                        <span
                                          className={`text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                                            emp.role === "camionero"
                                              ? "bg-indigo-50 text-indigo-800 border-indigo-200"
                                              : emp.role === "carretillero"
                                                ? "bg-amber-50 text-amber-800 border-amber-200"
                                                : emp.role === "mozo_almacen"
                                                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                                  : "bg-blue-50 text-blue-800 border-blue-200"
                                          }`}
                                        >
                                          {emp.role === "camionero"
                                            ? "Camionero"
                                            : emp.role === "carretillero"
                                              ? "Carretillero"
                                              : emp.role === "mozo_almacen"
                                                ? "Mozo de almacén"
                                                : "Operario"}
                                        </span>
                                      </div>
                                      <span className="text-[11px] text-slate-500 block">
                                        Alta:{" "}
                                        <strong className="font-mono">
                                          {emp.hireDate
                                            ? emp.hireDate.split("T")[0]
                                            : "N/A"}
                                        </strong>
                                      </span>
                                    </div>
                                  </div>

                                  {isFirstMonth ? (
                                    <div className="mb-3 px-3 py-1.5 bg-blue-50 border border-blue-200 rounded-xl text-[11px] text-blue-900 flex items-center justify-between font-medium">
                                      <span>Mes de alta (incompleto):</span>
                                      <span className="font-bold font-mono">
                                        {workedDays}/{daysInMonth} días
                                      </span>
                                    </div>
                                  ) : (
                                    <div className="mb-3 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-700 flex items-center justify-between font-medium">
                                      <span>Mes completo:</span>
                                      <span className="font-bold font-mono">
                                        100% Salario ({daysInMonth} días)
                                      </span>
                                    </div>
                                  )}

                                  <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 mb-4 text-xs space-y-2">
                                    <div className="flex justify-between">
                                      <span className="text-slate-500">
                                        Sueldo bruto (mes):
                                      </span>
                                      <strong className="text-slate-900 font-mono">
                                        {formatNumber(grossForMonth)} €
                                      </strong>
                                    </div>
                                    <div className="flex justify-between">
                                      <span className="text-slate-500">
                                        IRPF retenido (17%):
                                      </span>
                                      <span className="text-amber-800 font-semibold font-mono">
                                        {formatNumber(irpfForMonth)} €
                                      </span>
                                    </div>
                                    <div className="flex justify-between">
                                      <span className="text-slate-500">
                                        SS empleado (6,48%):
                                      </span>
                                      <span className="text-indigo-800 font-semibold font-mono">
                                        {formatNumber(ssEmpForMonth)} €
                                      </span>
                                    </div>
                                    <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold">
                                      <span className="text-slate-700">
                                        Sueldo neto a percibir:
                                      </span>
                                      <span className="text-emerald-700 font-mono">
                                        {formatNumber(netForMonth)} €
                                      </span>
                                    </div>
                                  </div>

                                  {/* Role Assignment Controls */}
                                  <div className="space-y-2.5 mb-4">
                                    {/* OPERARIO */}
                                    {(!emp.role || emp.role === "operario") && (() => {
                                      const assignedMac = (data.machineryAcquisitions || []).find(
                                        (m) =>
                                          m.id === emp.assignedMachineryId ||
                                          m.machineryId === emp.assignedMachineryId
                                      );
                                      const currentMacId = assignedMac ? assignedMac.id : emp.assignedMachineryId;

                                      return (
                                        <>
                                          <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                                            Asignación de maquinaria
                                          </label>
                                          <select
                                            value={currentMacId || ""}
                                            disabled={updatingEmpId === emp.id}
                                            onChange={(e) =>
                                              handleAssignEmployeeMachineryShift(
                                                emp.id,
                                                e.target.value,
                                                Number(emp.shift) || 1,
                                              )
                                            }
                                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-500 font-medium"
                                          >
                                            <option value="">
                                              -- Sin máquina asignada --
                                            </option>
                                            {(
                                              data.machineryAcquisitions || []
                                            ).map((m, mIdx) => (
                                              <option key={m.id} value={m.id}>
                                                Máquina #{mIdx + 1}: {m.title || m.lineTitle} ({m.installationNaveTitle})
                                              </option>
                                            ))}
                                          </select>

                                          {currentMacId && (
                                            <div className="flex items-center justify-between pt-1">
                                              <span className="text-xs text-slate-500 font-medium">
                                                Turno asignado:
                                              </span>
                                              <div className="flex gap-1">
                                                {[
                                                  {
                                                    shiftNum: 1,
                                                    label: "Mañana",
                                                  },
                                                  { shiftNum: 2, label: "Tarde" },
                                                  { shiftNum: 3, label: "Noche" },
                                                ].map(({ shiftNum, label }) => {
                                                  const isSelected = (Number(emp.shift) || 1) === shiftNum;
                                                  return (
                                                    <button
                                                      key={shiftNum}
                                                      type="button"
                                                      disabled={
                                                        updatingEmpId === emp.id
                                                      }
                                                      onClick={() =>
                                                        handleAssignEmployeeMachineryShift(
                                                          emp.id,
                                                          currentMacId,
                                                          shiftNum,
                                                        )
                                                      }
                                                      className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition text-center cursor-pointer ${
                                                        isSelected
                                                          ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                                                          : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                                                      }`}
                                                    >
                                                      <div>{label}</div>
                                                      <div className="text-[8px] opacity-80 font-normal">
                                                        {shiftNum === 1 ? '06:00-14:00' : shiftNum === 2 ? '14:00-22:00' : '22:00-06:00'}
                                                      </div>
                                                    </button>
                                                  );
                                                })}
                                              </div>
                                            </div>
                                          )}
                                        </>
                                      );
                                    })()}


                                    {/* CAMIONERO O CARRETILLERO */}
                                    {(emp.role === "camionero" || emp.role === "carretillero" || (emp.role as string) === "conductor") && (
                                      <>
                                        <label className="block text-[11px] font-bold uppercase tracking-wider text-indigo-700">
                                          Asignación de vehículo / carretilla elevadora
                                        </label>
                                        <select
                                          value={emp.assignedVehicleId || ""}
                                          disabled={
                                            updatingEmpId === emp.id ||
                                            !vehiclesLoaded
                                          }
                                          onChange={(e) =>
                                            handleAssignEmployeeVehicle(
                                              emp.id,
                                              e.target.value,
                                              emp.assignedWarehouseIndex,
                                              emp.shift || 1,
                                            )
                                          }
                                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-indigo-500 disabled:opacity-60"
                                        >
                                          <option value="">
                                            {!vehiclesLoaded
                                              ? vehiclesError
                                                ? "-- Error cargando flota de vehículos --"
                                                : "-- Cargando flota de vehículos... --"
                                              : "-- Sin vehículo/carretilla asignado --"}
                                          </option>
                                          {!vehiclesLoaded &&
                                            emp.assignedVehicleId && (
                                              <option value={emp.assignedVehicleId}>
                                                {emp.assignedVehicleTitle ||
                                                  "Vehículo asignado (cargando...)"}
                                              </option>
                                            )}
                                          {vehiclesLoaded &&
                                            modularVehicles
                                              .filter(
                                                (v) =>
                                                  v.vehicleType === "camion_trailer" ||
                                                  v.vehicleType === "carretilla_elevadora" ||
                                                  v.vehicleType === "furgoneta_transporte" ||
                                                  v.vehicleType === "furgoneta",
                                              )
                                              .map((v) => (
                                                <option key={v.id} value={v.id}>
                                                  {v.vehicleType === "carretilla_elevadora" ? "🚜 " : v.vehicleType === "furgoneta_transporte" || v.vehicleType === "furgoneta" ? "🚐 " : "🚛 "}
                                                  {cleanSpanishTitle(v.title || v.vehicleTitle)} ({v.vehicleType === "carretilla_elevadora" ? "Carretilla elevadora" : v.vehicleType === "furgoneta_transporte" || v.vehicleType === "furgoneta" ? "Furgoneta de transporte" : "Camión tráiler"}) - {v.paymentMethod === "contado" ? "Propiedad" : "Renting"}
                                                </option>
                                              ))}
                                        </select>
                                        {!vehiclesLoaded && vehiclesError && (
                                          <div className="flex items-center justify-between gap-2 text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 mt-1">
                                            <span>{vehiclesError}</span>
                                            <button
                                              type="button"
                                              onClick={handleRetryVehicles}
                                              className="font-bold text-indigo-700 hover:underline shrink-0 cursor-pointer"
                                            >
                                              Reintentar
                                            </button>
                                          </div>
                                        )}
                                      </>
                                    )}

                                    {/* MOZO DE ALMACEN */}
                                    {emp.role === "mozo_almacen" && (
                                      <div className="p-2.5 bg-emerald-50/80 border border-emerald-200/80 rounded-xl text-xs text-emerald-900">
                                        <div className="font-bold flex items-center gap-1.5 text-emerald-800">
                                          <span>📦 Mozo de almacén</span>
                                        </div>
                                        <p className="text-[11px] text-emerald-700 mt-0.5">
                                          Encargado de tareas de carga, descarga, clasificación y gestión interna del almacén. Requisito de acceso a mercado y mensajería directa en nivel 2 y 3.
                                        </p>
                                      </div>
                                    )}


                                                                   </div>
                                 </div>

                                 {/* PDF PAYSLIP BUTTON */}
                                <div className="pt-3 border-t border-slate-100">
                                  <button
                                    onClick={() =>
                                      setActiveDocumentModal({
                                        type: "payroll_payslip",
                                        hiredEmployee: emp,
                                        studentName:
                                          currentUser.name ||
                                          data?.company?.name ||
                                          "Alumno",
                                        employeeName: emp.employeeName,
                                        periodMonth: curNow.toLocaleDateString(
                                          "es-ES",
                                          { month: "long", year: "numeric" },
                                        ),
                                        workedDays,
                                        totalMonthDays: daysInMonth,
                                        proportionalGross: grossForMonth,
                                        irpfAmount: irpfForMonth,
                                        ssEmployeeAmount: ssEmpForMonth,
                                        netSalary: netForMonth,
                                        ssCompanyAmount: ssCompanyForMonth,
                                        totalCompanyCost:
                                          grossForMonth + ssCompanyForMonth,
                                      })
                                    }
                                    className="w-full py-2 px-3 bg-slate-900 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer flex items-center justify-center gap-2"
                                  >
                                    <Receipt className="w-3.5 h-3.5 text-blue-300" />
                                    <span>Ver / imprimir nómina (PDF)</span>
                                  </button>

                                  {/* TRAMITAR DESPIDO Y FINIQUITO */}
                                  <button
                                    type="button"
                                    onClick={() => handleOpenDismissModal(emp)}
                                    className="w-full mt-2 py-2 px-3 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 rounded-xl text-xs font-bold transition shadow-xs cursor-pointer flex items-center justify-center gap-2"
                                    title="Calcular y liquidar finiquito completo por despido"
                                  >
                                    <UserMinus className="w-3.5 h-3.5 text-rose-600" />
                                    <span>Tramitar despido y liquidar finiquito</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* HISTORIAL DE BAJAS LABORALES Y FINIQUITOS ABONADOS */}
                      {dismissedHiredList.length > 0 && (
                        <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                            <div>
                              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                                <UserMinus className="w-5 h-5 text-rose-600" />
                                <span>Historial de bajas laborales y finiquitos liquidados</span>
                              </h3>
                              <p className="text-xs text-slate-500 mt-0.5">
                                Relación de empleados dados de baja en la empresa con detalle del finiquito abonado y justificante contable.
                              </p>
                            </div>
                            <span className="text-xs font-bold font-mono px-3 py-1 bg-rose-50 text-rose-900 border border-rose-200 rounded-full self-start sm:self-auto">
                              {dismissedHiredList.length} {dismissedHiredList.length === 1 ? 'baja registrada' : 'bajas registradas'}
                            </span>
                          </div>

                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider">
                                  <th className="p-3.5">Empleado / Puesto</th>
                                  <th className="p-3.5">Fecha contratación</th>
                                  <th className="p-3.5">Fecha despido</th>
                                  <th className="p-3.5">Concepto bancario</th>
                                  <th className="p-3.5 text-right">Total Finiquito</th>
                                  <th className="p-3.5 text-center">Estado</th>
                                  <th className="p-3.5 text-right">Documento</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 font-medium">
                                {dismissedHiredList.map((emp) => {
                                  const fin = emp.finiquitoData;
                                  const dismissalDateFormatted = emp.dismissalDate 
                                    ? new Date(emp.dismissalDate).toLocaleDateString("es-ES") 
                                    : (fin?.dismissalDate ? new Date(fin.dismissalDate).toLocaleDateString("es-ES") : "Liquidado");
                                  const hireDateFormatted = emp.hireDate 
                                    ? new Date(emp.hireDate).toLocaleDateString("es-ES") 
                                    : "N/A";
                                  const totalAmount = fin?.totalFiniquito || 0;

                                  return (
                                    <tr key={emp.id} className="hover:bg-slate-50/80 transition">
                                      <td className="p-3.5">
                                        <div className="flex items-center gap-2.5">
                                          <img
                                            src={emp.avatarUrl}
                                            alt={emp.employeeName}
                                            referrerPolicy="no-referrer"
                                            className="w-8 h-8 rounded-xl object-cover border border-slate-200 shrink-0"
                                            onError={(e) => {
                                              const target = e.currentTarget as HTMLImageElement;
                                              if (target.src !== SVG_FALLBACK) target.src = SVG_FALLBACK;
                                            }}
                                          />
                                          <div>
                                            <div className="font-bold text-slate-900">{emp.employeeName}</div>
                                            <span className="text-[10px] text-slate-500 uppercase font-semibold">
                                              {emp.role === "camionero"
                                                ? "Camionero"
                                                : emp.role === "carretillero"
                                                  ? "Carretillero"
                                                  : emp.role === "mozo_almacen"
                                                    ? "Mozo de almacén"
                                                    : "Operario"}
                                            </span>
                                          </div>
                                        </div>
                                      </td>
                                      <td className="p-3.5 font-mono text-slate-600">
                                        {hireDateFormatted}
                                      </td>
                                      <td className="p-3.5 font-mono text-slate-900 font-semibold">
                                        {dismissalDateFormatted}
                                      </td>
                                      <td className="p-3.5 text-slate-600 max-w-xs truncate" title={fin?.bankConcept || `Finiquito por despido — ${emp.employeeName}`}>
                                        «{fin?.bankConcept || `Finiquito por despido — ${emp.employeeName}`}»
                                      </td>
                                      <td className="p-3.5 font-mono text-right font-black text-emerald-700">
                                        {formatNumber(totalAmount)} €
                                      </td>
                                      <td className="p-3.5 text-center">
                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
                                          Baja liquidada
                                        </span>
                                      </td>
                                      <td className="p-3.5 text-right">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setActiveDocumentModal({
                                              type: "finiquito_document",
                                              hiredEmployee: emp,
                                              finiquitoData: fin,
                                              studentName:
                                                currentUser.name ||
                                                data?.company?.name ||
                                                "Alumno",
                                              employeeName: emp.employeeName,
                                            })
                                          }
                                          className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                                        >
                                          <Receipt className="w-3.5 h-3.5 text-amber-300" />
                                          <span>Ver finiquito (PDF)</span>
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                        </>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            {activeTab === "obligations" && (
              <div className="space-y-6">
                <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <Clock className="w-5 h-5 text-purple-600" />
                        <span>Próximos pagos</span>
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Relación cronológica ordenada por fecha de vencimiento
                        de todos los importes a pagar en los próximos 24 meses
                        (alquileres, adquisiciones de inmuebles o maquinaria,
                        nóminas, Seguridad Social, Hacienda Pública y
                        préstamos).
                      </p>
                    </div>
                    <span className="text-xs font-mono font-bold bg-purple-50 text-purple-900 border border-purple-200 px-3 py-1 rounded-full self-start sm:self-auto">
                      {isLoadingLoanSchedules
                        ? "Sincronizando cuotas de préstamos..."
                        : `Proyección 24 meses: ${getUpcoming24MonthsPayments().length} pagos`}
                    </span>
                  </div>

                  {loanSchedulesError && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-rose-800">
                      <span className="font-semibold">{loanSchedulesError}</span>
                      <button
                        type="button"
                        onClick={() => setLoanSchedulesRetryTick((t) => t + 1)}
                        className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold transition cursor-pointer self-start sm:self-auto"
                      >
                        Reintentar carga de préstamos
                      </button>
                    </div>
                  )}

                  {isLoadingLoanSchedules ? (
                    <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin text-purple-600" />
                      <span>Cargando proyección completa de vencimientos...</span>
                    </div>
                  ) : getUpcoming24MonthsPayments().length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      No hay pagos programados para los próximos 24 meses.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider">
                            <th className="p-3.5">Fecha de vencimiento</th>
                            <th className="p-3.5">Concepto</th>
                            <th className="p-3.5">Origen</th>
                            <th className="p-3.5 text-right">Importe (€)</th>
                            <th className="p-3.5">Estado</th>
                            <th className="p-3.5 text-right">Acción</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-medium">
                          {getUpcoming24MonthsPayments().map((item) => {
                            const isPaid = item.status === "pagado";
                            const isOverdue =
                              item.status === "vencido" ||
                              (!isPaid && new Date(item.dueDate) <= new Date());

                            return (
                              <tr
                                key={item.id}
                                className="hover:bg-slate-50/80 transition"
                              >
                                <td className="p-3.5 text-slate-900 font-mono font-bold">
                                  {new Date(item.dueDate).toLocaleDateString(
                                    "es-ES",
                                  )}
                                </td>
                                <td className="p-3.5 text-slate-900 font-semibold">
                                  {item.concept}
                                </td>
                                <td className="p-3.5 text-slate-600">
                                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 text-[11px] font-medium border border-slate-200">
                                    {item.origin}
                                  </span>
                                </td>
                                <td className="p-3.5 text-right font-black text-slate-900 text-sm">
                                  {formatNumber(item.amount)} €
                                </td>
                                <td className="p-3.5">
                                  {isPaid ? (
                                    <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-full text-[10px] font-bold">
                                      <CheckCircle2 className="w-3 h-3" />
                                      <span>Pagado</span>
                                    </span>
                                  ) : isOverdue ? (
                                    <span className="inline-flex items-center gap-1 text-rose-800 bg-rose-100 px-2.5 py-1 rounded-full text-[10px] font-bold">
                                      <AlertTriangle className="w-3 h-3" />
                                      <span>Vencido</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-100 px-2.5 py-1 rounded-full text-[10px] font-bold">
                                      <Clock className="w-3 h-3" />
                                      <span>Pendiente de vencimiento</span>
                                    </span>
                                  )}
                                </td>
                                <td className="p-3.5 text-right">
                                  {!isPaid &&
                                    isOverdue &&
                                    !item.id.startsWith("payroll-") &&
                                    !item.id.startsWith("loan-") && (
                                      <button
                                        disabled={
                                          payingObligationId === item.id ||
                                          payingTaxId === item.id
                                        }
                                        onClick={() => {
                                          if (
                                            item.origin.includes("AEAT") ||
                                            item.origin.includes("TGSS")
                                          ) {
                                            handlePayTaxObligation(item.id);
                                          } else {
                                            handlePayObligation(item.id);
                                          }
                                        }}
                                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-[11px] transition shadow-xs cursor-pointer inline-flex items-center gap-1"
                                      >
                                        <span>Pagar</span>
                                      </button>
                                    )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 6: BANK LOANS & MORTGAGES (PRÉSTAMOS) */}
            {activeTab === "loans" && (
              <div className="space-y-6">
                <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <Landmark className="w-5 h-5 text-emerald-600" />
                        <span>Préstamos</span>
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Detalle de préstamos bancarios e hipotecas activas
                        concedidos para la financiación de bienes inmuebles.
                      </p>
                    </div>
                  </div>

                  {!data.loans ||
                  data.loans.filter((l) => l.status === "active").length ===
                    0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      No existen préstamos ni hipotecas activas en este momento.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {data.loans
                        .filter((l) => l.status === "active")
                        .map((loan) => {
                          const loanSummary = getLoanScheduleSummary(loan);
                          const unpaidSum = loanSummary.unpaidAmountSum;
                          const unpaidPrincipal = loanSummary.unpaidPrincipalSum;
                          const unpaidCount = loanSummary.unpaidInstallments;

                          return (
                            <div
                              key={loan.id}
                              className="bg-slate-50 rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between space-y-4 hover:border-emerald-300 transition-colors"
                            >
                              <div>
                                <div className="flex items-start justify-between">
                                  <div>
                                    <div className="flex items-center gap-1.5 mb-1">
                                      <span className="inline-block text-[10px] uppercase font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md border border-emerald-200">
                                        Préstamo hipotecario
                                      </span>
                                      {loan.amortizationFrequency === 'annual' ? (
                                        <span className="inline-block text-[10px] uppercase font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md border border-amber-300">
                                          Amortización anual
                                        </span>
                                      ) : (
                                        <span className="inline-block text-[10px] uppercase font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">
                                          Amortización mensual
                                        </span>
                                      )}
                                    </div>
                                    <h4 className="text-sm font-black text-slate-900 line-clamp-1">
                                      {loan.collateral.propertyTitle ||
                                        "Garantía inmobiliaria"}
                                    </h4>
                                  </div>
                                  <span className="text-xs font-mono font-bold text-slate-500">
                                    Ref: #{loan.id.slice(0, 8)}
                                  </span>
                                </div>

                                <div className="mt-3 grid grid-cols-2 gap-2 text-xs border-y border-slate-200/80 py-3 my-2">
                                  <div>
                                    <span className="text-[10px] text-slate-400 block uppercase font-bold">
                                      Capital otorgado
                                    </span>
                                    <span className="font-extrabold text-slate-800">
                                      {formatNumber(loan.offeredAmount)} €
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[10px] text-slate-400 block uppercase font-bold">
                                      Cuotas pendientes
                                    </span>
                                    <span className="font-extrabold text-rose-700">
                                      {formatNumber(unpaidSum)} €
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[10px] text-slate-400 block uppercase font-bold">
                                      Capital vivo (principal)
                                    </span>
                                    <span className="font-extrabold text-slate-800">
                                      {formatNumber(unpaidPrincipal)} €
                                    </span>
                                  </div>
                                  <div>
                                    <span className="text-[10px] text-slate-400 block uppercase font-bold">
                                      {loan.amortizationFrequency === 'annual' ? 'Cuota anual' : 'Cuota mensual'}
                                    </span>
                                    <span className="font-extrabold text-slate-900">
                                      {formatNumber(loan.installmentPayment || loan.monthlyPayment)} € / {loan.amortizationFrequency === 'annual' ? 'año' : 'mes'}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex items-center justify-between text-[11px] text-slate-500">
                                  <span>
                                    Plazo: {loan.termMonths} meses •{" "}
                                    {loan.annualInterestRate}% interés
                                  </span>
                                  <span>
                                    {unpaidCount} cuotas restantes
                                  </span>
                                </div>
                              </div>

                              <button
                                onClick={() => setSelectedLoanForTable(loan)}
                                className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer flex items-center justify-center gap-2"
                              >
                                <Calculator className="w-3.5 h-3.5 text-emerald-400" />
                                <span>Ver cuadro de amortización completo</span>
                              </button>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              </div>
            )}
            {/* TAB 8: TELÉFONO E INTERNET */}
            {activeTab === "telecom" && (
              <div className="space-y-6">
                <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <PhoneCall className="w-5 h-5 text-blue-600" />
                        <span>
                          Servicios de teléfono e internet contratados
                        </span>
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Líneas corporativas, fibra óptica simétrica y
                        centralitas IP con facturación mensual automática el día
                        1 de cada mes.
                      </p>
                    </div>
                    <span className="text-xs font-mono font-bold bg-blue-50 text-blue-900 border border-blue-200 px-3 py-1 rounded-full">
                      {telecomContracts.length} servicio(s) activo(s)
                    </span>
                  </div>

                  {telecomContracts.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      Tu empresa no tiene contratado ningún servicio de teléfono
                      o internet. Puedes contratar planes empresariales desde la
                      tarjeta de servicios de teléfono e internet.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {telecomContracts.map((c) => (
                        <div
                          key={c.id}
                          className="bg-slate-50 rounded-2xl border border-slate-200 p-5 space-y-3"
                        >
                          <div className="flex justify-between items-start">
                            <div>
                              <span className="inline-block px-2.5 py-0.5 bg-blue-100 text-blue-800 text-[10px] font-black uppercase rounded-full">
                                {c.provider}
                              </span>
                              <h4 className="font-extrabold text-sm text-slate-900 mt-1">
                                {c.planName}
                              </h4>
                            </div>
                            <span className="text-emerald-700 bg-emerald-100 px-2.5 py-0.5 rounded-full text-[10px] font-bold">
                              Activo
                            </span>
                          </div>

                          <div className="text-xs space-y-1 text-slate-600 border-y border-slate-200/80 py-3">
                            <div className="flex justify-between">
                              <span>Cuota mensual:</span>
                              <span className="font-extrabold text-slate-900">
                                {formatNumber(c.monthlyPrice)} €/mes (+ IVA)
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span>Fecha de contratación:</span>
                              <span className="font-medium text-slate-800">
                                {new Date(c.contractDate).toLocaleDateString(
                                  "es-ES",
                                )}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span>Próxima facturación:</span>
                              <span className="font-bold text-blue-700">
                                1 de cada mes (Cobro automático)
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Telecom Invoices Table */}
                  <div className="pt-4 border-t border-slate-100 space-y-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Facturas de telecomunicaciones emitidas
                    </h4>
                    {telecomInvoices.length === 0 ? (
                      <p className="text-xs text-slate-400 italic">
                        No hay facturas emitidas todavía.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead>
                            <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                              <th className="p-3">Nº factura</th>
                              <th className="p-3">Periodo</th>
                              <th className="p-3">Servicio</th>
                              <th className="p-3 text-right">Total factura</th>
                              <th className="p-3 text-center">Estado</th>
                              <th className="p-3 text-right">Factura PDF</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 text-slate-800">
                            {telecomInvoices.map((inv) => (
                              <tr key={inv.id} className="hover:bg-slate-50">
                                <td className="p-3 font-bold text-slate-900">
                                  {inv.invoiceNumber}
                                </td>
                                <td className="p-3 font-medium text-slate-600">
                                  {inv.periodMonth}/{inv.periodYear}
                                </td>
                                <td className="p-3 font-medium">
                                  {inv.planName}
                                </td>
                                <td className="p-3 text-right font-black text-slate-900">
                                  {formatNumber(inv.totalAmount)} €
                                </td>
                                <td className="p-3 text-center">
                                  <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 text-[10px] font-bold rounded-full">
                                    Pagado
                                  </span>
                                </td>
                                <td className="p-3 text-right">
                                  <button
                                    onClick={() =>
                                      setSelectedTelecomInvoiceModal(inv)
                                    }
                                    className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-amber-400 font-bold text-[11px] rounded-xl transition cursor-pointer shadow-xs inline-flex items-center gap-1.5"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>Descargar / imprimir PDF</span>
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 10: VEHÍCULOS Y CARRETILLAS */}
            {activeTab === "vehicles" && (
              <div className="space-y-6">
                <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <Truck className="w-5 h-5 text-blue-600" />
                        <span>Flota de vehículos y carretillas compradas</span>
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Gestión de vehículos industriales y carretillas
                        elevadoras. Asigna cada carretilla a un almacén
                        específico para cumplir los requisitos de logística y
                        carga.
                      </p>
                    </div>
                    <span className="text-xs font-mono font-bold bg-blue-50 text-blue-900 border border-blue-200 px-3 py-1 rounded-full">
                      {vehiclesLoaded
                        ? `${modularVehicles.length} vehículo(s)`
                        : isVehiclesLoading
                          ? "Cargando flota..."
                          : vehiclesError
                            ? "Error al cargar"
                            : "Pendiente"}
                    </span>
                  </div>

                  {!vehiclesLoaded && isVehiclesLoading ? (
                    <div className="p-8 text-center text-xs text-slate-600 flex flex-col items-center gap-2">
                      <RefreshCw className="w-5 h-5 text-blue-600 animate-spin" />
                      <span>Cargando tu flota de vehículos y carretillas...</span>
                    </div>
                  ) : !vehiclesLoaded && vehiclesError ? (
                    <div className="p-6 text-center bg-rose-50 border border-rose-200 rounded-2xl space-y-3">
                      <p className="text-xs font-semibold text-rose-800">
                        {vehiclesError}
                      </p>
                      <button
                        type="button"
                        onClick={handleRetryVehicles}
                        className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Reintentar carga</span>
                      </button>
                    </div>
                  ) : !vehiclesLoaded ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      Preparando consulta de flota...
                    </div>
                  ) : modularVehicles.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      Tu empresa no ha adquirido vehículos ni carretillas
                      elevadoras todavía. Puedes adquirirlos en el concesionario
                      de vehículos.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {modularVehicles.map((veh) => {
                        const isForklift =
                          veh.vehicleType === "carretilla_elevadora";
                        const isTruck = veh.vehicleType === "camion_trailer";
                        const isVan = veh.vehicleType === "furgoneta" || veh.vehicleType === "furgoneta_transporte";

                        const assignedEmp = (data.hiredEmployees || []).find(
                          (e) => e.assignedVehicleId === veh.id,
                        );

                        return (
                          <div
                            key={veh.id}
                            className="bg-slate-50 rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xs"
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-3">
                                <div className="p-3 bg-blue-100 text-blue-700 rounded-xl">
                                  <Truck className="w-6 h-6" />
                                </div>
                                <div>
                                  <h4 className="font-bold text-slate-900 text-sm">
                                    {veh.vehicleTitle ||
                                      veh.title ||
                                      veh.vehicleType}
                                  </h4>
                                  <p className="text-xs text-slate-500 font-mono">
                                    Matrícula:{" "}
                                    {veh.registrationNumber ||
                                      veh.registration ||
                                      "S/M"}
                                  </p>
                                </div>
                              </div>
                              <span
                                className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase ${
                                  isForklift
                                    ? "bg-amber-100 text-amber-800 border border-amber-300"
                                    : isTruck
                                      ? "bg-indigo-100 text-indigo-800 border border-indigo-300"
                                      : "bg-blue-100 text-blue-800 border border-blue-300"
                                }`}
                              >
                                {isForklift
                                  ? "Carretilla elevadora"
                                  : isTruck
                                    ? "Camión tráiler"
                                    : isVan
                                      ? "Furgoneta"
                                      : "Vehículo"}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs font-medium border-t border-b border-slate-200/80 py-3">
                              <div>
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">
                                  Precio adquisición
                                </span>
                                <span className="text-slate-900 font-bold font-mono">
                                  {formatNumber(
                                    veh.purchasePrice || veh.price || 0,
                                  )}{" "}
                                  €
                                </span>
                              </div>
                              <div>
                                <span className="text-[10px] uppercase font-bold text-slate-400 block">
                                  Pago
                                </span>
                                <span className="text-slate-700 capitalize">
                                  {veh.paymentMethod === "contado"
                                    ? "Al contado"
                                    : "Pago aplazado"}
                                </span>
                              </div>
                            </div>

                            {/* Warehouse Assignment Selector */}
                            <div className="space-y-1.5 pt-1">
                              <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                                <span className="flex items-center gap-1.5">
                                  <Building2 className="w-3.5 h-3.5 text-blue-600" />
                                  {isForklift
                                    ? "Inmueble asignado (nave industrial o almacén logístico):"
                                    : "Almacén asignado por nave / inmueble:"}
                                </span>
                                {veh.assignedWarehouseName ||
                                veh.assignedWarehouseIndex ? (
                                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                                    {veh.assignedWarehouseName ||
                                      (veh.assignedPropertyTitle
                                        ? `${veh.assignedPropertyTitle} - Alm. ${veh.assignedWarehouseIndex}`
                                        : `Almacén ${veh.assignedWarehouseIndex}`)}
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
                                    Sin inmueble asignado
                                  </span>
                                )}
                              </label>

                              <select
                                value={
                                  veh.assignedPropertyId
                                    ? `${veh.assignedPropertyId}_wh_${veh.assignedWarehouseIndex || 1}`
                                    : veh.assignedWarehouseIndex && !isForklift
                                      ? `generic_wh_${veh.assignedWarehouseIndex}`
                                      : ""
                                }
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (!val) {
                                    handleAssignVehicleWarehouse(
                                      veh.id,
                                      undefined,
                                      undefined,
                                      undefined,
                                      undefined,
                                    );
                                    return;
                                  }
                                  if (val.startsWith("generic_wh_")) {
                                    const idx = Number(
                                      val.replace("generic_wh_", ""),
                                    );
                                    const names = [
                                      "",
                                      "Almacén 1 (Materias primas)",
                                      "Almacén 2 (Semiterminados)",
                                      "Almacén 3 (Productos terminados)",
                                    ];
                                    handleAssignVehicleWarehouse(
                                      veh.id,
                                      idx,
                                      undefined,
                                      undefined,
                                      names[idx] || `Almacén ${idx}`,
                                    );
                                    return;
                                  }

                                  const parts = val.split("_wh_");
                                  const propId = parts[0];
                                  const whIdx = Number(parts[1] || 1);
                                  const acq = (data?.acquisitions || []).find(
                                    (a) =>
                                      String(a.id) === propId ||
                                      String(a.propertyId) === propId,
                                  );
                                  const propTitle =
                                    acq?.propertyTitle ||
                                    acq?.title ||
                                    "Inmueble / Almacén";
                                  const isNave =
                                    acq?.propertyType?.includes("nave") ||
                                    acq?.propertyType === "industrial" ||
                                    acq?.propertyType === "nave_industrial" ||
                                    acq?.propertyTitle
                                      ?.toLowerCase()
                                      .includes("nave");

                                  const isAlmacen =
                                    acq?.propertyType === "almacen" ||
                                    acq?.propertyType === "almacen_logistico" ||
                                    acq?.propertyType === "warehouse" ||
                                    acq?.propertyTitle
                                      ?.toLowerCase()
                                      .includes("almacén") ||
                                    acq?.propertyTitle
                                      ?.toLowerCase()
                                      .includes("almacen");

                                  const whName = isNave
                                    ? `${propTitle} (inmueble nave industrial)`
                                    : isAlmacen
                                      ? `${propTitle} (inmueble almacén logístico)`
                                      : `${propTitle} - Almacén ${whIdx}`;

                                  handleAssignVehicleWarehouse(
                                    veh.id,
                                    whIdx,
                                    propId,
                                    propTitle,
                                    whName,
                                  );
                                }}
                                className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-500 shadow-2xs cursor-pointer"
                              >
                                <option value="">
                                  -- Sin inmueble asignado --
                                </option>

                                {/* Group by Naves Industriales */}
                                {data?.acquisitions &&
                                  data.acquisitions.filter(
                                    (a) =>
                                      a.propertyType?.includes("nave") ||
                                      a.propertyType === "industrial" ||
                                      a.propertyType === "nave_industrial" ||
                                      a.propertyTitle
                                        ?.toLowerCase()
                                        .includes("nave"),
                                  ).length > 0 && (
                                    <optgroup label="🏭 Naves industriales">
                                      {data.acquisitions
                                        .filter(
                                          (a) =>
                                            a.propertyType?.includes("nave") ||
                                            a.propertyType === "industrial" ||
                                            a.propertyType === "nave_industrial" ||
                                            a.propertyTitle
                                              ?.toLowerCase()
                                              .includes("nave"),
                                        )
                                        .map((acq) => {
                                          const pId = acq.id || acq.propertyId;
                                          const title =
                                            acq.propertyTitle ||
                                            "Nave industrial";
                                          return (
                                            <option
                                              key={pId}
                                              value={`${pId}_wh_1`}
                                            >
                                              {title} (inmueble completo)
                                            </option>
                                          );
                                        })}
                                    </optgroup>
                                  )}

                                {/* Group by Almacenes Logísticos */}
                                {data?.acquisitions &&
                                  data.acquisitions.filter(
                                    (a) =>
                                      a.propertyType === "almacen" ||
                                      a.propertyType === "almacen_logistico" ||
                                      a.propertyType === "warehouse" ||
                                      a.propertyTitle
                                        ?.toLowerCase()
                                        .includes("almacén") ||
                                      a.propertyTitle
                                        ?.toLowerCase()
                                        .includes("almacen"),
                                  ).length > 0 && (
                                    <optgroup label="📦 Almacenes logísticos">
                                      {data.acquisitions
                                        .filter(
                                          (a) =>
                                            a.propertyType === "almacen" ||
                                            a.propertyType === "almacen_logistico" ||
                                            a.propertyType === "warehouse" ||
                                            a.propertyTitle
                                              ?.toLowerCase()
                                              .includes("almacén") ||
                                            a.propertyTitle
                                              ?.toLowerCase()
                                              .includes("almacen"),
                                        )
                                        .map((acq) => {
                                          const pId = acq.id || acq.propertyId;
                                          const title =
                                            acq.propertyTitle ||
                                            "Almacén logístico";
                                          return (
                                            <option
                                              key={pId}
                                              value={`${pId}_wh_1`}
                                            >
                                              {title} (inmueble completo)
                                            </option>
                                          );
                                        })}
                                    </optgroup>
                                  )}

                                {/* Standalone General Options (Only for non-forklifts) */}
                                {!isForklift && (
                                  <optgroup label="🏢 Almacenes generales por defecto">
                                    <option value="generic_wh_1">
                                      Almacén 1 (materias primas - general)
                                    </option>
                                    <option value="generic_wh_2">
                                      Almacén 2 (semiterminados - general)
                                    </option>
                                    <option value="generic_wh_3">
                                      Almacén 3 (productos terminados - general)
                                    </option>
                                  </optgroup>
                                )}
                              </select>

                              {isForklift &&
                                (!data?.acquisitions ||
                                  data.acquisitions.filter(
                                    (a) =>
                                      a.propertyType?.includes("nave") ||
                                      a.propertyType === "industrial" ||
                                      a.propertyType === "nave_industrial" ||
                                      a.propertyType === "almacen" ||
                                      a.propertyType === "almacen_logistico" ||
                                      a.propertyType === "warehouse" ||
                                      a.propertyTitle
                                        ?.toLowerCase()
                                        .includes("nave") ||
                                      a.propertyTitle
                                        ?.toLowerCase()
                                        .includes("almacén") ||
                                      a.propertyTitle
                                        ?.toLowerCase()
                                        .includes("almacen"),
                                  ).length === 0) && (
                                  <p className="text-[11px] font-medium text-amber-800 bg-amber-50 p-2 rounded-xl border border-amber-200 mt-1">
                                    ⚠️ Para asignar esta carretilla elevadora contrapesada, debes disponer de una nave industrial o almacén logístico en propiedad o alquiler.
                                  </p>
                                )}
                            </div>

                            {/* Driver Assignment Info */}
                            {assignedEmp ? (
                              <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 p-2.5 rounded-xl flex items-center gap-2 font-medium">
                                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                                <span>
                                  Conductor / Operario asignado:{" "}
                                  <strong>{assignedEmp.name}</strong> (
                                  {assignedEmp.role})
                                </span>
                              </p>
                            ) : (
                              <p className="text-xs text-slate-500 bg-slate-100 p-2.5 rounded-xl font-medium">
                                Conductor asignado:{" "}
                                <span className="italic text-slate-400">
                                  Sin asignar (gestionar desde pestaña
                                  Empleados)
                                </span>
                              </p>
                            )}

                            {/* Vehicle Purchase Invoice Button */}
                            <button
                              type="button"
                              onClick={() =>
                                setActiveDocumentModal({
                                  type: "vehicle_invoice",
                                  vehicle: veh,
                                  studentName: data.name || "Empresa Alumno",
                                })
                              }
                              className="w-full py-2 px-3 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs rounded-xl border border-blue-200 transition flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                            >
                              <Receipt className="w-3.5 h-3.5 text-blue-600" />
                              <span>Ver / imprimir factura adquisición (PDF)</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 9: MUEBLES E INFORMÁTICA */}
            {activeTab === "muebles_informatica" && (
              <div className="space-y-6">
                <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <ShoppingBag className="w-5 h-5 text-amber-600" />
                        <span>
                          Inventario de muebles y equipos informáticos
                        </span>
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Relación de adquisiciones de estanterías, mesas, sillas,
                        ordenadores, impresoras, software y telefonía integrados
                        en el patrimonio de la empresa.
                      </p>
                    </div>
                    <span className="text-xs font-mono font-bold bg-amber-50 text-amber-900 border border-amber-200 px-3 py-1 rounded-full">
                      {officeOrders.length} pedido(s) registrado(s)
                    </span>
                  </div>

                  {officeOrders.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      No hay registros en el inventario de muebles e
                      informática. Puedes realizar adquisiciones desde la Tienda
                      de Cosas de Oficina.
                    </div>
                  ) : (
                    <div className="space-y-6">
                      {officeOrders.map((order) => (
                        <div
                          key={order.id}
                          className="bg-slate-50 rounded-2xl border border-slate-200 p-5 space-y-4"
                        >
                          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-slate-200/80 pb-3">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="px-2.5 py-0.5 bg-amber-500 text-slate-950 text-[10px] font-black uppercase rounded-full">
                                  Inmovilizado / Equipamiento
                                </span>
                                <span className="text-xs font-bold text-slate-900">
                                  Pedido Nº {order.orderNumber}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 mt-1">
                                Fecha y hora de compra:{" "}
                                <strong className="text-slate-800">
                                  {new Date(order.purchaseDate).toLocaleString(
                                    "es-ES",
                                  )}
                                </strong>
                              </p>
                            </div>

                            <div className="flex items-center gap-3">
                              <span className="text-sm font-black text-slate-900">
                                {formatNumber(order.totalAmount)} € (IVA incl.)
                              </span>
                              <button
                                onClick={() =>
                                  setSelectedOfficeOrderModal(order)
                                }
                                className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-amber-400 font-bold text-xs rounded-xl transition cursor-pointer shadow-xs inline-flex items-center gap-1.5"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Factura / descargar PDF</span>
                              </button>
                            </div>
                          </div>

                          {/* Itemized List */}
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                              <thead>
                                <tr className="bg-white text-slate-500 font-bold border-b border-slate-200">
                                  <th className="p-2.5">Categoría</th>
                                  <th className="p-2.5">Producto</th>
                                  <th className="p-2.5 text-center">
                                    Cantidad
                                  </th>
                                  <th className="p-2.5 text-right">
                                    Precio Unid.
                                  </th>
                                  <th className="p-2.5 text-right">Total</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200/80 text-slate-800">
                                {order.items.map((it, iIdx) => {
                                  const imgUrl =
                                    it.imageUrl ||
                                    OFFICE_STORE_CATALOG.find(
                                      (c) => c.id === it.itemId,
                                    )?.imageUrl;
                                  return (
                                    <tr key={iIdx}>
                                      <td className="p-2.5 font-semibold text-slate-500">
                                        {it.categoryLabel}
                                      </td>
                                      <td className="p-2.5 font-bold text-slate-900">
                                        <div className="flex items-center gap-2.5">
                                          {imgUrl && (
                                            <img
                                              src={resolveImageUrl(imgUrl, 'product', it.itemName)}
                                              alt={it.itemName}
                                              referrerPolicy="no-referrer"
                                              className="w-9 h-9 rounded-lg object-cover bg-slate-200 border border-slate-300 shrink-0"
                                              onError={(e) => {
                                                const target = e.currentTarget as HTMLImageElement;
                                                if (target.src !== SVG_FALLBACK) target.src = SVG_FALLBACK;
                                              }}
                                            />
                                          )}
                                          <span>{it.itemName}</span>
                                        </div>
                                      </td>
                                      <td className="p-2.5 text-center font-bold">
                                        {it.quantity}
                                      </td>
                                      <td className="p-2.5 text-right">
                                        {formatNumber(it.unitPrice)} €
                                      </td>
                                      <td className="p-2.5 text-right font-black text-slate-900">
                                        {formatNumber(it.totalPrice)} €
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </main>

      <Footer />

      {/* TELECOM INVOICE MODAL */}
      <TelecomInvoiceModal
        invoice={selectedTelecomInvoiceModal}
        onClose={() => setSelectedTelecomInvoiceModal(null)}
      />

      {/* OFFICE ORDER INVOICE MODAL */}
      <OfficeInvoiceModal
        order={selectedOfficeOrderModal}
        onClose={() => setSelectedOfficeOrderModal(null)}
      />

      {/* DETAILED DEBT BREAKDOWN MODAL BY OPERATION ORIGIN */}
      {showDebtDetailsModal && data && (
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto animate-fade-in">
          <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
            {/* Modal Header */}
            <div className="p-6 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-red-600/20 text-red-400 rounded-2xl border border-red-500/30">
                  <CreditCard className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-black text-white">
                    Detalle de deudas por operación origen
                  </h2>
                  <p className="text-xs text-slate-400 font-medium">
                    ContaLab • Contabilidad y gestión patrimonial
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowDebtDetailsModal(false)}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1 bg-slate-50">
              {/* Summary KPIs Banner */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-red-50 border border-red-200 rounded-2xl p-4 text-red-900">
                  <span className="text-[10px] font-extrabold uppercase text-red-600 block mb-1">
                    Deuda total pendiente
                  </span>
                  <div className="text-xl font-black text-red-700">
                    {formatNumber(data.summary.totalPendingObligations)} €
                  </div>
                  <span className="text-[11px] text-red-600/80 mt-1 block">
                    Pagarés + Préstamos bancarios
                  </span>
                </div>

                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 text-emerald-900">
                  <span className="text-[10px] font-extrabold uppercase text-emerald-700 block mb-1">
                    Préstamos hipotecarios
                  </span>
                  <div className="text-xl font-black text-emerald-800">
                    {formatNumber(data.summary.totalLoansPendingAmount || 0)} €
                  </div>
                  <span className="text-[11px] text-emerald-700/80 mt-1 block">
                    {data.summary.activeLoansCount || 0} operación(es) con banco
                    simulado
                  </span>
                </div>

                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-amber-900">
                  <span className="text-[10px] font-extrabold uppercase text-amber-800 block mb-1">
                    Pagarés / letras de cambio
                  </span>
                  <div className="text-xl font-black text-amber-900">
                    {formatNumber(
                      data.summary.totalObligationsPendingAmount || 0,
                    )}{" "}
                    €
                  </div>
                  <span className="text-[11px] text-amber-800/80 mt-1 block">
                    {
                      data.obligations.filter((o) => o.status === "pendiente")
                        .length
                    }{" "}
                    cuota(s) por vencer
                  </span>
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="flex gap-2 border-b border-slate-200 pb-2">
                <button
                  onClick={() => setDebtFilterOrigin("all")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                    debtFilterOrigin === "all"
                      ? "bg-slate-900 text-white"
                      : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  Todas las deudas
                </button>
                <button
                  onClick={() => setDebtFilterOrigin("loans")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center gap-1.5 ${
                    debtFilterOrigin === "loans"
                      ? "bg-emerald-700 text-white"
                      : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  <Landmark className="w-3.5 h-3.5" />
                  <span>Préstamos bancarios ({(data.loans || []).length})</span>
                </button>
                <button
                  onClick={() => setDebtFilterOrigin("obligations")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center gap-1.5 ${
                    debtFilterOrigin === "obligations"
                      ? "bg-amber-600 text-white"
                      : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>
                    Pagarés y letras (
                    {
                      data.obligations.filter(
                        (o) =>
                          o.status === "pendiente" &&
                          o.type !== "cuota_alquiler",
                      ).length
                    }
                    )
                  </span>
                </button>
              </div>

              {/* LIST BY OPERATION ORIGIN */}
              <div className="space-y-6">
                {/* ORIGIN 1: BANK LOANS */}
                {(debtFilterOrigin === "all" ||
                  debtFilterOrigin === "loans") && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-black uppercase text-slate-500 tracking-wider flex items-center gap-2">
                        <Landmark className="w-4 h-4 text-emerald-600" />
                        <span>
                          Operación origen: financiación hipotecaria bancaria
                        </span>
                      </h3>
                      <span className="text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2.5 py-0.5 rounded-full">
                        Banco simulado
                      </span>
                    </div>

                    {!data.loans || data.loans.length === 0 ? (
                      <div className="bg-white rounded-2xl p-6 text-center text-xs text-slate-500 border border-slate-200">
                        No existen préstamos bancarios o hipotecarios concedidos
                        para esta empresa.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {data.loans.map((loan) => {
                          const loanSummary = getLoanScheduleSummary(loan);
                          const unpaidSum = loanSummary.unpaidAmountSum;
                          const unpaidPrincipal = loanSummary.unpaidPrincipalSum;
                          const paidCount = loanSummary.paidInstallments;

                          return (
                            <div
                              key={loan.id}
                              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4"
                            >
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-emerald-100 text-emerald-900 border border-emerald-300">
                                      Préstamo bancario
                                    </span>
                                    <span className="text-xs text-slate-500 font-mono">
                                      Ref: #{loan.id}
                                    </span>
                                  </div>
                                  <h4 className="text-base font-black text-slate-900 mt-1">
                                    {loan.collateral.propertyTitle ||
                                      "Garantía inmobiliaria"}
                                  </h4>
                                  <p className="text-xs text-slate-500">
                                    Superficie:{" "}
                                    {loan.collateral.surfaceM2 || "—"} m² •
                                    Valor de tasación:{" "}
                                    {formatNumber(
                                      loan.collateral.appraisalValue,
                                    )}{" "}
                                    €
                                  </p>
                                </div>

                                <div className="text-right">
                                  <span className="text-[10px] text-slate-400 block uppercase font-bold">
                                    Deuda pendiente en cuotas
                                  </span>
                                  <div className="text-lg font-black text-red-700">
                                    {formatNumber(unpaidSum)} €
                                  </div>
                                </div>
                              </div>

                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3 rounded-xl text-xs">
                                <div>
                                  <span className="text-[10px] text-slate-400 block uppercase font-bold">
                                    Capital otorgado
                                  </span>
                                  <span className="font-extrabold text-slate-900">
                                    {formatNumber(loan.offeredAmount)} €
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[10px] text-slate-400 block uppercase font-bold">
                                    Capital vivo pendiente
                                  </span>
                                  <span className="font-extrabold text-slate-900">
                                    {formatNumber(unpaidPrincipal)} €
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[10px] text-slate-400 block uppercase font-bold">
                                    Cuota mensual
                                  </span>
                                  <span className="font-extrabold text-slate-900">
                                    {formatNumber(loan.monthlyPayment)} €/mes
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[10px] text-slate-400 block uppercase font-bold">
                                    Interés y plazo
                                  </span>
                                  <span className="font-extrabold text-slate-900">
                                    {loan.annualInterestRate}% • {paidCount}/
                                    {loan.termMonths} pagadas
                                  </span>
                                </div>
                              </div>

                              <div className="flex justify-end pt-1">
                                <button
                                  onClick={() => {
                                    setShowDebtDetailsModal(false);
                                    setSelectedLoanForTable(loan);
                                  }}
                                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-2"
                                >
                                  <Calculator className="w-4 h-4 text-emerald-400" />
                                  <span>
                                    Ver cuadro de amortización completo
                                  </span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* ORIGIN 2: PROMISSORY NOTES & BILLS OF EXCHANGE */}
                {(debtFilterOrigin === "all" ||
                  debtFilterOrigin === "obligations") && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-black uppercase text-slate-500 tracking-wider flex items-center gap-2">
                        <Receipt className="w-4 h-4 text-amber-600" />
                        <span>Operación origen: compras</span>
                      </h3>
                      <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-full">
                        Efectos Mercantiles
                      </span>
                    </div>

                    {data.obligations.filter((o) => o.type !== "cuota_alquiler")
                      .length === 0 ? (
                      <div className="bg-white rounded-2xl p-6 text-center text-xs text-slate-500 border border-slate-200">
                        No existen pagarés ni letras de cambio pendientes de
                        vencimiento.
                      </div>
                    ) : (
                      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-100 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200">
                              <th className="p-3">Instrumento</th>
                              <th className="p-3">Inmueble origen</th>
                              <th className="p-3">Nº cuota</th>
                              <th className="p-3">Importe</th>
                              <th className="p-3">Vencimiento</th>
                              <th className="p-3">Estado</th>
                              <th className="p-3 text-right">Acciones</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-medium">
                            {[...data.obligations]
                              .filter((o) => o.type !== "cuota_alquiler")
                              .sort(
                                (a, b) =>
                                  new Date(a.dueDate).getTime() -
                                  new Date(b.dueDate).getTime(),
                              )
                              .map((ob) => {
                                const isPaid = ob.status === "pagado";

                                return (
                                  <tr
                                    key={ob.id}
                                    className="hover:bg-slate-50 transition"
                                  >
                                    <td className="p-3 font-bold text-slate-800">
                                      <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 text-[10px] uppercase font-bold">
                                        {ob.type === "pagare"
                                          ? "Pagaré"
                                          : "Letra de cambio"}
                                      </span>
                                    </td>
                                    <td className="p-3 text-slate-900 font-bold">
                                      {ob.propertyTitle}
                                    </td>
                                    <td className="p-3 text-slate-600">
                                      Cuota {ob.installmentNumber || 1} /{" "}
                                      {ob.totalInstallments || 12}
                                    </td>
                                    <td className="p-3 font-black text-slate-900 text-sm">
                                      {formatNumber(ob.amount)} €
                                    </td>
                                    <td className="p-3 font-mono text-slate-700">
                                      {new Date(ob.dueDate).toLocaleDateString(
                                        "es-ES",
                                      )}
                                    </td>
                                    <td className="p-3">
                                      {isPaid ? (
                                        <span className="text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                          Pagado
                                        </span>
                                      ) : (
                                        <span className="text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                          Pendiente
                                        </span>
                                      )}
                                    </td>
                                    <td className="p-3 text-right space-x-1.5">
                                      {!isPaid &&
                                        (new Date(ob.dueDate) <= new Date() ||
                                          ob.status === "vencido") && (
                                          <button
                                            disabled={
                                              payingObligationId === ob.id
                                            }
                                            onClick={() =>
                                              handlePayObligation(ob.id)
                                            }
                                            className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg text-[11px] shadow-xs cursor-pointer inline-flex items-center gap-1"
                                          >
                                            {payingObligationId === ob.id && (
                                              <RefreshCw className="w-3 h-3 animate-spin" />
                                            )}
                                            <span>Pagar</span>
                                          </button>
                                        )}
                                    </td>
                                  </tr>
                                );
                              })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* ORIGIN 3: RENT COMMITMENTS */}
                {(debtFilterOrigin === "all" ||
                  debtFilterOrigin === "rent") && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-black uppercase text-slate-500 tracking-wider flex items-center gap-2">
                        <FileText className="w-4 h-4 text-indigo-600" />
                        <span>Operación origen: alquileres</span>
                      </h3>
                      <span className="text-[11px] font-bold text-indigo-800 bg-indigo-100 px-2.5 py-0.5 rounded-full">
                        Alquileres
                      </span>
                    </div>

                    {data.obligations.filter((o) => o.type === "cuota_alquiler")
                      .length === 0 ? (
                      <div className="bg-white rounded-2xl p-6 text-center text-xs text-slate-500 border border-slate-200">
                        No existen recibos de alquiler pendientes de abono.
                      </div>
                    ) : (
                      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-100 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200">
                              <th className="p-3">Inmueble alquilado</th>
                              <th className="p-3">Nº cuota</th>
                              <th className="p-3">Importe mensual</th>
                              <th className="p-3">Vencimiento</th>
                              <th className="p-3">Estado</th>
                              <th className="p-3 text-right">Acciones</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-medium">
                            {[...data.obligations]
                              .filter((o) => o.type === "cuota_alquiler")
                              .sort(
                                (a, b) =>
                                  new Date(a.dueDate).getTime() -
                                  new Date(b.dueDate).getTime(),
                              )
                              .map((ob) => {
                                const isPaid = ob.status === "pagado";
                                const isOverdue = ob.status === "vencido";
                                const linkedAcq = data.acquisitions.find(
                                  (a) => a.id === ob.acquisitionId,
                                );
                                const matchedRentalInvoice =
                                  rentalInvoiceByObligationId.get(ob.id) ||
                                  ob.rentalInvoice;
                                const periodInfo = computeRentalInstallmentPeriod(
                                  ob.dueDate,
                                  linkedAcq?.purchaseDate,
                                  ob.installmentNumber,
                                );

                                return (
                                  <tr
                                    key={ob.id}
                                    className="hover:bg-slate-50 transition"
                                  >
                                    <td className="p-3 text-slate-900 font-bold">
                                      {ob.propertyTitle}
                                    </td>
                                    <td className="p-3 text-slate-600">
                                      <span className="font-semibold block text-slate-800">
                                        Cuota {ob.installmentNumber || 1} /{" "}
                                        {ob.totalInstallments || 12}
                                      </span>
                                      <span className="text-[10px] text-indigo-700 font-medium block">
                                        {matchedRentalInvoice?.periodLabel || periodInfo.periodLabel}
                                      </span>
                                    </td>
                                    <td className="p-3 font-black text-slate-900 text-sm">
                                      {formatNumber(ob.amount)} €
                                    </td>
                                    <td className="p-3 font-mono text-slate-700">
                                      {new Date(ob.dueDate).toLocaleDateString(
                                        "es-ES",
                                      )}
                                    </td>
                                    <td className="p-3">
                                      {isPaid ? (
                                        <div className="space-y-0.5">
                                          <span className="text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full text-[10px] font-bold inline-block">
                                            Pagado
                                          </span>
                                          {matchedRentalInvoice && (
                                            <span className="block font-mono text-[10px] text-slate-500">
                                              {matchedRentalInvoice.invoiceNumber}
                                            </span>
                                          )}
                                        </div>
                                      ) : isOverdue ? (
                                        <span className="text-rose-800 bg-rose-100 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                          Vencido
                                        </span>
                                      ) : (
                                        <span className="text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full text-[10px] font-bold">
                                          Pendiente
                                        </span>
                                      )}
                                    </td>
                                    <td className="p-3 text-right space-x-1.5">
                                      {isPaid && matchedRentalInvoice && (
                                        <button
                                          onClick={() =>
                                            setActiveDocumentModal({
                                              type: "rental_installment_invoice",
                                              rentalInvoice: matchedRentalInvoice,
                                              acquisition: linkedAcq,
                                              obligation: ob,
                                            })
                                          }
                                          className="px-3 py-1 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg text-[11px] shadow-xs cursor-pointer inline-flex items-center gap-1"
                                        >
                                          <Receipt className="w-3 h-3 text-amber-400" />
                                          <span>Ver factura</span>
                                        </button>
                                      )}
                                      {isPaid && !matchedRentalInvoice && (
                                        <span
                                          title="Mensualidad histórica abonada antes de la activación de la facturación automática mensual; pendiente de regularización documental si procede."
                                          className="text-[10px] font-medium text-slate-400 italic"
                                        >
                                          Histórica (sin factura)
                                        </span>
                                      )}
                                      {!isPaid &&
                                        (new Date(ob.dueDate) <= new Date() ||
                                          ob.status === "vencido") && (
                                          <button
                                            disabled={
                                              payingObligationId === ob.id
                                            }
                                            onClick={() =>
                                              handlePayObligation(ob.id)
                                            }
                                            className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg text-[11px] shadow-xs cursor-pointer inline-flex items-center gap-1"
                                          >
                                            {payingObligationId === ob.id && (
                                              <RefreshCw className="w-3 h-3 animate-spin" />
                                            )}
                                            <span>Pagar</span>
                                          </button>
                                        )}
                                    </td>
                                  </tr>
                                );
                              })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-white border-t border-slate-200 flex items-center justify-between">
              <span className="text-[11px] text-slate-500 font-medium">
                * Las cuotas de alquiler son gastos corrientes pagados por
                adelantado y no figuran como deudas financieras.
              </span>
              <button
                onClick={() => setShowDebtDetailsModal(false)}
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs transition cursor-pointer"
              >
                Cerrar detalle
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PROPERTY AND MACHINERY PAYMENTS BREAKDOWN MODAL */}
      {selectedPropertyForPayments && data && (
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto animate-fade-in">
          <div className="bg-white rounded-3xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
            {/* Modal Header */}
            {(() => {
              const item = selectedPropertyForPayments as any;
              const isMachinery = !!item.title && !item.propertyTitle;
              const itemTitle =
                item.propertyTitle || item.title || "Detalle de elemento";
              const itemSubtitle = isMachinery
                ? `${item.optionTitle || "Línea de producción"} • Instalado en ${item.installationNaveTitle || "Nave industrial"}`
                : `${item.location || "Ubicación no especificada"} • ${item.operation === "compra" ? "Inmueble en propiedad" : "Contrato de arrendamiento"}`;

              return (
                <div className="p-6 bg-slate-900 text-white flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className={`p-2.5 rounded-2xl border ${
                        isMachinery
                          ? "bg-amber-500/20 text-amber-400 border-amber-500/30"
                          : "bg-emerald-500/20 text-emerald-400 border-emerald-500/30"
                      }`}
                    >
                      {isMachinery ? (
                        <Wrench className="w-6 h-6" />
                      ) : (
                        <Building2 className="w-6 h-6" />
                      )}
                    </div>
                    <div>
                      <h2 className="text-lg font-black text-white">
                        {itemTitle}
                      </h2>
                      <p className="text-xs text-slate-400 font-medium">
                        {itemSubtitle}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setSelectedPropertyForPayments(null)}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              );
            })()}

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-5 flex-1 bg-slate-50 text-xs">
              {(() => {
                const item = selectedPropertyForPayments as any;
                const propObs = data.obligations.filter(
                  (o) =>
                    (item.id &&
                      (o.propertyId === item.id ||
                        o.acquisitionId === item.id)) ||
                    (item.propertyId && o.propertyId === item.propertyId) ||
                    (item.propertyTitle &&
                      o.propertyTitle === item.propertyTitle) ||
                    (item.title && o.propertyTitle === item.title) ||
                    (item.optionTitle && o.propertyTitle === item.optionTitle),
                );
                const paidObs = propObs.filter((o) => o.status === "pagado");
                const pendingObs = propObs.filter(
                  (o) => o.status === "pendiente" || o.status === "vencido",
                );

                const totalPaid =
                  paidObs.reduce((acc, o) => acc + o.amount, 0) +
                  (item.paymentMethod === "contado"
                    ? item.totalPrice || item.basePrice || 0
                    : 0);
                const totalPending = pendingObs.reduce(
                  (acc, o) => acc + o.amount,
                  0,
                );

                const isMachinery = !!item.title && !item.propertyTitle;

                return (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                        <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">
                          Importe / Inversión
                        </span>
                        <div className="text-lg font-black text-slate-900">
                          {item.operation === "alquiler"
                            ? `${formatNumber(item.monthlyRent || item.totalPrice || 0)} €/mes`
                            : `${formatNumber(item.totalPrice || item.basePrice || 0)} €`}
                        </div>
                        <span className="text-[10px] text-slate-500 mt-0.5 block">
                          {item.operation === "alquiler"
                            ? "Renta mensual de alquiler"
                            : "Inversión total de adquisición"}
                        </span>
                      </div>

                      <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 text-emerald-900 shadow-2xs">
                        <span className="text-[10px] font-extrabold uppercase text-emerald-700 block mb-1">
                          Pagos realizados
                        </span>
                        <div className="text-lg font-black text-emerald-800">
                          {formatNumber(totalPaid)} €
                        </div>
                        <span className="text-[10px] text-emerald-700 mt-0.5 block">
                          {item.paymentMethod === "contado"
                            ? "100% abonado al contado"
                            : `${paidObs.length} cuota(s) abonadas`}
                        </span>
                      </div>

                      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-amber-900 shadow-2xs">
                        <span className="text-[10px] font-extrabold uppercase text-amber-800 block mb-1">
                          Pagos pendientes
                        </span>
                        <div className="text-lg font-black text-amber-900">
                          {formatNumber(totalPending)} €
                        </div>
                        <span className="text-[10px] text-amber-800 mt-0.5 block">
                          {pendingObs.length} cuota(s) pendientes
                        </span>
                      </div>
                    </div>

                    {/* Installments Table */}
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                      <div className="p-3.5 bg-slate-100 border-b border-slate-200 font-bold text-slate-800 flex justify-between items-center">
                        <span>
                          {isMachinery
                            ? "Historial y plan de pagarés de la maquinaria"
                            : "Historial y plan de pagos del inmueble"}
                        </span>
                        <span className="text-[11px] font-normal text-slate-500">
                          {propObs.length} registros
                        </span>
                      </div>

                      {propObs.length === 0 ? (
                        <div className="p-6 text-center text-slate-500">
                          {item.paymentMethod === "contado"
                            ? "Abonado en su totalidad al contado en la fecha de la transacción."
                            : "No hay cuotas ni pagarés pendientes registrados para este elemento."}
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                                <th className="p-3">Concepto / Nº cuota</th>
                                {item.operation === "alquiler" && (
                                  <th className="p-3">Periodo mensual</th>
                                )}
                                <th className="p-3">Importe (€)</th>
                                <th className="p-3">Vencimiento</th>
                                <th className="p-3">Estado</th>
                                <th className="p-3 text-right">Acción</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-medium text-xs">
                              {propObs.map((ob) => {
                                const isPaid = ob.status === "pagado";
                                const isOverdue = ob.status === "vencido";
                                const isRentObligation = ob.type === "cuota_alquiler" || item.operation === "alquiler";
                                const matchedRentalInvoice = isRentObligation
                                  ? (rentalInvoiceByObligationId.get(ob.id) ||
                                      ob.rentalInvoice)
                                  : undefined;
                                const periodInfo = isRentObligation
                                  ? computeRentalInstallmentPeriod(
                                      ob.dueDate,
                                      item.purchaseDate,
                                      ob.installmentNumber,
                                    )
                                  : null;

                                return (
                                  <tr
                                    key={ob.id}
                                    className="hover:bg-slate-50/80 transition"
                                  >
                                    <td className="p-3">
                                      <span className="font-bold text-slate-800 block">
                                        {ob.type === "cuota_alquiler"
                                          ? "Renta de alquiler"
                                          : ob.type === "pagare"
                                            ? "Pagaré"
                                            : "Letra de cambio"}
                                      </span>
                                      <span className="text-[10px] text-slate-400">
                                        Cuota {ob.installmentNumber || 1} de{" "}
                                        {ob.totalInstallments || 1}
                                      </span>
                                    </td>
                                    {item.operation === "alquiler" && (
                                      <td className="p-3">
                                        <span className="font-semibold text-indigo-900 block">
                                          {matchedRentalInvoice?.periodLabel || periodInfo?.periodLabel}
                                        </span>
                                        <span className="text-[10px] text-slate-400 font-mono block">
                                          {periodInfo?.periodRangeLabel}
                                        </span>
                                      </td>
                                    )}
                                    <td className="p-3 font-bold text-slate-900 font-mono">
                                      {formatNumber(ob.amount)} €
                                    </td>
                                    <td className="p-3 text-slate-600 font-mono">
                                      {new Date(ob.dueDate).toLocaleDateString(
                                        "es-ES",
                                      )}
                                    </td>
                                    <td className="p-3">
                                      {isPaid ? (
                                        <div className="space-y-0.5">
                                          <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-100 px-2.5 py-0.5 rounded-full text-[10px] font-bold">
                                            <CheckCircle2 className="w-3 h-3" />
                                            <span>Pagado</span>
                                          </span>
                                          {ob.paidDate && (
                                            <span className="block text-[10px] text-slate-500">
                                              Abonado el{" "}
                                              {new Date(
                                                ob.paidDate,
                                              ).toLocaleDateString("es-ES")}
                                            </span>
                                          )}
                                          {matchedRentalInvoice && (
                                            <span className="block font-mono text-[10px] text-indigo-700 font-semibold">
                                              {matchedRentalInvoice.invoiceNumber}
                                            </span>
                                          )}
                                        </div>
                                      ) : isOverdue ? (
                                        <span className="inline-flex items-center gap-1 text-rose-800 bg-rose-100 px-2.5 py-0.5 rounded-full text-[10px] font-bold">
                                          <AlertTriangle className="w-3 h-3" />
                                          <span>Vencido</span>
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-full text-[10px] font-bold">
                                          <Clock className="w-3 h-3" />
                                          <span>Pendiente</span>
                                        </span>
                                      )}
                                    </td>
                                    <td className="p-3 text-right space-x-2">
                                      {isPaid &&
                                        isRentObligation &&
                                        matchedRentalInvoice && (
                                          <button
                                            onClick={() =>
                                              setActiveDocumentModal({
                                                type: "rental_installment_invoice",
                                                rentalInvoice: matchedRentalInvoice,
                                                acquisition: item,
                                                obligation: ob,
                                              })
                                            }
                                            className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg text-[11px] transition shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                                          >
                                            <Receipt className="w-3.5 h-3.5 text-amber-400" />
                                            <span>Ver factura</span>
                                          </button>
                                        )}
                                      {isPaid &&
                                        isRentObligation &&
                                        !matchedRentalInvoice && (
                                          <span
                                            title="Mensualidad abonada históricamente sin factura generada; pendiente de posible regularización documental en una fase específica."
                                            className="inline-block px-2.5 py-1 rounded-lg bg-slate-100 text-slate-500 text-[10px] font-medium border border-slate-200"
                                          >
                                            Histórica (sin factura)
                                          </span>
                                        )}
                                      {!isPaid &&
                                        (new Date(ob.dueDate) <= new Date() ||
                                          ob.status === "vencido") && (
                                          <button
                                            disabled={
                                              payingObligationId === ob.id
                                            }
                                            onClick={() =>
                                              handlePayObligation(ob.id)
                                            }
                                            className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg text-[11px] transition shadow-xs cursor-pointer disabled:opacity-50 inline-flex items-center gap-1"
                                          >
                                            {payingObligationId === ob.id && (
                                              <RefreshCw className="w-3 h-3 animate-spin" />
                                            )}
                                            <span>Pagar</span>
                                          </button>
                                        )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-white border-t border-slate-200 text-right">
              <button
                onClick={() => setSelectedPropertyForPayments(null)}
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs transition cursor-pointer"
              >
                Cerrar detalle de pagos
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LOAN AMORTIZATION SCHEDULE MODAL */}
      {selectedLoanForTable && (
        <LoanAmortizationTable
          loan={selectedLoanForTable}
          sessionToken={currentUser.sessionToken}
          onClose={() => setSelectedLoanForTable(null)}
        />
      )}

      {/* DOCUMENT VIEWER MODAL */}
      {activeDocumentModal && (
        <DocumentViewerModal
          data={activeDocumentModal}
          onClose={() => setActiveDocumentModal(null)}
        />
      )}

      {/* EMPLOYEE DISMISSAL & FINIQUITO CONFIRMATION MODAL */}
      {dismissModalEmployee && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
            {/* Modal Header */}
            <div className="bg-slate-900 text-white p-5 flex items-center justify-between shrink-0">
              <div className="flex items-center space-x-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center">
                  <UserMinus className="w-5 h-5 text-rose-400" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-white">
                    Tramitación de Despido y Liquidación de Finiquito
                  </h3>
                  <p className="text-xs text-slate-400">
                    Cálculo oficial de haberes, compensación de vacaciones y liquidación económica
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!dismissModalSubmitting) {
                    setDismissModalEmployee(null);
                    setDismissFiniquitoPreview(null);
                    setDismissModalError(null);
                  }
                }}
                disabled={dismissModalSubmitting}
                className="text-slate-400 hover:text-white p-2 rounded-xl hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-6 overflow-y-auto space-y-5 text-xs text-slate-700">
              {/* Employee Summary Card */}
              <div className="flex items-center gap-4 p-4 bg-slate-50 border border-slate-200 rounded-2xl">
                <img
                  src={dismissModalEmployee.avatarUrl}
                  alt={dismissModalEmployee.employeeName}
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-2xl object-cover border border-slate-300 shrink-0"
                  onError={(e) => {
                    const target = e.currentTarget as HTMLImageElement;
                    if (target.src !== SVG_FALLBACK) target.src = SVG_FALLBACK;
                  }}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h4 className="font-bold text-sm text-slate-900 truncate">
                      {dismissModalEmployee.employeeName}
                    </h4>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                      {dismissModalEmployee.role || "Operario"}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-2 text-[11px] text-slate-600">
                    <div>
                      <span className="text-slate-400 block text-[10px]">Fecha de alta:</span>
                      <strong className="font-mono text-slate-800">
                        {dismissModalEmployee.hireDate ? dismissModalEmployee.hireDate.split("T")[0] : "No registrada"}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Salario pactado (mes):</span>
                      <strong className="font-mono text-slate-800">
                        {formatNumber(dismissModalEmployee.grossSalaryMonthly || 0)} €
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Régimen de cobro:</span>
                      <span className="font-semibold text-slate-800">12 mensualidades</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Loading State */}
              {dismissModalLoading && (
                <div className="py-12 text-center space-y-3">
                  <RefreshCw className="w-8 h-8 text-blue-600 animate-spin mx-auto" />
                  <p className="text-xs font-semibold text-slate-600">
                    Calculando desglose de conceptos contractuales y vacaciones...
                  </p>
                </div>
              )}

              {/* Error Alert Box */}
              {dismissModalError && (
                <div className="p-4 bg-rose-50 border border-rose-300 rounded-2xl text-rose-900 flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-bold">No se puede completar el cálculo o tramitación:</div>
                    <p className="text-[11px] leading-relaxed">{dismissModalError}</p>
                  </div>
                </div>
              )}

              {/* Calculation Breakdown */}
              {dismissFiniquitoPreview && !dismissModalLoading && (() => {
                const sal = dismissFiniquitoPreview.salaryProportional;
                const vac = dismissFiniquitoPreview.vacation;
                const companyBal = Number(data?.company?.balance || 0);
                const hasSufficientFunds = companyBal >= dismissFiniquitoPreview.totalFiniquito;

                return (
                  <div className="space-y-4">
                    <div className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2 flex items-center justify-between">
                      <span>Desglose de partidas del finiquito</span>
                      <span className="text-[10px] font-normal text-slate-500 font-mono">
                        Fecha de baja: {dismissFiniquitoPreview.dismissalDate.split("T")[0]}
                      </span>
                    </div>

                    {/* Partida 1: Salario proporcional pendiente */}
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
                      <div className="flex justify-between items-start">
                        <div>
                          <div className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                            <Calendar className="w-4 h-4 text-blue-600" />
                            <span>1. Salario proporcional pendiente</span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Días trabajados desde el día 1 del mes (o fecha de alta) hasta el día del despido: <strong>{sal.startDate}</strong> al <strong>{sal.endDate}</strong> ({sal.daysWorked} de {sal.daysInMonth} días).
                          </p>
                        </div>
                        <div className="font-mono font-bold text-sm text-slate-900">
                          {formatNumber(sal.amount)} €
                        </div>
                      </div>

                      {sal.alreadyPaidInPayroll ? (
                        <div className="p-2 bg-blue-50 border border-blue-200 rounded-xl text-[11px] text-blue-900 flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                          <span>La nómina de este mes ya fue abonada previamente al trabajador. No se duplica importe en el finiquito.</span>
                        </div>
                      ) : (
                        <div className="flex justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200/60 font-mono">
                          <span>Base diaria: {formatNumber(sal.dailyWage)} €/día</span>
                          <span>{sal.daysWorked} días × {formatNumber(sal.dailyWage)} € = {formatNumber(sal.amount)} €</span>
                        </div>
                      )}
                    </div>

                    {/* Partida 2: Vacaciones no disfrutadas */}
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
                      <div className="flex justify-between items-start">
                        <div>
                          <div className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                            <Clock className="w-4 h-4 text-purple-600" />
                            <span>2. Vacaciones no disfrutadas</span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Devengadas en el año natural ({vac.accrualStartDate} al {vac.accrualEndDate}) a razón de 30 días/año ({vac.daysWorkedInYear} días computados).
                          </p>
                        </div>
                        <div className="font-mono font-bold text-sm text-slate-900">
                          {formatNumber(vac.amount)} €
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 p-2.5 bg-white rounded-xl border border-slate-200 text-center text-[11px] font-mono">
                        <div>
                          <span className="text-[10px] text-slate-400 block font-sans">Devengadas</span>
                          <strong className="text-slate-800">{vac.daysAccrued} d.</strong>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block font-sans">Disfrutadas</span>
                          <strong className="text-slate-800">{vac.daysTaken} d.</strong>
                        </div>
                        <div>
                          <span className="text-[10px] text-purple-700 block font-sans font-bold">Pendientes de pago</span>
                          <strong className="text-purple-900">{vac.daysPending} d.</strong>
                        </div>
                      </div>

                      <div className="flex justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200/60 font-mono">
                        <span>Retribución diaria (12 pagas): {formatNumber(vac.dailyWage)} €/día</span>
                        <span>{vac.daysPending} d. × {formatNumber(vac.dailyWage)} € = {formatNumber(vac.amount)} €</span>
                      </div>
                    </div>

                    {/* Partida 3: Otros conceptos */}
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl flex justify-between items-center text-[11px]">
                      <div>
                        <span className="font-bold text-slate-800">3. Otros conceptos salariales pendientes</span>
                        <span className="text-slate-500 block text-[10px]">Sin otros conceptos salariales devengados contemplados en el simulador</span>
                      </div>
                      <span className="font-mono font-bold text-slate-700">0,00 €</span>
                    </div>

                    {/* Partida 4: Indemnización por despido */}
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl flex justify-between items-center text-[11px]">
                      <div>
                        <span className="font-bold text-slate-800">4. Indemnización por extinción / despido</span>
                        <span className="text-slate-500 block text-[10px]">Diferenciada del finiquito; sin regla de indemnización aplicable en la simulación</span>
                      </div>
                      <span className="font-mono font-bold text-slate-700">0,00 €</span>
                    </div>

                    {/* Total Liquidación Box */}
                    <div className="p-4 bg-emerald-50 border-2 border-emerald-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 font-mono">
                      <div>
                        <span className="text-xs font-sans font-bold text-emerald-950 uppercase block">
                          Total líquido a pagar al empleado:
                        </span>
                        <span className="text-[11px] text-emerald-800 font-sans">
                          Adeudo automático bajo el concepto:
                        </span>
                        <div className="text-[11px] font-semibold text-emerald-950 mt-0.5">
                          «Finiquito por despido — {dismissModalEmployee.employeeName}»
                        </div>
                      </div>
                      <div className="text-2xl font-black text-emerald-900 bg-white border border-emerald-400 px-4 py-2 rounded-xl shadow-xs self-start sm:self-auto">
                        {formatNumber(dismissFiniquitoPreview.totalFiniquito)} €
                      </div>
                    </div>

                    {/* Saldo y Verificación de Tesorería */}
                    <div className={`p-3.5 rounded-2xl border flex items-center justify-between text-xs ${
                      hasSufficientFunds ? 'bg-slate-50 border-slate-200' : 'bg-rose-50 border-rose-300 text-rose-900'
                    }`}>
                      <div>
                        <span className="text-slate-500 block text-[11px]">Saldo bancario disponible de la empresa:</span>
                        <strong className="font-mono text-sm text-slate-900">{formatNumber(companyBal)} €</strong>
                      </div>
                      {!hasSufficientFunds && (
                        <div className="text-right text-rose-700 font-bold text-[11px] max-w-xs">
                          ⚠️ Saldo insuficiente en la cuenta de la empresa para abonar el finiquito ({formatNumber(dismissFiniquitoPreview.totalFiniquito)} €).
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setDismissModalEmployee(null);
                  setDismissFiniquitoPreview(null);
                  setDismissModalError(null);
                }}
                disabled={dismissModalSubmitting}
                className="px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDismissal}
                disabled={
                  dismissModalLoading ||
                  dismissModalSubmitting ||
                  !dismissFiniquitoPreview ||
                  Boolean(dismissModalError) ||
                  (dismissFiniquitoPreview && Number(data?.company?.balance || 0) < dismissFiniquitoPreview.totalFiniquito)
                }
                className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 disabled:bg-rose-300 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer flex items-center gap-2"
              >
                {dismissModalSubmitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-white" />
                    <span>Abonando finiquito y tramitando baja...</span>
                  </>
                ) : (
                  <>
                    <UserMinus className="w-4 h-4 text-white" />
                    <span>Confirmar despido y abonar finiquito</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* NAVE FLOOR PLAN MODAL */}
      {selectedNaveForFloorPlan && (
        <NaveFloorPlanViewer
          acquisition={selectedNaveForFloorPlan}
          studentMachinery={(data.machineryAcquisitions || []).filter((m) => {
            const naveIdStr = String(selectedNaveForFloorPlan.id);
            const propIdStr = String(selectedNaveForFloorPlan.propertyId || "");
            const naveTitleLower = (
              selectedNaveForFloorPlan.propertyTitle || ""
            )
              .toLowerCase()
              .trim();

            const instId = String(
              m.installedAtNaveId ||
                m.installationNaveId ||
                m.installedNaveId ||
                "",
            );
            const instTitle = (
              m.installationNaveTitle ||
              m.installedAtNaveTitle ||
              m.installedNaveTitle ||
              ""
            )
              .toLowerCase()
              .trim();

            return (
              (instId && (instId === naveIdStr || instId === propIdStr)) ||
              (instTitle && naveTitleLower && instTitle === naveTitleLower)
            );
          })}
          existingFloorPlan={naveFloorPlans.find(
            (fp) =>
              (fp.propertyId &&
                (String(fp.propertyId) ===
                  String(selectedNaveForFloorPlan.propertyId) ||
                  String(fp.propertyId) ===
                    String(selectedNaveForFloorPlan.id))) ||
              (fp.acquisitionId &&
                String(fp.acquisitionId) ===
                  String(selectedNaveForFloorPlan.id)) ||
              (fp.propertyTitle &&
                selectedNaveForFloorPlan.propertyTitle &&
                fp.propertyTitle.toLowerCase().trim() ===
                  selectedNaveForFloorPlan.propertyTitle.toLowerCase().trim()),
          )}
          onSave={handleSaveFloorPlan}
          onClose={() => setSelectedNaveForFloorPlan(null)}
        />
      )}

      {/* MACHINERY STATUS EXPLANATION MODAL */}
      {showMachineryInfoModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
                  <Info className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Estados de la maquinaria
                  </h3>
                  <p className="text-xs text-slate-500">
                    Requisitos para la producción industrial
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowMachineryInfoModal(false)}
                className="p-1.5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs text-slate-600">
              <div className="p-3.5 bg-amber-50 rounded-2xl border border-amber-200 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-amber-100 text-amber-800 border border-amber-300">
                    En Montaje / Pausado
                  </span>
                </div>
                <p className="text-slate-700 leading-relaxed mt-1">
                  Tras adquirir la maquinaria, requiere{" "}
                  <strong>8 horas de montaje</strong>. Es imprescindible contar
                  con un <strong>contrato eléctrico activo</strong> para que el
                  periodo de montaje transcurra.
                </p>
              </div>

              <div className="p-3.5 bg-slate-100 rounded-2xl border border-slate-200 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-slate-200 text-slate-800 border border-slate-300">
                    Operativa - Apagada
                  </span>
                </div>
                <p className="text-slate-700 leading-relaxed mt-1">
                  La maquinaria se especifica como <strong>operativa-apagada</strong> en los turnos en los que no se encuentre produciendo o no se cumplan los requisitos operacionales:
                </p>
                <ul className="list-disc pl-4 space-y-1 text-slate-600 mt-1">
                  <li>
                    <strong>Operarios:</strong> Mínimo 2 operarios asignados a la máquina por turno.
                  </li>
                  <li>
                    <strong>Carretilla elevadora:</strong> Tener en propiedad al menos 1 carretilla elevadora contrapesada en la nave.
                  </li>
                  <li>
                    <strong>Materias primas y Electricidad:</strong> Disponer de insumos de fabricación y contrato eléctrico activo.
                  </li>
                </ul>
              </div>

              <div className="p-3.5 bg-emerald-50 rounded-2xl border border-emerald-200 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-emerald-100 text-emerald-800 border border-emerald-300">
                    Operativa - Encendida
                  </span>
                </div>
                <p className="text-slate-700 leading-relaxed mt-1">
                  La maquinaria se especifica como <strong>operativa-encendida</strong> únicamente en los turnos que se encuentran produciendo (con al menos 2 operarios asignados, carretilla elevadora, contrato eléctrico activo y materias primas suficientes).
                </p>
              </div>
            </div>

            <div className="pt-2 flex justify-end border-t border-slate-100">
              <button
                onClick={() => setShowMachineryInfoModal(false)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs transition cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MACHINERY RELOCATION MODAL */}
      {relocateModalMachinery && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-200 space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold">
                  <Truck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Trasladar maquinaria
                  </h3>
                  <p className="text-xs text-slate-500">
                    {relocateModalMachinery.lineTitle ||
                      relocateModalMachinery.title}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setRelocateModalMachinery(null)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs text-slate-700">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-1">
                <p>
                  Ubicación actual:{" "}
                  <strong>
                    {relocateModalMachinery.installationNaveTitle ||
                      relocateModalMachinery.installedAtNaveTitle ||
                      relocateModalMachinery.installedNaveTitle ||
                      "Nave industrial de origen"}
                  </strong>
                </p>
                <p className="text-[11px] text-slate-500">
                  Capacidad:{" "}
                  {relocateModalMachinery.productionCapacityUnitsPerHour || 360}{" "}
                  unid / hora
                </p>
              </div>

              {relocateError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-2 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{relocateError}</span>
                </div>
              )}

              {relocateSuccess && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl flex items-center gap-2 text-xs">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span>{relocateSuccess}</span>
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Selecciona la nave industrial de destino:
                </label>
                <select
                  value={targetRelocateNaveId}
                  onChange={(e) => {
                    setTargetRelocateNaveId(e.target.value);
                    setRelocateError(null);
                  }}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-xs text-slate-900 font-medium focus:outline-none focus:border-indigo-500"
                >
                  <option value="">-- Selecciona una nave industrial --</option>
                  {(data.acquisitions || [])
                    .filter(
                      (a) =>
                        a.propertyType === "nave_industrial" ||
                        a.propertyType === "nave",
                    )
                    .map((nave) => {
                      const hasElectricity = electricityContracts.some(
                        (e) =>
                          e.status === "active" &&
                          (String(e.propertyId) === String(nave.propertyId) ||
                            String(e.propertyId) === String(nave.id) ||
                            (e.propertyTitle &&
                              nave.propertyTitle &&
                              e.propertyTitle.toLowerCase().trim() ===
                                nave.propertyTitle.toLowerCase().trim())),
                      );

                      const isCurrent =
                        String(nave.id) ===
                          String(relocateModalMachinery.installedAtNaveId) ||
                        String(nave.propertyId) ===
                          String(relocateModalMachinery.installedAtNaveId) ||
                        (nave.propertyTitle &&
                          relocateModalMachinery.installationNaveTitle &&
                          nave.propertyTitle.toLowerCase().trim() ===
                            relocateModalMachinery.installationNaveTitle
                              .toLowerCase()
                              .trim());

                      return (
                        <option
                          key={nave.id}
                          value={nave.id}
                          disabled={isCurrent}
                        >
                          {nave.propertyTitle} ({nave.surfaceM2} m²) -{" "}
                          {isCurrent
                            ? "Ubicación actual"
                            : hasElectricity
                              ? "⚡ Luz contratada"
                              : "⚠️ Sin luz contratada"}
                        </option>
                      );
                    })}
                </select>
              </div>

              {/* Electricity status indicator for chosen target nave */}
              {targetRelocateNaveId &&
                (() => {
                  const selectedNave = (data.acquisitions || []).find(
                    (a) => String(a.id) === String(targetRelocateNaveId),
                  );
                  if (!selectedNave) return null;

                  const hasElectricity = electricityContracts.some(
                    (e) =>
                      e.status === "active" &&
                      (String(e.propertyId) ===
                        String(selectedNave.propertyId) ||
                        String(e.propertyId) === String(selectedNave.id) ||
                        (e.propertyTitle &&
                          selectedNave.propertyTitle &&
                          e.propertyTitle.toLowerCase().trim() ===
                            selectedNave.propertyTitle.toLowerCase().trim())),
                  );

                  if (!hasElectricity) {
                    return (
                      <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-[11px] space-y-1">
                        <div className="font-bold flex items-center gap-1.5 text-amber-800">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>Requisito incumplido: sin luz contratada</span>
                        </div>
                        <p>
                          Para poder trasladar maquinaria a{" "}
                          <strong>{selectedNave.propertyTitle}</strong>, debes
                          contratar primero la potencia eléctrica en el apartado
                          de Energía.
                        </p>
                      </div>
                    );
                  }

                  return (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-[11px] flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>
                        Nave apta: Luz contratada activa en{" "}
                        <strong>{selectedNave.propertyTitle}</strong>.
                      </span>
                    </div>
                  );
                })()}

              {/* Cost breakdown for chosen target nave */}
              {targetRelocateNaveId &&
                (() => {
                  const selectedNave = (data.acquisitions || []).find(
                    (a) => String(a.id) === String(targetRelocateNaveId),
                  );
                  if (!selectedNave) return null;

                  const sourceTitle =
                    relocateModalMachinery.installationNaveTitle ||
                    relocateModalMachinery.installedAtNaveTitle ||
                    "";
                  const targetTitle = selectedNave.propertyTitle || "";
                  let distanceKm = 15;
                  if (sourceTitle && targetTitle) {
                    const hash = Math.abs(
                      (sourceTitle.length * 7 + targetTitle.length * 13) % 45,
                    );
                    distanceKm = 10 + hash;
                  }
                  const disassemblyFee = 1500;
                  const transportFee = Math.round(distanceKm * 28 + 350);
                  const reassemblyFee = 1800;
                  const subtotal =
                    disassemblyFee + transportFee + reassemblyFee;
                  const ivaAmount = Math.round(subtotal * 0.21 * 100) / 100;
                  const totalCost =
                    Math.round((subtotal + ivaAmount) * 100) / 100;

                  const currentBalance =
                    currentUser.balance ??
                    data.company?.balance ??
                    data.summary?.bankBalance ??
                    data.balance ??
                    0;
                  const canAfford = currentBalance >= totalCost;

                  return (
                    <div className="p-3.5 bg-slate-50 border border-slate-300 rounded-2xl space-y-2">
                      <span className="font-extrabold text-[11px] uppercase tracking-wider text-slate-800 block">
                        Presupuesto oficial del traslado ({distanceKm} km)
                      </span>
                      <div className="space-y-1 text-[11px] font-mono text-slate-700">
                        <div className="flex justify-between">
                          <span>Desmontaje técnico:</span>
                          <span>{formatNumber(disassemblyFee)} €</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Transporte góndola ({distanceKm} km):</span>
                          <span>{formatNumber(transportFee)} €</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Remontaje y nivelación:</span>
                          <span>{formatNumber(reassemblyFee)} €</span>
                        </div>
                        <div className="flex justify-between text-slate-500 pt-1 border-t border-slate-200">
                          <span>Subtotal:</span>
                          <span>{formatNumber(subtotal)} €</span>
                        </div>
                        <div className="flex justify-between text-slate-500">
                          <span>IVA (21%):</span>
                          <span>+{formatNumber(ivaAmount)} €</span>
                        </div>
                        <div className="flex justify-between font-bold text-xs text-indigo-900 pt-1 border-t border-slate-300">
                          <span>Total factura a pagar:</span>
                          <span>{formatNumber(totalCost)} €</span>
                        </div>
                      </div>

                      {!canAfford && (
                        <div className="p-2 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-[10px] font-bold flex items-center gap-1.5 mt-2">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                          <span>
                            Saldo insuficiente en cuenta (
                            {formatNumber(currentBalance)} €). Necesitas{" "}
                            {formatNumber(totalCost)} €.
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()}

              <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-2xl text-[11px] text-blue-900 space-y-1">
                <span className="font-bold block">Normativa de traslado:</span>
                <p>
                  • <strong>Desmontaje:</strong> 4 horas reales en la nave de
                  origen.
                </p>
                <p>
                  • <strong>Remontaje:</strong> 4 horas reales en la nave de
                  destino.
                </p>
                <p>
                  • <strong>Total:</strong> 8 horas reales de inactividad
                  durante la mudanza.
                </p>
              </div>
            </div>

            <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setRelocateModalMachinery(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!targetRelocateNaveId || isRelocatingSubmitting}
                onClick={handleConfirmRelocation}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
              >
                {isRelocatingSubmitting && (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>Iniciar traslado</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inventory Stock Transfer Modal */}
      {isTransferModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 max-w-lg w-full my-auto max-h-[90vh] flex flex-col rounded-2xl shadow-2xl animate-in fade-in zoom-in-95 text-slate-900 overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 p-5 pb-4 shrink-0 bg-white">
              <div className="flex items-center gap-2">
                <Truck className="w-5 h-5 text-indigo-600" />
                <h3 className="text-lg font-bold text-slate-900">
                  {transferMode === 'nave'
                    ? 'Traslado de existencias entre mis almacenes / naves'
                    : 'Envío de existencias a otro alumno'}
                </h3>
              </div>
              <button
                onClick={handleCloseTransferModal}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Modal Content */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1 overscroll-contain text-xs" style={{ maxHeight: 'calc(90vh - 135px)' }}>
              {/* Selector Mode Tabs */}
              <div className="flex bg-slate-100 p-1 rounded-xl gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setTransferMode('alumno');
                    fetchStudentsList();
                  }}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition ${
                    transferMode === 'alumno'
                      ? 'bg-white text-indigo-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  A otro alumno / empresa
                </button>
                <button
                  type="button"
                  onClick={() => setTransferMode('nave')}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition ${
                    transferMode === 'nave'
                      ? 'bg-white text-indigo-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Entre mis propios almacenes
                </button>
              </div>

              {transferError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{transferError}</span>
                </div>
              )}

              {transferSuccess && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{transferSuccess}</span>
                </div>
              )}

              {transferMode === 'alumno' ? (
                /* Select Recipient via Search Input & Autocomplete */
                <div className="relative">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-bold text-slate-700">
                      Alumno / empresa destinatario
                    </label>
                    {!selectedRecipient && (
                      <button
                        type="button"
                        onClick={() => fetchStudentsList(true)}
                        disabled={isLoadingStudentsList}
                        className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 disabled:opacity-50 cursor-pointer"
                      >
                        {isLoadingStudentsList ? "Actualizando..." : "Actualizar lista"}
                      </button>
                    )}
                  </div>
                  {selectedRecipient ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between p-3 bg-indigo-50 border border-indigo-200 rounded-xl">
                        <div>
                          <span className="font-bold text-indigo-950 text-xs block">
                            {selectedRecipient.name}
                          </span>
                          <span className="text-[11px] text-indigo-700 block">
                            Nivel {selectedRecipient.level} • @
                            {selectedRecipient.username}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRecipient(null);
                            setTransferRecipientId("");
                            setTransferDestinationNaveId("");
                            setRecipientSearch("");
                            setShowRecipientDropdown(true);
                          }}
                          className="px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-100 hover:bg-indigo-200 rounded-lg transition"
                        >
                          Cambiar
                        </button>
                      </div>

                      {selectedRecipient.warehouses && selectedRecipient.warehouses.length > 0 && (
                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
                          <label className="block text-xs font-bold text-slate-700 flex items-center justify-between">
                            <span>Inmueble / almacén de destino:</span>
                            {selectedRecipient.warehouses.length > 1 && (
                              <span className="text-[10px] text-amber-700 font-bold bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                                ⚠️ {selectedRecipient.warehouses.length} almacenes disponibles
                              </span>
                            )}
                          </label>
                          <select
                            value={transferDestinationNaveId}
                            onChange={(e) => setTransferDestinationNaveId(e.target.value)}
                            className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            {selectedRecipient.warehouses.map((w: any) => (
                              <option key={w.id} value={w.id}>
                                {w.title} ({w.address}) {w.hasForklift !== undefined ? (w.hasForklift ? '— 🚜 [Carretilla OK]' : '— ⚠️ [Falta carretilla]') : ''}
                              </option>
                            ))}
                          </select>
                          {(() => {
                            const selectedWh: any = selectedRecipient.warehouses.find((w: any) => String(w.id) === String(transferDestinationNaveId)) || selectedRecipient.warehouses[0];
                            if (selectedWh && selectedWh.hasForklift === false) {
                              return (
                                <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-medium flex items-center gap-1.5 mt-1">
                                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                                  <span>⚠️ El alumno destinatario no tiene asignada una carretilla elevadora a este almacén.</span>
                                </div>
                              );
                            }
                            return null;
                          })()}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div>
                      <input
                        type="text"
                        placeholder="Escribe el nombre o usuario del alumno destinatario (ej: Cliente 12)..."
                        value={recipientSearch}
                        onChange={(e) => {
                          setRecipientSearch(e.target.value);
                          setShowRecipientDropdown(true);
                        }}
                        onFocus={() => setShowRecipientDropdown(true)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-medium text-slate-900 focus:outline-none focus:border-indigo-600"
                      />
                      {showRecipientDropdown &&
                        (recipientSearch.trim().length > 0 || isLoadingStudentsList || studentsListError) && (
                          <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-48 overflow-y-auto divide-y divide-slate-100 text-xs">
                            {(() => {
                              if (isLoadingStudentsList) {
                                return (
                                  <div className="p-3 text-slate-500 text-center animate-pulse">
                                    Cargando alumnos disponibles...
                                  </div>
                                );
                              }

                              if (studentsListError) {
                                return (
                                  <div className="p-3 text-center space-y-2">
                                    <p className="text-rose-600 font-medium">{studentsListError}</p>
                                    <button
                                      type="button"
                                      onClick={() => fetchStudentsList(true)}
                                      className="px-3 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold transition cursor-pointer"
                                    >
                                      Reintentar
                                    </button>
                                  </div>
                                );
                              }

                              if (studentsList.length === 0) {
                                return (
                                  <div className="p-3 text-slate-400 italic text-center">
                                    No hay otros alumnos disponibles para recibir existencias.
                                  </div>
                                );
                              }

                              const query = recipientSearch.toLowerCase().trim();
                              const matches = studentsList.filter((st) => {
                                const name = (st.name || "").toLowerCase();
                                const username = (st.username || "").toLowerCase();
                                return name.includes(query) || username.includes(query);
                              });

                              if (matches.length === 0) {
                                return (
                                  <div className="p-3 text-slate-400 italic text-center">
                                    No se encontró ningún alumno con "
                                    {recipientSearch}"
                                  </div>
                                );
                              }

                              return matches.map((st) => (
                                <button
                                  key={st.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedRecipient(st);
                                    setTransferRecipientId(st.id);
                                    if (st.warehouses && st.warehouses.length > 0) {
                                      setTransferDestinationNaveId(st.warehouses[0].id);
                                    } else {
                                      setTransferDestinationNaveId('');
                                    }
                                    setRecipientSearch(
                                      `${st.name} (@${st.username})`,
                                    );
                                    setShowRecipientDropdown(false);
                                  }}
                                  className="w-full text-left p-3 hover:bg-indigo-50 transition flex items-center justify-between group"
                                >
                                  <div>
                                    <span className="font-bold text-slate-900 group-hover:text-indigo-900 block">
                                      {st.name}
                                    </span>
                                    <span className="text-[11px] text-slate-500 block">
                                      @{st.username}
                                    </span>
                                  </div>
                                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold border border-slate-200">
                                    Nivel {st.level}
                                  </span>
                                </button>
                              ));
                            })()}
                          </div>
                        )}
                    </div>
                  )}

                  {/* Sender Origin Warehouse Selection for Student Transfer */}
                  {(() => {
                    const userNaves = (data?.acquisitions || []).filter(a =>
                      ['nave_industrial', 'almacen', 'almacen_logistico', 'industrial'].includes((a.propertyType || a.type || '').toLowerCase()) ||
                      (a.propertyTitle || a.title || '').toLowerCase().includes('nave') ||
                      (a.propertyTitle || a.title || '').toLowerCase().includes('almacén') ||
                      (a.propertyTitle || a.title || '').toLowerCase().includes('almacen')
                    );

                    if (userNaves.length === 0) return null;

                    const checkNaveHasForklift = (n: any) => {
                      if (!vehiclesLoaded) return true;
                      const naveIdStr = String(n.id || n.propertyId);
                      return modularVehicles.some(
                        (v) =>
                          v.vehicleType === 'carretilla_elevadora' &&
                          (String(v.assignedPropertyId) === naveIdStr ||
                            (userNaves.length === 1 && (v.assignedWarehouseIndex !== undefined && v.assignedWarehouseIndex !== null)))
                      );
                    };

                    const selectedOriginNave = userNaves.find((n) => getNaveId(n) === String(fromNaveId).trim()) || userNaves[0];
                    const originHasForklift = selectedOriginNave ? checkNaveHasForklift(selectedOriginNave) : true;

                    return (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between">
                          <label className="block font-bold text-slate-700 text-xs">
                            Nave / almacén de origen (desde donde envías)
                          </label>
                          {userNaves.length > 1 && (
                            <span className="text-[10px] text-indigo-700 font-bold bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded">
                              {userNaves.length} almacenes propios
                            </span>
                          )}
                        </div>
                        <select
                          value={String(fromNaveId).trim()}
                          onChange={(e) => handleFromNaveChange(e.target.value, userNaves)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-indigo-600"
                        >
                          {userNaves.map((n) => {
                            const naveKey = getNaveId(n);
                            const hasF = checkNaveHasForklift(n);
                            const statusSuffix = !vehiclesLoaded
                              ? (vehiclesError ? '— ⚠️ [Error al comprobar flota]' : '— ⏳ [Comprobando carretilla...]')
                              : (hasF ? '— 🚜 [Carretilla OK]' : '— ⚠️ [Falta carretilla]');
                            return (
                              <option key={naveKey} value={naveKey}>
                                {n.propertyTitle || n.title || `Nave ${naveKey}`} ({n.location || 'Polígono'}) {statusSuffix}
                              </option>
                            );
                          })}
                        </select>
                        {!vehiclesLoaded && vehiclesError && (
                          <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-medium flex items-center justify-between gap-2">
                            <span>No se pudo comprobar tu flota de carretillas: {vehiclesError}</span>
                            <button
                              type="button"
                              onClick={handleRetryVehicles}
                              className="font-bold text-indigo-700 hover:underline shrink-0 cursor-pointer"
                            >
                              Reintentar
                            </button>
                          </div>
                        )}
                        {vehiclesLoaded && !originHasForklift && selectedOriginNave && (
                          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                            <span>
                              ⚠️ Tu almacén de origen no tiene asignada ninguna carretilla elevadora contrapesada. Asigna una carretilla a esta nave desde la gestión de flotas / concesionario para poder cargar y expedir mercancías.
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              ) : (
                /* Select Source and Destination Naves */
                (() => {
                  const userNaves = (data?.acquisitions || []).filter(a =>
                    ['nave_industrial', 'almacen', 'almacen_logistico', 'industrial'].includes((a.propertyType || a.type || '').toLowerCase()) ||
                    (a.propertyTitle || a.title || '').toLowerCase().includes('nave') ||
                    (a.propertyTitle || a.title || '').toLowerCase().includes('almacén') ||
                    (a.propertyTitle || a.title || '').toLowerCase().includes('almacen')
                  );

                  if (userNaves.length < 2) {
                    return (
                      <div className="p-3.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-xs space-y-1">
                        <span className="font-bold block flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          Se requieren al menos dos almacenes o naves
                        </span>
                        <p className="text-[11px] text-amber-800">
                          Para trasladar materias primas o productos entre tus propios almacenes necesitas disponer de al menos dos naves industriales o almacenes logísticos.
                        </p>
                      </div>
                    );
                  }

                  const checkNaveHasForklift = (n: any) => {
                    if (!vehiclesLoaded) return true;
                    const naveIdStr = String(n.id || n.propertyId);
                    return modularVehicles.some(
                      (v) =>
                        v.vehicleType === 'carretilla_elevadora' &&
                        (String(v.assignedPropertyId) === naveIdStr ||
                          (userNaves.length === 1 && (v.assignedWarehouseIndex !== undefined && v.assignedWarehouseIndex !== null)))
                    );
                  };

                  const selectedTargetNave = userNaves.find((n) => getNaveId(n) === String(toNaveId).trim()) || userNaves.filter((n) => getNaveId(n) !== String(fromNaveId).trim())[0];
                  const targetHasForklift = selectedTargetNave ? checkNaveHasForklift(selectedTargetNave) : true;

                  return (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">
                            Nave / almacén de origen
                          </label>
                          <select
                            value={String(fromNaveId).trim()}
                            onChange={(e) => handleFromNaveChange(e.target.value, userNaves)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-indigo-600"
                          >
                            {userNaves.map((n) => {
                              const naveKey = getNaveId(n);
                              const hasF = checkNaveHasForklift(n);
                              const statusSuffix = !vehiclesLoaded
                                ? (vehiclesError ? '— ⚠️ [Error al comprobar flota]' : '— ⏳ [Comprobando carretilla...]')
                                : (hasF ? '— 🚜 [Carretilla OK]' : '— ⚠️ [Falta carretilla]');
                              return (
                                <option key={naveKey} value={naveKey}>
                                  {n.propertyTitle || n.title || `Nave ${naveKey}`} ({n.location || 'Polígono'}) {statusSuffix}
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        <div>
                          <label className="block font-bold text-slate-700 mb-1">
                            Nave / almacén de destino
                          </label>
                          <select
                            value={String(toNaveId).trim()}
                            onChange={(e) => setToNaveId(String(e.target.value).trim())}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:border-indigo-600"
                          >
                            {userNaves
                              .filter((n) => getNaveId(n) !== String(fromNaveId).trim())
                              .map((n) => {
                                const naveKey = getNaveId(n);
                                const hasF = checkNaveHasForklift(n);
                                const statusSuffix = !vehiclesLoaded
                                  ? (vehiclesError ? '— ⚠️ [Error al comprobar flota]' : '— ⏳ [Comprobando carretilla...]')
                                  : (hasF ? '— 🚜 [Carretilla OK]' : '— ⚠️ [Falta carretilla]');
                                return (
                                  <option key={naveKey} value={naveKey}>
                                    {n.propertyTitle || n.title || `Nave ${naveKey}`} ({n.location || 'Polígono'}) {statusSuffix}
                                  </option>
                                );
                              })}
                          </select>
                        </div>
                      </div>

                      {!vehiclesLoaded && vehiclesError && (
                        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-medium flex items-center justify-between gap-2">
                          <span>No se pudo comprobar tu flota de carretillas: {vehiclesError}</span>
                          <button
                            type="button"
                            onClick={handleRetryVehicles}
                            className="font-bold text-indigo-700 hover:underline shrink-0 cursor-pointer"
                          >
                            Reintentar
                          </button>
                        </div>
                      )}

                      {vehiclesLoaded && !targetHasForklift && selectedTargetNave && (
                        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-medium flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                          <span>
                            ⚠️ Tu almacén de destino no tiene asignada ninguna carretilla elevadora contrapesada. Asigna una carretilla a esta nave desde la gestión de flotas / concesionario para realizar el traslado.
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()
              )}

              {/* Select Item(s) and Quantity(ies) */}
              {transferMode === 'alumno' ? (
                (() => {
                  const allowedCatalog = getTransferCatalogForLevel(currentUser.level);
                  const originStocks = computeTransferStocksForOriginNave(String(fromNaveId).trim());
                  const validation = validateTransferItemLines(transferItems, allowedCatalog, originStocks);
                  const canAddMore = transferItems.length < allowedCatalog.length;

                  return (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block font-bold text-slate-700">
                          Existencias / productos a enviar ({transferItems.length})
                        </label>
                        <button
                          type="button"
                          onClick={handleAddTransferItemLine}
                          disabled={!canAddMore || isTransferring}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-[11px] transition disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Añadir producto</span>
                        </button>
                      </div>

                      {validation.hasDuplicates && (
                        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-semibold flex items-start gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          <span>
                            Hay productos duplicados en el envío (mismo artículo o alias equivalente). Corrige o elimina la línea repetida antes de confirmar.
                          </span>
                        </div>
                      )}

                      <div className="space-y-2">
                        {transferItems.map((line, idx) => {
                          const lineVal = validation.lineResults[idx];
                          const isDirty = Boolean(transferLinesDirty[line.id]);
                          const showError = Boolean(
                            lineVal?.error &&
                              (transferAttemptedSubmit ||
                                lineVal.isDuplicate ||
                                lineVal.isIncompatibleAssembled ||
                                (isDirty && !lineVal.isEmptyKey && !lineVal.isEmptyQty))
                          );
                          const selectedStockText = lineVal?.canonicalKey
                            ? lineVal.isKg
                              ? `${formatNumber(lineVal.availableStock)} kg`
                              : `${formatNumber(lineVal.availableStock, 0)} u.`
                            : null;

                          return (
                            <div
                              key={line.id}
                              className={`p-3 rounded-xl border space-y-2 transition ${
                                showError
                                  ? "bg-rose-50/50 border-rose-300"
                                  : "bg-slate-50 border-slate-200"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-slate-500">
                                  Línea {idx + 1}
                                </span>
                                <div className="flex items-center gap-2">
                                  {selectedStockText && (
                                    <span className="text-[10px] font-bold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                                      Stock en origen: {selectedStockText}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveTransferItemLine(line.id)}
                                    disabled={transferItems.length <= 1 || isTransferring}
                                    title={transferItems.length <= 1 ? "Debe quedar al menos un producto" : "Eliminar línea"}
                                    aria-label={`Eliminar línea ${idx + 1}`}
                                    className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <div className="sm:col-span-2">
                                  <label className="sr-only">Producto de la línea {idx + 1}</label>
                                  <select
                                    value={line.itemKey}
                                    onChange={(e) =>
                                      handleUpdateTransferItemLine(line.id, { itemKey: e.target.value })
                                    }
                                    disabled={isTransferring}
                                    className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 font-medium text-slate-900 focus:outline-none focus:border-indigo-600 disabled:opacity-60"
                                  >
                                    <option value="">Selecciona un producto...</option>
                                    {allowedCatalog.map((opt) => {
                                      const optStock = getStockForTransferCanonicalKey(originStocks, opt.key);
                                      return (
                                        <option key={opt.key} value={opt.key}>
                                          {opt.label} (Stock: {opt.isKg ? `${formatNumber(optStock)} kg` : `${formatNumber(optStock, 0)} u.`})
                                        </option>
                                      );
                                    })}
                                  </select>
                                </div>
                                <div>
                                  <label className="sr-only">Cantidad de la línea {idx + 1}</label>
                                  <div className="relative">
                                    <input
                                      type="number"
                                      min={lineVal?.isKg ? "0.001" : "1"}
                                      step={lineVal?.isKg ? "0.001" : "1"}
                                      placeholder={lineVal?.isKg ? "Ej: 25.5" : "Ej: 100"}
                                      value={line.quantity}
                                      onChange={(e) =>
                                        handleUpdateTransferItemLine(line.id, { quantity: e.target.value })
                                      }
                                      disabled={isTransferring}
                                      className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 pr-9 font-bold text-slate-900 focus:outline-none focus:border-indigo-600 disabled:opacity-60"
                                    />
                                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400 pointer-events-none">
                                      {lineVal?.canonicalKey ? lineVal.unit : ""}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              {showError && lineVal?.error && (
                                <p className="text-[11px] font-semibold text-rose-700 flex items-center gap-1">
                                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                  <span>{lineVal.error}</span>
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {!canAddMore && (
                        <p className="text-[10px] text-slate-500">
                          Has alcanzado el máximo de productos distintos disponibles para tu nivel ({allowedCatalog.length}).
                        </p>
                      )}
                    </div>
                  );
                })()
              ) : (
                <>
                  {/* Mode 'nave': single-item selector & quantity preserved verbatim */}
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Tipo de existencia / producto a enviar
                    </label>
                    <select
                      value={transferItemKey}
                      onChange={(e) => setTransferItemKey(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 font-medium text-slate-900 focus:outline-none focus:border-indigo-600"
                    >
                      {(() => {
                        const originStocks = computeTransferStocksForOriginNave(String(fromNaveId).trim());
                        const isLevel1 = currentUser.level === 1;

                        if (isLevel1) {
                          return (
                            <>
                              <option value="ironKg">
                                Fragmentos de hierro (Stock:{" "}
                                {formatNumber(originStocks.ironKg)} kg)
                              </option>
                              <option value="plasticKg">
                                Pellets de plástico (Stock:{" "}
                                {formatNumber(originStocks.plasticKg)} kg)
                              </option>
                              <option value="epoxiKg">
                                Pegamento epoxi (Stock: {formatNumber(originStocks.epoxiKg)}{" "}
                                kg)
                              </option>
                              <option value="varillas_punta_estrella">
                                Varillas con punta estrella (Stock:{" "}
                                {formatNumber(originStocks.varillas_punta_estrella, 0)} u.)
                              </option>
                              <option value="varillas_punta_plana">
                                Varillas con punta plana (Stock:{" "}
                                {formatNumber(originStocks.varillas_punta_plana, 0)} u.)
                              </option>
                              <option value="destornilladores_punta_estrella">
                                Destornilladores con punta estrella (Stock:{" "}
                                {formatNumber(originStocks.destornilladores_punta_estrella, 0)} u.)
                              </option>
                              <option value="destornilladores_punta_plana">
                                Destornilladores con punta plana (Stock:{" "}
                                {formatNumber(originStocks.destornilladores_punta_plana, 0)} u.)
                              </option>
                            </>
                          );
                        }

                        return (
                          <>
                            <option value="destornilladores_punta_estrella">
                              Destornilladores con punta estrella (Stock:{" "}
                              {formatNumber(originStocks.destornilladores_punta_estrella, 0)} u.)
                            </option>
                            <option value="destornilladores_punta_plana">
                              Destornilladores con punta plana (Stock:{" "}
                              {formatNumber(originStocks.destornilladores_punta_plana, 0)} u.)
                            </option>
                          </>
                        );
                      })()}
                    </select>
                  </div>

                  {/* Quantity */}
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Cantidad a enviar
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={transferQuantity}
                      onChange={(e) => setTransferQuantity(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 font-bold text-slate-900 focus:outline-none focus:border-indigo-600"
                    />
                  </div>
                </>
              )}

              {/* Transport Method */}
              <div>
                <label className="block font-bold text-slate-700 mb-2">
                  Método de transporte logístico
                </label>
                <div className="space-y-2">
                  <label
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                      transferTransportMethod === "exterior"
                        ? "bg-indigo-50 border-indigo-300"
                        : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <input
                      type="radio"
                      name="transportMethod"
                      value="exterior"
                      checked={transferTransportMethod === "exterior"}
                      onChange={() => setTransferTransportMethod("exterior")}
                      className="mt-0.5 text-indigo-600"
                    />
                    <div>
                      <span className="font-bold block text-slate-900">
                        Servicio exterior de transporte (Tarifa unificada: 0,95 € / palet / km, mín. 15,00 €)
                      </span>
                      <span className="text-[11px] text-slate-500 block">
                        Logística profesional externa calculada por distancia y palets completos (si el palet no está completo, se factura como completo). Se abonará desde la cuenta bancaria.
                      </span>
                    </div>
                  </label>

                  {(() => {
                    const userVehicles = vehiclesLoaded ? modularVehicles : [];
                    const userEmployees = data?.hiredEmployees || [];
                    const isTruckType = (vType: string) => {
                      const t = (vType || '').toLowerCase();
                      return t === 'camion_trailer' || t === 'camion_ligero' || t === 'camion' || t.includes('camion');
                    };
                    const isVanType = (vType: string) => {
                      const t = (vType || '').toLowerCase();
                      return t === 'furgoneta_transporte' || t === 'furgoneta' || t.includes('furgoneta');
                    };

                    const hasTruck = userVehicles.some(v => isTruckType(v.vehicleType) || isVanType(v.vehicleType));
                    const hasTruckDriver = userEmployees.some(
                      (e) => e.role === "camionero" || (e.role as string) === "conductor",
                    );

                    const assignedVehicles = userVehicles.filter(veh => {
                      const hasDirectDriver = veh.assignedDriverId && userEmployees.some(d => d.id === veh.assignedDriverId);
                      const hasEmpAssigned = userEmployees.some(d => d.assignedVehicleId === veh.id);
                      return hasDirectDriver || hasEmpAssigned;
                    });
                    const hasAssignedTransport = assignedVehicles.some(v => isTruckType(v.vehicleType) || isVanType(v.vehicleType));
                    const canUsePropio = vehiclesLoaded && Boolean(hasAssignedTransport);

                    return (
                      <label
                        className={`flex items-start gap-3 p-3 rounded-xl border transition ${
                          !canUsePropio
                            ? "bg-slate-100/60 border-slate-200 opacity-75 cursor-not-allowed"
                            : transferTransportMethod === "propio"
                              ? "bg-indigo-50 border-indigo-300 cursor-pointer"
                              : "bg-slate-50 border-slate-200 cursor-pointer"
                        }`}
                      >
                        <input
                          type="radio"
                          name="transportMethod"
                          value="propio"
                          disabled={!canUsePropio}
                          checked={transferTransportMethod === "propio"}
                          onChange={() =>
                            canUsePropio && setTransferTransportMethod("propio")
                          }
                          className="mt-0.5 text-indigo-600 disabled:cursor-not-allowed"
                        />
                        <div>
                          <span className="font-bold block text-slate-900">
                            Usar transporte propio de empresa
                          </span>
                          <span className="text-[11px] text-slate-500 block">
                            Envío utilizando vehículo de transporte (camión o furgoneta) y conductor asignado en plantilla. Sin costes de servicio exterior. Únicamente se adeudará el gasto de suministro por combustible consumido (ida y vuelta a 1,55 €/L) según la distancia entre el almacén de origen y el de destino (dividido automáticamente en viajes de 1.000 kg con furgoneta o 10.000 kg con camión).
                          </span>
                          {!vehiclesLoaded ? (
                            vehiclesError ? (
                              <div className="text-[11px] text-rose-700 font-bold mt-1 bg-rose-50 p-2 rounded-lg border border-rose-200 flex items-center justify-between gap-2">
                                <span>⚠️ No se pudieron comprobar tus vehículos de transporte: {vehiclesError}</span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    handleRetryVehicles();
                                  }}
                                  className="font-bold text-indigo-700 hover:underline shrink-0 cursor-pointer"
                                >
                                  Reintentar
                                </button>
                              </div>
                            ) : (
                              <div className="text-[11px] text-slate-600 font-semibold mt-1 bg-slate-100 p-2 rounded-lg border border-slate-200">
                                ⏳ Comprobando vehículos de transporte disponibles en tu flota...
                              </div>
                            )
                          ) : !canUsePropio && (
                            <div className="text-[11px] text-amber-700 font-bold mt-1 bg-amber-50 p-2 rounded-lg border border-amber-200 space-y-0.5">
                              <span>
                                ⚠️ Requisitos no cumplidos para transporte
                                propio:
                              </span>
                              {!hasTruck && (
                                <p>
                                  • No dispones de ningún vehículo de transporte (camión o furgoneta) en tu
                                  flota de vehículos.
                                </p>
                              )}
                              {!hasTruckDriver && (
                                <p>
                                  • No tienes ningún Conductor / Camionero
                                  contratado en tu plantilla.
                                </p>
                              )}
                              {hasTruck && hasTruckDriver && !hasAssignedTransport && (
                                <p>
                                  • Debes tener asignado específicamente el conductor a tu camión o furgoneta desde la gestión de flotas o empleados.
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </label>
                    );
                  })()}
                </div>
              </div>

              {/* Dynamic Transport Cost Breakdown Preview */}
              {(() => {
                let totalKg = 0;
                let finishedUnits = 0;
                let totalWeightKg = 0;

                if (transferMode === 'alumno') {
                  const allowedCatalog = getTransferCatalogForLevel(currentUser.level);
                  for (const line of transferItems) {
                    const canonicalKey = normalizeTransferItemCanonicalKey(line.itemKey);
                    const opt = allowedCatalog.find((o) => o.key === canonicalKey);
                    if (!opt) continue;
                    const q = Number(line.quantity);
                    if (!Number.isFinite(q) || q <= 0) continue;
                    if (opt.isKg) {
                      if (Math.abs(q * 1000 - Math.round(q * 1000)) > 1e-6) continue;
                      totalKg = roundTransferKg3(totalKg + roundTransferKg3(q));
                    } else {
                      if (!Number.isInteger(q)) continue;
                      finishedUnits += q;
                    }
                  }
                  totalWeightKg = roundCurrency2(totalKg + finishedUnits * FINISHED_PRODUCT_UNIT_WEIGHT_KG);
                } else {
                  const qty = Number(transferQuantity) || 0;
                  const isKgItem = ['ironKg', 'metalKg', 'plasticKg', 'epoxiKg', 'hierro', 'plastico', 'epoxi'].includes(transferItemKey);
                  totalKg = isKgItem ? qty : 0;
                  finishedUnits = isKgItem ? 0 : qty;
                  totalWeightKg = isKgItem ? qty : roundCurrency2(qty * FINISHED_PRODUCT_UNIT_WEIGHT_KG);
                }

                const pReq = calculateRequestedPallets({
                  totalKg,
                  finishedUnits
                });

                const userVehicles = vehiclesLoaded ? modularVehicles : [];
                const userEmployees = data?.hiredEmployees || [];
                const isTruckType = (vType: string) => {
                  const t = (vType || '').toLowerCase();
                  return t === 'camion_trailer' || t === 'camion_ligero' || t === 'camion' || t.includes('camion');
                };
                const isVanType = (vType: string) => {
                  const t = (vType || '').toLowerCase();
                  return t === 'furgoneta_transporte' || t === 'furgoneta' || t.includes('furgoneta');
                };
                const assignedVehicles = userVehicles.filter(veh => {
                  const hasDirectDriver = veh.assignedDriverId && userEmployees.some(d => d.id === veh.assignedDriverId);
                  const hasEmpAssigned = userEmployees.some(d => d.assignedVehicleId === veh.id);
                  return hasDirectDriver || hasEmpAssigned;
                });
                const assignedTruck = assignedVehicles.find(v => isTruckType(v.vehicleType));
                const assignedVan = assignedVehicles.find(v => isVanType(v.vehicleType));
                const isVanActive = !assignedTruck && Boolean(assignedVan);

                let sourceLoc: any = null;
                let targetLoc: any = null;
                if (transferMode === 'nave') {
                  sourceLoc = (data?.acquisitions || []).find(a => getNaveId(a) === String(fromNaveId).trim()) || (data?.acquisitions || [])[0];
                  targetLoc = (data?.acquisitions || []).find(a => getNaveId(a) === String(toNaveId).trim()) || (data?.acquisitions || [])[1];
                } else {
                  sourceLoc = (data?.acquisitions || []).find(a => getNaveId(a) === String(fromNaveId).trim()) || (data?.acquisitions || [])[0] || currentUser;
                  const recWh = selectedRecipient?.warehouses?.find((w: any) => String(w.id).trim() === String(transferDestinationNaveId).trim()) || selectedRecipient?.warehouses?.[0];
                  targetLoc = recWh || selectedRecipient || 'Destinatario';
                }
                const distKm = calculateSpanishDistanceKm(sourceLoc, targetLoc);
                const extAcc = calculateExteriorTransportAccounting({
                  requestedPallets: pReq,
                  distanceKm: distKm
                });
                const cPallets = extAcc.chargedPallets;
                const ownAcc = calculateOwnVehicleFuelAccounting({
                  distanceKm: distKm,
                  totalWeightKg,
                  vehicleType: isVanActive ? 'furgoneta' : 'camion'
                });
                const tripsCount = ownAcc.trips;

                return (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1.5">
                    {transferMode === 'alumno' && (
                      <>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Carga total estimada (peso combinado):</span>
                          <span className="font-bold text-slate-800">{formatNumber(totalWeightKg)} kg</span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Unidades de producto (varillas / destornilladores):</span>
                          <span className="font-bold text-slate-800">{formatNumber(finishedUnits, 0)} u.</span>
                        </div>
                      </>
                    )}
                    <div className="flex justify-between items-center text-slate-600">
                      <span>Distancia real por carretera:</span>
                      <span className="font-bold text-slate-800">{distKm} km</span>
                    </div>
                    {transferTransportMethod === 'exterior' ? (
                      <>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Palets facturables (fracción como completo):</span>
                          <span className="font-bold text-slate-800">{cPallets} palet{cPallets !== 1 ? 's' : ''} ({pReq.toFixed(2)} reales)</span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Base imponible (0,95 €/pal-km, mín. 15 €):</span>
                          <span className="font-bold text-slate-800">{formatNumber(extAcc.baseAmount)} €</span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>IVA (21%):</span>
                          <span className="font-bold text-slate-800">{formatNumber(extAcc.ivaAmount)} €</span>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Vehículo y viajes requeridos:</span>
                          <span className="font-bold text-slate-800">
                            {isVanActive
                              ? `Furgoneta (1.000 kg / viaje): ${tripsCount} viaje${tripsCount !== 1 ? 's' : ''}`
                              : `Camión tráiler (10.000 kg / viaje): ${tripsCount} viaje${tripsCount !== 1 ? 's' : ''}`}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Base imponible combustible (IVA desglosado):</span>
                          <span className="font-bold text-slate-800">{formatNumber(ownAcc.baseAmount)} €</span>
                        </div>
                        <div className="flex justify-between items-center text-slate-600">
                          <span>Cuota IVA incluido (21%):</span>
                          <span className="font-bold text-slate-800">{formatNumber(ownAcc.ivaAmount)} €</span>
                        </div>
                      </>
                    )}
                    <div className="border-t border-slate-200 pt-1.5 flex justify-between items-center font-bold text-slate-900">
                      <span>Coste total a cargar en cuenta {transferTransportMethod === 'exterior' ? '(IVA incl.)' : '(gasoil IVA incl.)'}:</span>
                      <span className="text-indigo-600 text-sm">
                        {transferTransportMethod === 'exterior' ? `${formatNumber(extAcc.totalAmount)} €` : `${formatNumber(ownAcc.totalAmount)} €`}
                      </span>
                    </div>
                    {transferTransportMethod === 'exterior' ? (
                      <p className="text-[10px] text-slate-400">
                        Cálculo: {cPallets > 0 ? `máx(15,00 €, ${cPallets} palet${cPallets !== 1 ? 's' : ''} × ${distKm} km × 0,95 €/pal-km) = ${formatNumber(extAcc.baseAmount)} € base + ${formatNumber(extAcc.ivaAmount)} € IVA` : '0 €'} = {formatNumber(extAcc.totalAmount)} €
                      </p>
                    ) : (
                      <p className="text-[10px] text-slate-400">
                        Cálculo combustible: {tripsCount} viaje{tripsCount !== 1 ? 's' : ''} × {ownAcc.roundTripKm} km (ida y vuelta) × {ownAcc.litersPer100Km} L/100km × 1,55 €/L = {formatNumber(ownAcc.totalAmount)} € IVA incl.
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Modal Action Buttons (Fixed Footer) */}
            <div className="flex gap-3 p-4 pt-3 border-t border-slate-100 bg-slate-50/80 shrink-0 rounded-b-2xl">
              <button
                type="button"
                onClick={handleCloseTransferModal}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200 transition cursor-pointer"
              >
                Cancelar
              </button>
              {(() => {
                const alumnoHasBlockingIssues =
                  transferMode === 'alumno' &&
                  (() => {
                    const allowedCatalog = getTransferCatalogForLevel(currentUser.level);
                    const originStocks = computeTransferStocksForOriginNave(String(fromNaveId).trim());
                    const validation = validateTransferItemLines(transferItems, allowedCatalog, originStocks);
                    return !transferRecipientId || validation.hasErrors;
                  })();

                return (
                  <button
                    type="button"
                    onClick={handleExecuteTransfer}
                    disabled={isTransferring || alumnoHasBlockingIssues}
                    className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-xs shadow-md transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {isTransferring && (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    )}
                    <span>Confirmar y enviar existencias</span>
                  </button>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
