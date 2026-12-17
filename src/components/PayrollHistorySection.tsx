/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  Receipt,
  Download,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Calendar,
  Users,
  FileText,
  Archive,
  Lock,
} from "lucide-react";
import { PayrollRecord, EmployeePayrollBreakdown } from "../types.js";
import { formatNumber } from "../lib/formatters.js";
import { authFetch } from "../lib/authHeaders.js";
import {
  downloadMultiSectionAsPDF,
  sanitizePdfFilenamePart,
} from "../lib/pdfUtils.js";
import {
  DocumentViewerData,
  formatPayrollPeriodEs,
  resolvePayrollPayslipModel,
} from "./DocumentViewerModal.js";

export const SPANISH_MONTH_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "1", label: "Enero" },
  { value: "2", label: "Febrero" },
  { value: "3", label: "Marzo" },
  { value: "4", label: "Abril" },
  { value: "5", label: "Mayo" },
  { value: "6", label: "Junio" },
  { value: "7", label: "Julio" },
  { value: "8", label: "Agosto" },
  { value: "9", label: "Septiembre" },
  { value: "10", label: "Octubre" },
  { value: "11", label: "Noviembre" },
  { value: "12", label: "Diciembre" },
];

export function buildPayrollCacheKey(
  studentId: string,
  year: string,
  month: string,
): string {
  return `${studentId}|${year || "all"}|${month || "all"}`;
}

export function buildCollectivePayrollFilename(payroll: PayrollRecord): string {
  const codeOrId = (payroll.collectiveCode || "").trim() || payroll.id || "ejecucion";
  const safeCode = sanitizePdfFilenamePart(codeOrId, "ejecucion");
  const yr = Number.isFinite(Number(payroll.periodYear)) ? Number(payroll.periodYear) : new Date().getFullYear();
  const mo = Number.isFinite(Number(payroll.periodMonth))
    ? String(Math.max(1, Math.min(12, Math.floor(Number(payroll.periodMonth))))).padStart(2, "0")
    : "01";
  return `Nomina_Colectiva_${safeCode}_${yr}-${mo}`;
}

export function formatPayrollDateEs(value?: string): string {
  if (!value) return "No registrada";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "No registrada";
  return parsed.toLocaleDateString("es-ES", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

export function formatPaidAtEs(value?: string): string | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed.toLocaleString("es-ES", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function sortPayrollsDescending(records: PayrollRecord[]): PayrollRecord[] {
  return [...records].sort((a, b) => {
    const yearDiff = Number(b.periodYear || 0) - Number(a.periodYear || 0);
    if (yearDiff !== 0) return yearDiff;
    const monthDiff = Number(b.periodMonth || 0) - Number(a.periodMonth || 0);
    if (monthDiff !== 0) return monthDiff;
    const dateB = Date.parse(b.payrollDate || b.createdAt || "") || 0;
    const dateA = Date.parse(a.payrollDate || a.createdAt || "") || 0;
    if (dateB !== dateA) return dateB - dateA;
    return String(a.id).localeCompare(String(b.id));
  });
}

export function buildHistoricalPayslipViewerData(params: {
  payroll: PayrollRecord;
  breakdown: EmployeePayrollBreakdown;
  fallbackCompanyName?: string;
}): DocumentViewerData {
  const { payroll, breakdown, fallbackCompanyName } = params;
  const list = Array.isArray(payroll.employeeBreakdown) ? payroll.employeeBreakdown : [];
  const belongsToExecution = list.some(
    (item) =>
      item === breakdown ||
      (item.employeeId === breakdown.employeeId &&
        (breakdown.documentCode ? item.documentCode === breakdown.documentCode : true)),
  );
  if (!belongsToExecution) {
    throw new Error(
      `El detalle del empleado (${breakdown.employeeName}) no pertenece a la ejecución seleccionada (${payroll.id}).`,
    );
  }

  return {
    type: "payroll_payslip",
    payrollRecord: payroll,
    payrollBreakdown: breakdown,
    studentName:
      payroll.companySnapshot?.companyName ||
      payroll.studentName ||
      fallbackCompanyName ||
      "Empresa",
    employeeName: breakdown.employeeSnapshot?.employeeName || breakdown.employeeName,
  };
}

export interface PayrollHistorySectionProps {
  studentId: string;
  companyName: string;
  sessionToken?: string | null;
  cacheRef?: React.MutableRefObject<Map<string, PayrollRecord[]>>;
  onOpenDocument: (doc: DocumentViewerData) => void;
  onUnfilteredPayrollsLoaded?: (records: PayrollRecord[], forStudentId: string) => void;
}

export default function PayrollHistorySection({
  studentId,
  companyName,
  sessionToken,
  cacheRef,
  onOpenDocument,
  onUnfilteredPayrollsLoaded,
}: PayrollHistorySectionProps) {
  const internalCacheRef = useRef<Map<string, PayrollRecord[]>>(new Map());
  const getCache = useCallback((): Map<string, PayrollRecord[]> => {
    return cacheRef?.current ?? internalCacheRef.current;
  }, [cacheRef]);

  const [selectedYear, setSelectedYear] = useState<string>("all");
  const [selectedMonth, setSelectedMonth] = useState<string>("all");
  const [payrolls, setPayrolls] = useState<PayrollRecord[]>(() => {
    if (!studentId) return [];
    const cached = getCache().get(buildPayrollCacheKey(studentId, "all", "all"));
    return cached ? sortPayrollsDescending(cached) : [];
  });
  const [knownYears, setKnownYears] = useState<number[]>(() => [new Date().getFullYear()]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [authErrorKind, setAuthErrorKind] = useState<"unauthorized" | "forbidden" | null>(null);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(() => {
    if (!studentId) return false;
    return getCache().has(buildPayrollCacheKey(studentId, "all", "all"));
  });

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [generatingPayrollId, setGeneratingPayrollId] = useState<string | null>(null);
  const [collectivePrintTarget, setCollectivePrintTarget] = useState<PayrollRecord | null>(null);
  const [collectivePdfError, setCollectivePdfError] = useState<{
    payrollId: string;
    message: string;
  } | null>(null);

  const isMountedRef = useRef<boolean>(true);
  const activeStudentIdRef = useRef<string>(studentId);
  activeStudentIdRef.current = studentId;

  const latestReqSeqRef = useRef<number>(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const isGeneratingCollectiveRef = useRef<boolean>(false);
  const collectiveContainerRef = useRef<HTMLDivElement>(null);

  const onUnfilteredRef = useRef(onUnfilteredPayrollsLoaded);
  onUnfilteredRef.current = onUnfilteredPayrollsLoaded;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
    };
  }, []);

  const registerYearsFromRecords = useCallback((records: PayrollRecord[]) => {
    setKnownYears((prev) => {
      const yearSet = new Set<number>(prev);
      yearSet.add(new Date().getFullYear());
      for (const rec of records) {
        const yr = Number(rec.periodYear);
        if (Number.isInteger(yr) && yr >= 2000 && yr <= 2100) {
          yearSet.add(yr);
        }
      }
      return Array.from(yearSet).sort((a, b) => b - a);
    });
  }, []);

  const loadPayrolls = useCallback(
    async (
      yearFilter: string,
      monthFilter: string,
      options: { forceRefresh?: boolean } = {},
    ) => {
      const targetStudentId = String(studentId || "").trim();
      const forceRefresh = Boolean(options.forceRefresh);
      if (!targetStudentId) {
        setError("Identificador de empresa no disponible para consultar el histórico.");
        setIsLoading(false);
        return;
      }

      const cache = getCache();
      const cacheKey = buildPayrollCacheKey(targetStudentId, yearFilter, monthFilter);

      if (!forceRefresh && cache.has(cacheKey)) {
        const cached = sortPayrollsDescending(cache.get(cacheKey) || []);
        registerYearsFromRecords(cached);
        setPayrolls(cached);
        setHasLoadedOnce(true);
        setError(null);
        setAuthErrorKind(null);
        setIsLoading(false);
        return;
      }

      if (!forceRefresh && inFlightKeysRef.current.has(cacheKey)) {
        return;
      }

      activeAbortRef.current?.abort();
      inFlightKeysRef.current.clear();
      const controller = new AbortController();
      activeAbortRef.current = controller;
      latestReqSeqRef.current += 1;
      const mySeq = latestReqSeqRef.current;

      inFlightKeysRef.current.add(cacheKey);
      setIsLoading(true);
      setError(null);
      setAuthErrorKind(null);

      try {
        const qs = new URLSearchParams();
        qs.set("studentId", targetStudentId);
        if (yearFilter !== "all") qs.set("year", yearFilter);
        if (monthFilter !== "all") qs.set("month", monthFilter);

        const res = await authFetch(
          `/api/student/payrolls?${qs.toString()}`,
          { signal: controller.signal },
          sessionToken,
        );

        if (
          !isMountedRef.current ||
          activeStudentIdRef.current !== targetStudentId ||
          mySeq !== latestReqSeqRef.current
        ) {
          return;
        }

        const contentType = res.headers.get("content-type") || "";
        const payload = contentType.includes("application/json")
          ? await res.json().catch(() => ({}))
          : {};

        if (res.status === 401) {
          setAuthErrorKind("unauthorized");
          setError(
            payload?.error ||
              "Tu sesión ha caducado. Inicia sesión de nuevo para consultar el histórico de nóminas.",
          );
          return;
        }

        if (res.status === 403) {
          setAuthErrorKind("forbidden");
          setError(
            payload?.error ||
              "Acceso denegado: no tienes permisos para consultar las nóminas de esta empresa.",
          );
          return;
        }

        if (!res.ok || !payload?.success || !Array.isArray(payload.payrolls)) {
          throw new Error(
            payload?.error ||
              `No se pudo cargar el histórico de nóminas (HTTP ${res.status}).`,
          );
        }

        const sorted = sortPayrollsDescending(payload.payrolls as PayrollRecord[]);
        cache.set(cacheKey, sorted);
        registerYearsFromRecords(sorted);
        setPayrolls(sorted);
        setHasLoadedOnce(true);
        setError(null);
        setAuthErrorKind(null);

        if (yearFilter === "all" && monthFilter === "all" && onUnfilteredRef.current) {
          onUnfilteredRef.current(sorted, targetStudentId);
        }
      } catch (err: any) {
        if (err?.name === "AbortError") {
          return;
        }
        if (
          !isMountedRef.current ||
          activeStudentIdRef.current !== targetStudentId ||
          mySeq !== latestReqSeqRef.current
        ) {
          return;
        }
        setError(
          err?.message ||
            "Error de conexión al consultar el histórico de nóminas emitidas.",
        );
      } finally {
        inFlightKeysRef.current.delete(cacheKey);
        if (activeAbortRef.current === controller) {
          activeAbortRef.current = null;
        }
        if (
          isMountedRef.current &&
          activeStudentIdRef.current === targetStudentId &&
          mySeq === latestReqSeqRef.current
        ) {
          setIsLoading(false);
        }
      }
    },
    [studentId, sessionToken, getCache, registerYearsFromRecords],
  );

  // Reset per-student UI state when switching authenticated student
  useEffect(() => {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    inFlightKeysRef.current.clear();
    setExpandedIds(new Set());
    setCollectivePrintTarget(null);
    setGeneratingPayrollId(null);
    isGeneratingCollectiveRef.current = false;
    setCollectivePdfError(null);
    setError(null);
    setAuthErrorKind(null);
    const cache = getCache();
    const key = buildPayrollCacheKey(studentId, selectedYear, selectedMonth);
    if (studentId && cache.has(key)) {
      setPayrolls(sortPayrollsDescending(cache.get(key) || []));
      setHasLoadedOnce(true);
    } else {
      setPayrolls([]);
      setHasLoadedOnce(false);
    }
  }, [studentId, getCache]);

  // On-demand fetch: runs when mounted (tab opened) or when year/month filter changes (served from memory cache if already loaded)
  useEffect(() => {
    void loadPayrolls(selectedYear, selectedMonth, { forceRefresh: false });
  }, [studentId, selectedYear, selectedMonth, loadPayrolls]);

  const handleToggleExpand = (payrollId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(payrollId)) next.delete(payrollId);
      else next.add(payrollId);
      return next;
    });
  };

  const handleOpenIndividualPayslip = (
    payroll: PayrollRecord,
    breakdown: EmployeePayrollBreakdown,
  ) => {
    try {
      const docData = buildHistoricalPayslipViewerData({
        payroll,
        breakdown,
        fallbackCompanyName: companyName,
      });
      onOpenDocument(docData);
    } catch (err: any) {
      setCollectivePdfError({
        payrollId: payroll.id,
        message:
          err?.message ||
          "No se pudo abrir la nómina individual seleccionada.",
      });
    }
  };

  const handleDownloadCollectivePdf = async (payroll: PayrollRecord) => {
    if (isGeneratingCollectiveRef.current || generatingPayrollId !== null) {
      return;
    }

    isGeneratingCollectiveRef.current = true;
    setGeneratingPayrollId(payroll.id);
    setCollectivePdfError(null);
    setCollectivePrintTarget(payroll);

    try {
      // Wait 2 animation frames so React renders the hidden printable sections cleanly
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      });

      const host = collectiveContainerRef.current;
      if (!host) {
        throw new Error("No se pudo preparar el contenedor de impresión del PDF colectivo.");
      }

      const sectionNodes = Array.from(
        host.querySelectorAll("[data-pdf-section]"),
      ) as HTMLElement[];

      if (sectionNodes.length === 0) {
        throw new Error("No hay secciones documentales disponibles para esta ejecución.");
      }

      const breakdowns = Array.isArray(payroll.employeeBreakdown)
        ? payroll.employeeBreakdown
        : [];
      const sectionFooterLabels: Array<string | undefined> = [
        `Resumen colectivo (${payroll.employeeCount} emp.)`,
        ...breakdowns.map((bd) => {
          const empName = bd.employeeSnapshot?.employeeName || bd.employeeName || "Trabajador";
          const code = bd.documentCode ? ` (${bd.documentCode})` : "";
          return `${empName}${code}`;
        }),
      ];

      const filename = buildCollectivePayrollFilename(payroll);
      const ok = await downloadMultiSectionAsPDF(sectionNodes, filename, {
        documentCode: payroll.collectiveCode,
        footerLabel: `${payroll.companySnapshot?.companyName || payroll.studentName || companyName} · ${formatPayrollPeriodEs(payroll.periodMonth, payroll.periodYear)}`,
        sectionFooterLabels,
      });

      if (!ok) {
        throw new Error(
          "No se pudo completar la generación del PDF colectivo. Vuelve a intentarlo.",
        );
      }
    } catch (err: any) {
      if (isMountedRef.current) {
        setCollectivePdfError({
          payrollId: payroll.id,
          message:
            err?.message ||
            "Error generando el PDF colectivo de esta ejecución.",
        });
      }
    } finally {
      isGeneratingCollectiveRef.current = false;
      if (isMountedRef.current) {
        setCollectivePrintTarget(null);
        setGeneratingPayrollId(null);
      }
    }
  };

  const yearOptions = useMemo(() => {
    const set = new Set<number>(knownYears);
    for (const pr of payrolls) {
      if (Number.isInteger(Number(pr.periodYear))) set.add(Number(pr.periodYear));
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [knownYears, payrolls]);

  const activeCacheKey = buildPayrollCacheKey(studentId, selectedYear, selectedMonth);
  const isCachedSelection = getCache().has(activeCacheKey);

  return (
    <div className="space-y-5">
      {/* HEADER + FILTERS */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Archive className="w-5 h-5 text-blue-600 shrink-0" />
              <span>Histórico de nóminas emitidas</span>
            </h3>
            <p className="text-xs text-slate-500">
              Consulta oficial de ejecuciones mensuales emitidas, importes históricos almacenados, nóminas individuales y PDF colectivo por ejecución.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="payroll-history-year"
                className="text-xs font-semibold text-slate-600 whitespace-nowrap"
              >
                Año:
              </label>
              <select
                id="payroll-history-year"
                value={selectedYear}
                disabled={isLoading}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60"
              >
                <option value="all">Todos los años</option>
                {yearOptions.map((yr) => (
                  <option key={yr} value={String(yr)}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <label
                htmlFor="payroll-history-month"
                className="text-xs font-semibold text-slate-600 whitespace-nowrap"
              >
                Mes:
              </label>
              <select
                id="payroll-history-month"
                value={selectedMonth}
                disabled={isLoading}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60"
              >
                <option value="all">Todos los meses</option>
                {SPANISH_MONTH_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() =>
                void loadPayrolls(selectedYear, selectedMonth, { forceRefresh: true })
              }
              disabled={isLoading}
              className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              title="Consultar de nuevo al servidor para actualizar los datos de este filtro"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`}
              />
              <span>{isLoading ? "Actualizando..." : "Actualizar"}</span>
            </button>
          </div>
        </div>

        {/* Summary strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-700 font-mono tabular-nums">
              {payrolls.length}{" "}
              {payrolls.length === 1 ? "ejecución encontrada" : "ejecuciones encontradas"}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Incluye empleados activos y dados de baja en cada periodo liquidado
            </span>
            {isCachedSelection && !isLoading && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-slate-400">Cargado en memoria</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ERROR BANNER (preserves previous payrolls list cleanly when applicable) */}
      {error && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-900"
        >
          <div className="flex items-start gap-2.5">
            {authErrorKind === "forbidden" || authErrorKind === "unauthorized" ? (
              <Lock className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5">
              <p className="font-bold">{error}</p>
              {payrolls.length > 0 && (
                <p className="text-rose-700">
                  Se conservan los registros cargados previamente en memoria mientras se resuelve la incidencia.
                </p>
              )}
            </div>
          </div>
          {!authErrorKind && (
            <button
              type="button"
              onClick={() =>
                void loadPayrolls(selectedYear, selectedMonth, { forceRefresh: true })
              }
              disabled={isLoading}
              className="px-3.5 py-1.5 bg-rose-700 hover:bg-rose-800 text-white rounded-xl font-bold text-xs cursor-pointer transition shrink-0 whitespace-nowrap"
            >
              Reintentar
            </button>
          )}
        </div>
      )}

      {/* COLLECTIVE PDF GENERATION ERROR */}
      {collectivePdfError && (
        <div
          role="alert"
          className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-amber-950"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>{collectivePdfError.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setCollectivePdfError(null)}
            className="px-2.5 py-1 text-amber-900 hover:bg-amber-100 rounded-lg font-bold cursor-pointer shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* LOADING SKELETON ON INITIAL EMPTY LOAD */}
      {isLoading && payrolls.length === 0 && (
        <div className="bg-white rounded-3xl p-8 border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center gap-3 text-xs font-semibold text-slate-600">
            <RefreshCw className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
            <span>Consultando ejecuciones de nómina emitidas...</span>
          </div>
          <div className="space-y-3">
            {[1, 2].map((item) => (
              <div
                key={item}
                className="h-24 rounded-2xl bg-slate-100 border border-slate-200/60"
              />
            ))}
          </div>
        </div>
      )}

      {/* EMPTY STATE */}
      {!isLoading && hasLoadedOnce && payrolls.length === 0 && !error && (
        <div className="bg-white rounded-3xl p-10 text-center border border-slate-200 shadow-xs space-y-2">
          <Receipt className="w-10 h-10 text-slate-300 mx-auto" />
          <h4 className="text-sm font-bold text-slate-800">
            No hay nóminas emitidas para los filtros seleccionados
          </h4>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {selectedYear === "all" && selectedMonth === "all"
              ? "Todavía no constan liquidaciones de nómina registradas para esta empresa."
              : "Prueba a seleccionar otro mes/año o pulsa en «Todos los meses» y «Todos los años»."}
          </p>
          {(selectedYear !== "all" || selectedMonth !== "all") && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedYear("all");
                  setSelectedMonth("all");
                }}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer transition"
              >
                Ver todas las nóminas emitidas
              </button>
            </div>
          )}
        </div>
      )}

      {/* PAYROLL EXECUTIONS LIST (STRICTLY KEYED BY payroll.id) */}
      {payrolls.length > 0 && (
        <div className="space-y-4">
          {payrolls.map((payroll) => {
            const isExpanded = expandedIds.has(payroll.id);
            const isGeneratingThis = generatingPayrollId === payroll.id;
            const isAnyPdfGenerating = generatingPayrollId !== null;
            const breakdowns = Array.isArray(payroll.employeeBreakdown)
              ? payroll.employeeBreakdown
              : [];
            const isRetrospective =
              payroll.documentCodeOrigin === "retrospective_archive";
            const periodLabel = formatPayrollPeriodEs(
              payroll.periodMonth,
              payroll.periodYear,
            );
            const collectiveDisplay =
              payroll.collectiveCode?.trim() || "Sin código documental asignado";

            return (
              <div
                key={payroll.id}
                data-payroll-id={payroll.id}
                className="bg-white rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden"
              >
                {/* Execution Header & Actions */}
                <div className="p-5 sm:p-6 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <h4 className="text-base font-bold text-slate-900 capitalize">
                          Nómina de {periodLabel}
                        </h4>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="text-xs font-mono font-semibold text-slate-700">
                          {collectiveDisplay}
                        </span>
                        {isRetrospective && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-xs font-semibold text-indigo-800">
                              Código de archivo retrospectivo
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          <span>
                            Fecha nómina: {formatPayrollDateEs(payroll.payrollDate)}
                          </span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Users className="w-3.5 h-3.5 text-slate-400" />
                          <span>
                            {payroll.employeeCount}{" "}
                            {payroll.employeeCount === 1
                              ? "empleado"
                              : "empleados"}
                          </span>
                        </span>
                        {payroll.isProportional && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-blue-700 font-semibold">
                              Liquidación proporcional
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[11px] text-slate-400">
                          ID: {payroll.id}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleDownloadCollectivePdf(payroll)}
                        disabled={isAnyPdfGenerating}
                        className="px-3.5 py-2 bg-slate-900 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Generar y descargar PDF colectivo completo con portada y nóminas individuales"
                      >
                        {isGeneratingThis ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-300" />
                        ) : (
                          <Download className="w-3.5 h-3.5 text-blue-300" />
                        )}
                        <span>
                          {isGeneratingThis
                            ? "Generando PDF..."
                            : "Descargar nómina colectiva (PDF)"}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleExpand(payroll.id)}
                        aria-expanded={isExpanded}
                        className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 rounded-xl text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isExpanded
                            ? "Ocultar empleados"
                            : `Ver empleados (${breakdowns.length})`}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Official Collective Totals directly from PayrollRecord (NEVER recalculated) */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-1">
                    <div className="bg-slate-50 border border-slate-200/80 rounded-2xl px-3.5 py-2.5">
                      <span className="text-[11px] font-semibold text-slate-500 block">
                        Total bruto
                      </span>
                      <span className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                        {formatNumber(payroll.totalGrossSalary)} €
                      </span>
                    </div>

                    <div className="bg-slate-50 border border-slate-200/80 rounded-2xl px-3.5 py-2.5">
                      <span className="text-[11px] font-semibold text-slate-500 block">
                        SS trabajador (6,48 %)
                      </span>
                      <span className="text-sm font-bold text-indigo-900 font-mono tabular-nums">
                        {formatNumber(payroll.totalEmployeeSS)} €
                      </span>
                    </div>

                    <div className="bg-slate-50 border border-slate-200/80 rounded-2xl px-3.5 py-2.5">
                      <span className="text-[11px] font-semibold text-slate-500 block">
                        Total IRPF (17 %)
                      </span>
                      <span className="text-sm font-bold text-amber-900 font-mono tabular-nums">
                        {formatNumber(payroll.totalEmployeeIRPF)} €
                      </span>
                    </div>

                    <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl px-3.5 py-2.5">
                      <span className="text-[11px] font-semibold text-emerald-800 block">
                        Total líquido pagado
                      </span>
                      <span className="text-sm font-black text-emerald-950 font-mono tabular-nums">
                        {formatNumber(payroll.totalNetSalaryPaid)} €
                      </span>
                    </div>

                    <div className="bg-slate-50 border border-slate-200/80 rounded-2xl px-3.5 py-2.5 col-span-2 sm:col-span-1">
                      <span className="text-[11px] font-semibold text-slate-500 block">
                        SS empresa (75 %)
                      </span>
                      <span className="text-sm font-bold text-violet-900 font-mono tabular-nums">
                        {formatNumber(payroll.totalCompanySS)} €
                      </span>
                    </div>
                  </div>
                </div>

                {/* Expanded Employee Breakdown Table (NEVER filtered by activeHiredList) */}
                {isExpanded && (
                  <div className="border-t border-slate-200 bg-slate-50/60 p-4 sm:p-5">
                    {breakdowns.length === 0 ? (
                      <p className="text-xs text-slate-500 py-2">
                        Esta ejecución no contiene desglose individual de empleados registrado.
                      </p>
                    ) : (
                      <div className="overflow-x-auto bg-white border border-slate-200 rounded-2xl">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-[11px]">
                              <th className="py-2.5 px-3">Código individual</th>
                              <th className="py-2.5 px-3">Empleado</th>
                              <th className="py-2.5 px-3 text-center">Días</th>
                              <th className="py-2.5 px-3 text-right">Bruto</th>
                              <th className="py-2.5 px-3 text-right">SS trab.</th>
                              <th className="py-2.5 px-3 text-right">IRPF</th>
                              <th className="py-2.5 px-3 text-right">Líquido</th>
                              <th className="py-2.5 px-3">Fecha pago</th>
                              <th className="py-2.5 px-3 text-right">Documento</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {breakdowns.map((bd) => {
                              const empKey = `${payroll.id}::${bd.employeeId || bd.documentCode || bd.employeeName}`;
                              const empName =
                                bd.employeeSnapshot?.employeeName ||
                                bd.employeeName ||
                                "Trabajador/a";
                              const hasDays =
                                typeof bd.workedDays === "number" &&
                                typeof bd.totalMonthDays === "number";
                              const isBdRetro =
                                (bd.documentCodeOrigin || payroll.documentCodeOrigin) ===
                                "retrospective_archive";
                              const paidStr = formatPaidAtEs(bd.paidAt);

                              return (
                                <tr
                                  key={empKey}
                                  className="hover:bg-slate-50/90 transition"
                                >
                                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                                    {bd.documentCode ? (
                                      <div className="space-y-0.5">
                                        <span className="font-bold text-slate-900 block">
                                          {bd.documentCode}
                                        </span>
                                        {isBdRetro && (
                                          <span className="text-[10px] font-sans text-indigo-700 block">
                                            Archivo retrospectivo
                                          </span>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="text-slate-400 font-sans">
                                        Sin código
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <div className="font-bold text-slate-900">
                                      {empName}
                                    </div>
                                    {bd.employeeSnapshot?.statusAtIssuance && (
                                      <span className="text-[10px] text-slate-500">
                                        Estado en emisión: {bd.employeeSnapshot.statusAtIssuance}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-center font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                    {hasDays
                                      ? `${bd.workedDays}/${bd.totalMonthDays}`
                                      : "—"}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 font-semibold whitespace-nowrap">
                                    {formatNumber(bd.grossSalary)} €
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                    {formatNumber(bd.employeeSS)} €
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                    {formatNumber(bd.employeeIRPF)} €
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-black text-emerald-800 whitespace-nowrap">
                                    {formatNumber(bd.netSalary)} €
                                  </td>
                                  <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] text-slate-600 whitespace-nowrap">
                                    {paidStr || (
                                      <span className="font-sans text-slate-400">
                                        No registrada
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleOpenIndividualPayslip(payroll, bd)
                                      }
                                      className="px-3 py-1.5 bg-slate-900 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                                    >
                                      <FileText className="w-3.5 h-3.5 text-blue-300" />
                                      <span>Ver / descargar PDF</span>
                                    </button>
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
            );
          })}
        </div>
      )}

      {/* OFF-SCREEN COLLECTIVE PDF RENDER CONTAINER (ONLY MOUNTED WHILE GENERATING PDF) */}
      {collectivePrintTarget && (
        <div
          ref={collectiveContainerRef}
          aria-hidden="true"
          style={{
            position: "fixed",
            left: "-99999px",
            top: "0px",
            width: "800px",
            backgroundColor: "#ffffff",
            pointerEvents: "none",
            zIndex: -1,
          }}
        >
          <CollectivePayrollDocumentContent
            payroll={collectivePrintTarget}
            fallbackCompanyName={companyName}
          />
        </div>
      )}
    </div>
  );
}

export function CollectivePayrollDocumentContent({
  payroll,
  fallbackCompanyName,
}: {
  payroll: PayrollRecord;
  fallbackCompanyName?: string;
}) {
  const compSnap = payroll.companySnapshot;
  const compName =
    compSnap?.companyName?.trim() ||
    payroll.studentName?.trim() ||
    fallbackCompanyName?.trim() ||
    "Empresa";
  const periodLabel = formatPayrollPeriodEs(
    payroll.periodMonth,
    payroll.periodYear,
  );
  const isRetrospective = payroll.documentCodeOrigin === "retrospective_archive";
  const issuedStr = payroll.documentIssuedAt
    ? formatPayrollDateEs(payroll.documentIssuedAt)
    : undefined;
  const breakdowns = Array.isArray(payroll.employeeBreakdown)
    ? payroll.employeeBreakdown
    : [];
  const totalCompanyCost =
    Math.round(
      (Number(payroll.totalGrossSalary || 0) +
        Number(payroll.totalCompanySS || 0)) *
        100,
    ) / 100;
  const hasCompanyFiscal = Boolean(
    compSnap?.nifCif ||
      compSnap?.ccc ||
      compSnap?.address ||
      compSnap?.accountNumber,
  );

  return (
    <div className="bg-white text-slate-900 font-sans text-xs">
      {/* SECTION 0: COVER & COLLECTIVE OFFICIAL SUMMARY */}
      <div
        data-pdf-section="cover"
        className="p-6 space-y-6 bg-white text-slate-900"
      >
        <div className="flex justify-between items-start gap-4 border-b-2 border-slate-900 pb-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-slate-900 font-black text-lg tracking-tight">
              <Receipt className="w-6 h-6 text-blue-700" />
              <span>Nómina colectiva de salarios — Resumen oficial</span>
            </div>
            <p className="text-[11px] text-slate-500 font-mono">
              Liquidación salarial colectiva • Registro contable histórico
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px]">
              <span className="font-mono font-bold px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-900 border border-slate-300">
                Colectivo:{" "}
                {payroll.collectiveCode || "Sin código documental asignado"}
              </span>
              {payroll.collectiveCode && isRetrospective && (
                <span className="font-semibold px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200">
                  Código de archivo retrospectivo
                </span>
              )}
              {payroll.collectiveCode && !isRetrospective && issuedStr && (
                <span className="font-mono text-slate-500">
                  Emitido el {issuedStr}
                </span>
              )}
            </div>
          </div>

          <div className="bg-blue-50 p-3.5 rounded-xl border border-blue-200 text-right font-mono shrink-0">
            <span className="text-[10px] uppercase font-bold text-blue-800 block">
              Periodo de liquidación
            </span>
            <span className="text-sm font-extrabold text-slate-900 block capitalize">
              {periodLabel}
            </span>
            <span className="text-[11px] text-blue-700 font-semibold block mt-0.5">
              Fecha nómina: {formatPayrollDateEs(payroll.payrollDate)}
            </span>
          </div>
        </div>

        {/* Company historical box */}
        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
          <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
            Datos de la empresa pagadora
          </span>
          <p className="font-bold text-slate-900 text-sm">{compName}</p>
          {compSnap?.nifCif && (
            <p className="text-slate-600">
              CIF / NIF: <span className="font-mono">{compSnap.nifCif}</span>
            </p>
          )}
          {compSnap?.ccc && (
            <p className="text-slate-600">
              C.C.C. Seg. Social:{" "}
              <span className="font-mono">{compSnap.ccc}</span>
            </p>
          )}
          {compSnap?.address && (
            <p className="text-slate-600">Domicilio: {compSnap.address}</p>
          )}
          {compSnap?.accountNumber && (
            <p className="text-slate-600">
              Cuenta bancaria:{" "}
              <span className="font-mono">{compSnap.accountNumber}</span>
            </p>
          )}
          {!hasCompanyFiscal && (
            <p className="text-[11px] text-slate-400 italic">
              Datos fiscales y domicilio: No registrados en la emisión original
            </p>
          )}
          <p className="text-[11px] text-slate-600 pt-1">
            Plantilla liquidada en esta ejecución:{" "}
            <strong className="font-mono">{payroll.employeeCount}</strong>{" "}
            {payroll.employeeCount === 1 ? "trabajador" : "trabajadores"}
            {payroll.isProportional
              ? " · Incluye liquidación proporcional"
              : ""}
          </p>
        </div>

        {/* Official collective totals strictly from PayrollRecord */}
        <div className="border border-slate-300 rounded-xl p-4 bg-slate-50 space-y-3">
          <h4 className="font-bold text-slate-800 text-[11px] uppercase tracking-wider border-b border-slate-200 pb-1.5">
            Totales oficiales de la ejecución ({payroll.id})
          </h4>
          <div className="grid grid-cols-3 gap-3 font-mono text-xs">
            <div className="bg-white p-2.5 rounded-lg border border-slate-200">
              <span className="text-[10px] text-slate-500 font-sans block">
                Total devengado (Bruto)
              </span>
              <span className="font-bold text-slate-900">
                {formatNumber(payroll.totalGrossSalary)} €
              </span>
            </div>
            <div className="bg-white p-2.5 rounded-lg border border-slate-200">
              <span className="text-[10px] text-slate-500 font-sans block">
                Total SS trabajador (6,48 %)
              </span>
              <span className="font-bold text-indigo-900">
                {formatNumber(payroll.totalEmployeeSS)} €
              </span>
            </div>
            <div className="bg-white p-2.5 rounded-lg border border-slate-200">
              <span className="text-[10px] text-slate-500 font-sans block">
                Total IRPF retenido (17,00 %)
              </span>
              <span className="font-bold text-amber-900">
                {formatNumber(payroll.totalEmployeeIRPF)} €
              </span>
            </div>
            <div className="bg-emerald-50 p-2.5 rounded-lg border border-emerald-300">
              <span className="text-[10px] text-emerald-800 font-sans font-bold block">
                Total líquido abonado
              </span>
              <span className="font-black text-emerald-950">
                {formatNumber(payroll.totalNetSalaryPaid)} €
              </span>
            </div>
            <div className="bg-white p-2.5 rounded-lg border border-slate-200">
              <span className="text-[10px] text-slate-500 font-sans block">
                Total SS empresa (75,00 %)
              </span>
              <span className="font-bold text-violet-900">
                {formatNumber(payroll.totalCompanySS)} €
              </span>
            </div>
            <div className="bg-white p-2.5 rounded-lg border border-slate-200">
              <span className="text-[10px] text-slate-500 font-sans block">
                Coste total empresa
              </span>
              <span className="font-bold text-slate-900">
                {formatNumber(totalCompanyCost)} €
              </span>
            </div>
          </div>
        </div>

        {/* Summary table exclusively for employeeBreakdown of this execution */}
        <div className="border border-slate-300 rounded-xl overflow-hidden">
          <table className="w-full text-left text-[11px] border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white font-bold uppercase text-[9.5px]">
                <th className="p-2">Cód. individual</th>
                <th className="p-2">Trabajador/a</th>
                <th className="p-2 text-center">Días</th>
                <th className="p-2 text-right">Bruto</th>
                <th className="p-2 text-right">SS trab.</th>
                <th className="p-2 text-right">IRPF</th>
                <th className="p-2 text-right">Líquido</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-mono">
              {breakdowns.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="p-3 text-center font-sans text-slate-500"
                  >
                    Sin desglose individual registrado en esta ejecución.
                  </td>
                </tr>
              ) : (
                breakdowns.map((bd, idx) => {
                  const empKey = `${payroll.id}::cover::${bd.employeeId || bd.documentCode || idx}`;
                  const empName =
                    bd.employeeSnapshot?.employeeName ||
                    bd.employeeName ||
                    "Trabajador/a";
                  const hasDays =
                    typeof bd.workedDays === "number" &&
                    typeof bd.totalMonthDays === "number";
                  return (
                    <tr
                      key={empKey}
                      className={idx % 2 === 0 ? "bg-white" : "bg-slate-50/70"}
                    >
                      <td className="p-2 text-[10px] text-slate-700">
                        {bd.documentCode || "Sin código"}
                      </td>
                      <td className="p-2 font-sans font-semibold text-slate-900">
                        {empName}
                      </td>
                      <td className="p-2 text-center text-slate-600">
                        {hasDays ? `${bd.workedDays}/${bd.totalMonthDays}` : "—"}
                      </td>
                      <td className="p-2 text-right font-semibold text-slate-900">
                        {formatNumber(bd.grossSalary)} €
                      </td>
                      <td className="p-2 text-right text-slate-700">
                        {formatNumber(bd.employeeSS)} €
                      </td>
                      <td className="p-2 text-right text-slate-700">
                        {formatNumber(bd.employeeIRPF)} €
                      </td>
                      <td className="p-2 text-right font-bold text-emerald-800">
                        {formatNumber(bd.netSalary)} €
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="pt-4 border-t border-slate-200 text-center space-y-1.5 text-[10px] text-slate-500">
          {isRetrospective && (
            <p className="text-indigo-800 bg-indigo-50/70 border border-indigo-200 rounded-lg px-3 py-2 text-[10px] leading-relaxed">
              Código documental asignado con posterioridad a la liquidación original de noviembre de 2026 a efectos de archivo y consulta. Los importes y fechas reflejan el registro histórico original.
            </p>
          )}
          <p className="text-slate-400">
            Resumen oficial de nómina colectiva · Las páginas siguientes contienen las nóminas individuales completas de esta ejecución.
          </p>
        </div>
      </div>

      {/* FOLLOWING PAGES: ONE COMPLETE INDIVIDUAL PAYSLIP SECTION PER EMPLOYEE */}
      {breakdowns.map((bd, idx) => {
        const empKey = `${payroll.id}::pdf-emp::${bd.employeeId || bd.documentCode || idx}`;
        const vm = resolvePayrollPayslipModel({
          type: "payroll_payslip",
          payrollRecord: payroll,
          payrollBreakdown: bd,
          studentName: compName,
          employeeName: bd.employeeSnapshot?.employeeName || bd.employeeName,
        });
        const hireDateStr = vm.hireDateIso
          ? new Date(vm.hireDateIso).toLocaleDateString("es-ES")
          : undefined;
        const hireDayNum = vm.hireDateIso
          ? (() => {
              const p = String(vm.hireDateIso).split("T")[0].split("-");
              const day = parseInt(p[2] || "", 10);
              return Number.isFinite(day) ? day : undefined;
            })()
          : undefined;
        const paidAtStr = formatPaidAtEs(vm.paidAt);
        const empIssuedStr = vm.documentIssuedAt
          ? formatPayrollDateEs(vm.documentIssuedAt)
          : undefined;

        return (
          <div
            key={empKey}
            data-pdf-section="employee"
            className="p-6 space-y-5 bg-white text-slate-900"
          >
            {/* Header */}
            <div className="flex justify-between items-start gap-4 border-b-2 border-slate-900 pb-4">
              <div>
                <div className="flex items-center space-x-2 text-slate-900 font-black text-lg tracking-tight">
                  <Receipt className="w-6 h-6 text-blue-700" />
                  <span>Nómina individual de salarios</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1 font-mono">
                  Recibo de salarios • Liquidación salarial de la simulación contable
                </p>

                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
                  {vm.documentCode ? (
                    <span className="font-mono font-bold px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-900 border border-slate-300">
                      Cód. ind.: {vm.documentCode}
                    </span>
                  ) : (
                    <span className="font-mono px-2.5 py-0.5 rounded-md bg-slate-50 text-slate-500 border border-slate-200">
                      Sin código documental asignado
                    </span>
                  )}

                  {vm.collectiveCode && (
                    <span className="font-mono px-2.5 py-0.5 rounded-md bg-slate-50 text-slate-700 border border-slate-200">
                      Colectivo: {vm.collectiveCode}
                    </span>
                  )}

                  {vm.documentCode && vm.isRetrospectiveArchive && (
                    <span className="font-semibold px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200">
                      Código de archivo retrospectivo
                    </span>
                  )}

                  {vm.documentCode && !vm.isRetrospectiveArchive && empIssuedStr && (
                    <span className="text-slate-500 font-mono">
                      Emitido el {empIssuedStr}
                    </span>
                  )}
                </div>
              </div>

              <div className="bg-blue-50 p-3.5 rounded-xl border border-blue-200 text-right font-mono shrink-0">
                <span className="text-[10px] uppercase font-bold text-blue-800 block">
                  Periodo de liquidación
                </span>
                <span className="text-sm font-extrabold text-slate-900 block capitalize">
                  {vm.periodLabel}
                </span>
                {vm.workedDays !== undefined && vm.totalDays !== undefined ? (
                  <span className="text-[11px] text-blue-700 font-semibold block mt-0.5">
                    {vm.workedDays} días trabajados (Base {vm.totalDays} días)
                  </span>
                ) : vm.workedDays !== undefined ? (
                  <span className="text-[11px] text-blue-700 font-semibold block mt-0.5">
                    {vm.workedDays} días trabajados
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    Días trabajados: No registrados
                  </span>
                )}
              </div>
            </div>

            {/* Company & Employee Data Grid */}
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                  Datos de la empresa
                </span>
                <p className="font-bold text-slate-900">{vm.compName}</p>
                {vm.compNifCif && (
                  <p className="text-slate-600">
                    CIF / NIF: <span className="font-mono">{vm.compNifCif}</span>
                  </p>
                )}
                {vm.compCcc && (
                  <p className="text-slate-600">
                    C.C.C. Seg. Social:{" "}
                    <span className="font-mono">{vm.compCcc}</span>
                  </p>
                )}
                {vm.compAddress && (
                  <p className="text-slate-600">Domicilio: {vm.compAddress}</p>
                )}
                {vm.compAccountNumber && (
                  <p className="text-slate-600">
                    Cuenta bancaria:{" "}
                    <span className="font-mono">{vm.compAccountNumber}</span>
                  </p>
                )}
                {!vm.hasAnyCompanyFiscalOrAddress && (
                  <p className="text-[11px] text-slate-400 italic">
                    Datos fiscales y domicilio: No registrados en la emisión original
                  </p>
                )}
              </div>

              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                  Datos del trabajador / trabajadora
                </span>
                <p className="font-bold text-slate-900">{vm.empName}</p>
                {vm.empId && (
                  <p className="text-slate-600">
                    ID trabajador: <span className="font-mono">{vm.empId}</span>
                  </p>
                )}
                {vm.empRoleLabel && (
                  <p className="text-slate-600">
                    Categoría / puesto: {vm.empRoleLabel}
                  </p>
                )}
                {hireDateStr && (
                  <p className="text-slate-600">
                    Fecha de alta / antigüedad:{" "}
                    <span className="font-mono">{hireDateStr}</span>
                  </p>
                )}
                {vm.empShift !== undefined && (
                  <p className="text-slate-600">
                    Turno registrado:{" "}
                    <span className="font-mono">Turno {vm.empShift}</span>
                  </p>
                )}
                {vm.baseMonthlyGross !== undefined && (
                  <p className="text-slate-600">
                    Salario base mensual (ficha):{" "}
                    <span className="font-mono">
                      {formatNumber(vm.baseMonthlyGross)} €
                    </span>
                  </p>
                )}
                {vm.isStrictHistorical && !vm.hasEmployeeSnapshot && (
                  <p className="text-[11px] text-slate-400 italic">
                    Puesto, antigüedad y datos personales adicionales: No registrados en la emisión original
                  </p>
                )}
              </div>
            </div>

            {/* DEVENGOS Y DEDUCCIONES TABLE */}
            <div className="border border-slate-300 rounded-xl overflow-hidden">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white font-bold uppercase text-[10px]">
                    <th className="p-2.5">Concepto salarial / estructura</th>
                    <th className="p-2.5 text-right w-28">Devengos (€)</th>
                    <th className="p-2.5 text-right w-28">Deducciones (€)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono text-[11px]">
                  <tr className="bg-slate-50/70 font-semibold text-slate-800">
                    <td className="p-2.5 font-sans">
                      1. Devengos (percepciones salariales)
                      {vm.isProportional && (
                        <span className="block text-[10px] text-blue-700 font-medium">
                          {hireDayNum !== undefined &&
                          vm.workedDays !== undefined &&
                          vm.totalDays !== undefined
                            ? `* Ajuste proporcional por contratación el día ${hireDayNum} (${vm.workedDays}/${vm.totalDays} días)`
                            : vm.workedDays !== undefined && vm.totalDays !== undefined
                              ? `* Liquidación proporcional (${vm.workedDays}/${vm.totalDays} días)`
                              : `* Liquidación proporcional`}
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 text-right"></td>
                    <td className="p-2.5 text-right"></td>
                  </tr>
                  <tr>
                    <td className="p-2.5 pl-6 font-sans text-slate-700">
                      Salario base devengado del periodo
                    </td>
                    <td className="p-2.5 text-right text-slate-900 font-bold">
                      {formatNumber(vm.gross)} €
                    </td>
                    <td className="p-2.5 text-right"></td>
                  </tr>
                  <tr className="bg-blue-50/50 font-bold border-t border-b border-blue-200">
                    <td className="p-2.5 font-sans text-blue-900 uppercase text-[10px]">
                      A. Total devengado (sueldo bruto)
                    </td>
                    <td className="p-2.5 text-right text-blue-900">
                      {formatNumber(vm.gross)} €
                    </td>
                    <td className="p-2.5 text-right"></td>
                  </tr>

                  <tr className="bg-slate-50/70 font-semibold text-slate-800">
                    <td className="p-2.5 font-sans">
                      2. Deducciones a cargo del trabajador
                    </td>
                    <td className="p-2.5 text-right"></td>
                    <td className="p-2.5 text-right"></td>
                  </tr>
                  <tr>
                    <td className="p-2.5 pl-6 font-sans text-slate-800 font-semibold">
                      Aportaciones Seguridad Social del trabajador (tipo aplicado 6,48 %)
                    </td>
                    <td className="p-2.5 text-right"></td>
                    <td className="p-2.5 text-right text-slate-900 font-bold">
                      {formatNumber(vm.ssEmp)} €
                    </td>
                  </tr>
                  <tr>
                    <td className="p-2.5 pl-6 font-sans text-slate-700">
                      Retención a cuenta del IRPF (17,00%)
                    </td>
                    <td className="p-2.5 text-right"></td>
                    <td className="p-2.5 text-right text-slate-900 font-bold">
                      {formatNumber(vm.irpf)} €
                    </td>
                  </tr>

                  <tr className="bg-amber-50/50 font-bold border-t border-b border-amber-200">
                    <td className="p-2.5 font-sans text-amber-900 uppercase text-[10px]">
                      B. Total deducciones (SS + IRPF)
                    </td>
                    <td className="p-2.5 text-right"></td>
                    <td className="p-2.5 text-right text-amber-900">
                      {formatNumber(vm.totalDeductions)} €
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* LIQUIDO A PERCIBIR BOX */}
            <div className="bg-emerald-50 border-2 border-emerald-300 rounded-xl p-4 flex justify-between items-center font-mono">
              <div>
                <span className="text-xs font-sans font-bold text-emerald-950 uppercase block">
                  Líquido total a percibir (sueldo neto):
                </span>
                <span className="text-[11px] text-emerald-800 font-sans block">
                  {paidAtStr
                    ? `Abonado por transferencia bancaria el ${paidAtStr}${vm.transferId ? ` • Ref.: ${vm.transferId}` : ""}`
                    : `Fecha de pago no registrada${vm.transferId ? ` • Ref.: ${vm.transferId}` : ""}`}
                </span>
              </div>
              <span className="text-2xl font-black px-4 py-1.5 rounded-lg border text-emerald-900 bg-white border-emerald-400">
                {formatNumber(vm.net)} €
              </span>
            </div>

            {/* BASES Y APORTACIÓN EMPRESA */}
            <div className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3">
              <h4 className="font-bold text-slate-800 text-[11px] uppercase tracking-wider border-b border-slate-200 pb-1.5">
                Determinación de bases de cotización y aportación a cargo de la empresa
              </h4>
              <div className="grid grid-cols-3 gap-3 font-mono text-xs">
                <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                  <span className="text-[10px] text-slate-400 font-sans block">
                    Base cotización contingencias
                  </span>
                  <span className="font-bold text-slate-900">
                    {formatNumber(vm.gross)} €
                  </span>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                  <span className="text-[10px] text-slate-400 font-sans block">
                    Aportación empresa SS (75,00%)
                  </span>
                  <span className="font-bold text-indigo-900">
                    {formatNumber(vm.ssComp)} €
                  </span>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                  <span className="text-[10px] text-slate-400 font-sans block">
                    Coste total empresa
                  </span>
                  <span className="font-bold text-slate-900">
                    {formatNumber(vm.totalCost)} €
                  </span>
                </div>
              </div>
            </div>

            {/* FOOTER & RETROSPECTIVE NOTE */}
            <div className="pt-4 border-t border-slate-200 text-center space-y-1.5 text-[10px] text-slate-500">
              {vm.isRetrospectiveArchive && (
                <p className="text-indigo-800 bg-indigo-50/70 border border-indigo-200 rounded-lg px-3 py-2 text-[10px] leading-relaxed">
                  Código documental asignado con posterioridad a la liquidación original de noviembre de 2026 a efectos de archivo y consulta. Los importes y fechas reflejan el registro histórico original.
                </p>
              )}
              <p className="text-slate-400">
                Documento e impreso oficial de nómina generado por el simulador contable corporativo.
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
