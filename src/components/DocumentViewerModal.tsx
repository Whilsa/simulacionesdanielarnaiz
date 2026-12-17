/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { 
  Printer, X, FileText, Landmark, Building2, CheckCircle2, 
  Copy, Check, Info, ShieldCheck, ArrowDown, Receipt, Calculator, Wrench, Clock, Truck, Download, RefreshCw, AlertTriangle
} from 'lucide-react';
import { PropertyAcquisition, BankLoan, AmortizationRow, PaymentObligation, MachineryAcquisition, Transfer, HiredEmployee, PayrollRecord, EmployeePayrollBreakdown, RelocationInvoice, PurchasedVehicle, FiniquitoData, RentalInstallmentInvoice } from '../types.js';
import { formatNumber } from '../lib/formatters.js';
import { downloadElementAsPDF, printElementFallback, sanitizePdfFilenamePart } from '../lib/pdfUtils.js';
import { fetchLoanScheduleOnDemand, getCachedLoanSchedule } from '../lib/loanSchedule.js';
import {
  DEFAULT_LANDLORD_ADDRESS,
  DEFAULT_LANDLORD_IBAN,
  DEFAULT_LANDLORD_NAME,
  DEFAULT_LANDLORD_NIF,
  computeRentalInstallmentPeriod,
  formatUtcDateEs,
} from '../lib/rentalInvoicing.js';

export type DocumentType = 'property_invoice' | 'rental_installment_invoice' | 'machinery_invoice' | 'machinery_relocation_invoice' | 'vehicle_invoice' | 'obligation_statement' | 'loan_statement' | 'transfer_statement' | 'payroll_payslip' | 'finiquito_document';

export interface DocumentViewerData {
  type: DocumentType;
  // Property or machinery purchase fields
  acquisition?: PropertyAcquisition;
  rentalInvoice?: RentalInstallmentInvoice;
  machineryAcquisition?: MachineryAcquisition;
  relocationInvoice?: RelocationInvoice;
  vehicle?: PurchasedVehicle;
  finiquitoData?: FiniquitoData;
  
  // Obligation statement fields
  obligation?: PaymentObligation;
  
  // Loan statement fields
  loan?: BankLoan;
  loanInstallment?: AmortizationRow;
  installmentPeriod?: number;

  // Bank transfer statement fields
  transfer?: Transfer;

  // Payroll payslip fields
  hiredEmployee?: HiredEmployee;
  payrollRecord?: PayrollRecord;
  payrollBreakdown?: EmployeePayrollBreakdown;
  employeeName?: string;
  studentName?: string;
  studentNifCif?: string;
  periodMonth?: string;
  workedDays?: number;
  totalMonthDays?: number;
  grossSalaryMonthly?: number;
  proportionalGross?: number;
  irpfAmount?: number;
  ssEmployeeAmount?: number;
  netSalary?: number;
  ssCompanyAmount?: number;
  totalCompanyCost?: number;
}

const PAYROLL_SPANISH_MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
];

export function formatPayrollPeriodEs(month: number, year: number): string {
  const mIdx = Math.floor(Number(month)) - 1;
  const monthName = PAYROLL_SPANISH_MONTHS[mIdx] || `mes ${month}`;
  return `${monthName} de ${year}`;
}

export function formatPayrollRoleLabel(role?: string): string | undefined {
  if (!role) return undefined;
  const clean = String(role).trim();
  if (!clean) return undefined;
  if (clean === 'camionero') return 'Camionero';
  if (clean === 'carretillero') return 'Carretillero';
  if (clean === 'mozo_almacen') return 'Mozo de almacén';
  if (clean === 'operario') return 'Operario industrial';
  return clean;
}

export interface ResolvedPayrollPayslipModel {
  isStrictHistorical: boolean;
  isPreviewMode: boolean;
  compName: string;
  compNifCif?: string;
  compCcc?: string;
  compAddress?: string;
  compAccountNumber?: string;
  empName: string;
  empId?: string;
  empRoleLabel?: string;
  empShift?: number;
  hireDateIso?: string;
  baseMonthlyGross?: number;
  periodLabel: string;
  workedDays?: number;
  totalDays?: number;
  isProportional: boolean;
  gross: number;
  ssEmp: number;
  irpf: number;
  totalDeductions: number;
  net: number;
  ssComp: number;
  totalCost: number;
  collectiveCode?: string;
  documentCode?: string;
  documentCodeOrigin?: string;
  documentIssuedAt?: string;
  isRetrospectiveArchive: boolean;
  paidAt?: string;
  transferId?: string;
  hasAnyCompanyFiscalOrAddress: boolean;
  hasEmployeeSnapshot: boolean;
}

export function resolvePayrollPayslipModel(data: DocumentViewerData): ResolvedPayrollPayslipModel {
  const record = data.payrollRecord;
  const breakdown = data.payrollBreakdown;
  const isStrictHistorical = Boolean(record && breakdown);

  if (isStrictHistorical && record && breakdown) {
    const gross = Number(breakdown.grossSalary);
    const ssEmp = Number(breakdown.employeeSS);
    const irpf = Number(breakdown.employeeIRPF);
    const net = Number(breakdown.netSalary);
    const ssComp = Number(breakdown.companySS);
    const totalDeductions = Math.round((ssEmp + irpf) * 100) / 100;
    const totalCost = Math.round((gross + ssComp) * 100) / 100;

    const empSnap = breakdown.employeeSnapshot;
    const compSnap = breakdown.companySnapshot || record.companySnapshot;

    const compName =
      (compSnap?.companyName && compSnap.companyName.trim()) ||
      (record.studentName && record.studentName.trim()) ||
      (data.studentName && data.studentName.trim()) ||
      'Empresa no especificada';
    const compNifCif = compSnap?.nifCif?.trim() || undefined;
    const compCcc = compSnap?.ccc?.trim() || undefined;
    const compAddress = compSnap?.address?.trim() || undefined;
    const compAccountNumber = compSnap?.accountNumber?.trim() || undefined;

    const empName =
      (empSnap?.employeeName && empSnap.employeeName.trim()) ||
      (breakdown.employeeName && breakdown.employeeName.trim()) ||
      (data.employeeName && data.employeeName.trim()) ||
      'Trabajador/a';
    const empRoleLabel = formatPayrollRoleLabel(empSnap?.role ? String(empSnap.role) : undefined);
    const hireDateIso = empSnap?.hireDate?.trim() || undefined;
    const baseMonthlyGross =
      typeof empSnap?.baseMonthlyGross === 'number' && Number.isFinite(empSnap.baseMonthlyGross)
        ? empSnap.baseMonthlyGross
        : undefined;
    const empShift =
      typeof empSnap?.shift === 'number' && Number.isFinite(empSnap.shift)
        ? empSnap.shift
        : undefined;

    const workedDays =
      typeof breakdown.workedDays === 'number' && Number.isFinite(breakdown.workedDays)
        ? breakdown.workedDays
        : undefined;
    const totalDays =
      typeof breakdown.totalMonthDays === 'number' && Number.isFinite(breakdown.totalMonthDays)
        ? breakdown.totalMonthDays
        : undefined;

    const collectiveCode = (breakdown.collectiveCode || record.collectiveCode || '').trim() || undefined;
    const documentCode = (breakdown.documentCode || '').trim() || undefined;
    const documentCodeOrigin = (breakdown.documentCodeOrigin || record.documentCodeOrigin || '').trim() || undefined;
    const documentIssuedAt = (breakdown.documentIssuedAt || record.documentIssuedAt || '').trim() || undefined;
    const isRetrospectiveArchive = documentCodeOrigin === 'retrospective_archive';

    return {
      isStrictHistorical: true,
      isPreviewMode: false,
      compName,
      compNifCif,
      compCcc,
      compAddress,
      compAccountNumber,
      empName,
      empId: breakdown.employeeId,
      empRoleLabel,
      empShift,
      hireDateIso,
      baseMonthlyGross,
      periodLabel: formatPayrollPeriodEs(record.periodMonth, record.periodYear),
      workedDays,
      totalDays,
      isProportional: Boolean(
        breakdown.isProportional ||
          (workedDays !== undefined && totalDays !== undefined && workedDays < totalDays)
      ),
      gross,
      ssEmp,
      irpf,
      totalDeductions,
      net,
      ssComp,
      totalCost,
      collectiveCode,
      documentCode,
      documentCodeOrigin,
      documentIssuedAt,
      isRetrospectiveArchive,
      paidAt: breakdown.paidAt?.trim() || undefined,
      transferId: breakdown.transferId?.trim() || undefined,
      hasAnyCompanyFiscalOrAddress: Boolean(compNifCif || compCcc || compAddress || compAccountNumber),
      hasEmployeeSnapshot: Boolean(empSnap)
    };
  }

  // Mode A: Current month preview (estimated / pending official issuance)
  const emp = data.hiredEmployee;
  const empName = (data.employeeName || emp?.employeeName || 'Empleado/a').trim();
  const compName = (data.studentName || 'Empresa').trim();
  const compNifCif = data.studentNifCif?.trim() || undefined;
  const gross =
    data.proportionalGross !== undefined
      ? Number(data.proportionalGross)
      : emp
        ? Number(emp.grossSalaryMonthly)
        : 0;
  const irpf = data.irpfAmount !== undefined ? Number(data.irpfAmount) : Math.round(gross * 0.17 * 100) / 100;
  const ssEmp = data.ssEmployeeAmount !== undefined ? Number(data.ssEmployeeAmount) : Math.round(gross * 0.0648 * 100) / 100;
  const net = data.netSalary !== undefined ? Number(data.netSalary) : Math.round((gross - irpf - ssEmp) * 100) / 100;
  const ssComp = data.ssCompanyAmount !== undefined ? Number(data.ssCompanyAmount) : Math.round(gross * 0.75 * 100) / 100;
  const totalDeductions = Math.round((ssEmp + irpf) * 100) / 100;
  const totalCost =
    data.totalCompanyCost !== undefined
      ? Number(data.totalCompanyCost)
      : Math.round((gross + ssComp) * 100) / 100;
  const workedDays =
    typeof data.workedDays === 'number' && Number.isFinite(data.workedDays) ? data.workedDays : undefined;
  const totalDays =
    typeof data.totalMonthDays === 'number' && Number.isFinite(data.totalMonthDays) ? data.totalMonthDays : undefined;

  return {
    isStrictHistorical: false,
    isPreviewMode: true,
    compName,
    compNifCif,
    empName,
    empId: emp?.id,
    empRoleLabel: formatPayrollRoleLabel(emp?.role ? String(emp.role) : undefined),
    empShift: typeof emp?.shift === 'number' ? emp.shift : undefined,
    hireDateIso: emp?.hireDate,
    baseMonthlyGross: emp ? Number(emp.grossSalaryMonthly) : undefined,
    periodLabel:
      data.periodMonth ||
      (record ? formatPayrollPeriodEs(record.periodMonth, record.periodYear) : new Date().toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })),
    workedDays,
    totalDays,
    isProportional: Boolean(workedDays !== undefined && totalDays !== undefined && workedDays < totalDays),
    gross,
    ssEmp,
    irpf,
    totalDeductions,
    net,
    ssComp,
    totalCost,
    isRetrospectiveArchive: false,
    hasAnyCompanyFiscalOrAddress: Boolean(compNifCif),
    hasEmployeeSnapshot: Boolean(emp)
  };
}

export function buildPayrollPayslipFilename(data: DocumentViewerData): string {
  const vm = resolvePayrollPayslipModel(data);
  const safeEmp = sanitizePdfFilenamePart(vm.empName, 'Empleado');
  if (vm.documentCode) {
    return `Nomina_${sanitizePdfFilenamePart(vm.documentCode)}_${safeEmp}`;
  }
  const rec = data.payrollRecord;
  const periodPart = rec
    ? `${rec.periodYear}-${String(rec.periodMonth).padStart(2, '0')}`
    : data.periodMonth
      ? sanitizePdfFilenamePart(data.periodMonth, 'Periodo')
      : `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  return `Nomina_${periodPart}_${safeEmp}`;
}

interface DocumentViewerModalProps {
  data: DocumentViewerData;
  onClose: () => void;
}

export default function DocumentViewerModal({ data, onClose }: DocumentViewerModalProps) {
  const [copied, setCopied] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const printableRef = useRef<HTMLDivElement>(null);

  const initialLoanSchedule = useMemo(() => {
    if (data.type !== 'loan_statement' || !data.loan) return null;
    if (Array.isArray(data.loan.schedule)) return data.loan.schedule;
    return getCachedLoanSchedule(data.loan);
  }, [data.type, data.loan]);

  const [loadedLoanSchedule, setLoadedLoanSchedule] = useState<AmortizationRow[] | null>(initialLoanSchedule);
  const [isScheduleLoading, setIsScheduleLoading] = useState<boolean>(
    data.type === 'loan_statement' && Boolean(data.loan) && initialLoanSchedule === null
  );
  const [scheduleLoadError, setScheduleLoadError] = useState<string | null>(null);
  const [scheduleRetryTick, setScheduleRetryTick] = useState(0);

  useEffect(() => {
    if (data.type !== 'loan_statement' || !data.loan) {
      setLoadedLoanSchedule(null);
      setIsScheduleLoading(false);
      setScheduleLoadError(null);
      return;
    }

    const ready = Array.isArray(data.loan.schedule)
      ? data.loan.schedule
      : getCachedLoanSchedule(data.loan);

    if (ready !== null) {
      setLoadedLoanSchedule(ready);
      setIsScheduleLoading(false);
      setScheduleLoadError(null);
      return;
    }

    let cancelled = false;
    setIsScheduleLoading(true);
    setScheduleLoadError(null);

    fetchLoanScheduleOnDemand(data.loan)
      .then((rows) => {
        if (cancelled) return;
        setLoadedLoanSchedule(rows);
        setIsScheduleLoading(false);
        setScheduleLoadError(null);
      })
      .catch((err: any) => {
        if (cancelled) return;
        setLoadedLoanSchedule(null);
        setIsScheduleLoading(false);
        setScheduleLoadError(err?.message || 'Error al cargar el cuadro completo de amortización.');
      });

    return () => {
      cancelled = true;
    };
  }, [data.type, data.loan, scheduleRetryTick]);

  const effectiveLoan: BankLoan | undefined = useMemo(() => {
    if (!data.loan) return undefined;
    if (loadedLoanSchedule !== null) {
      return { ...data.loan, schedule: loadedLoanSchedule };
    }
    return data.loan;
  }, [data.loan, loadedLoanSchedule]);

  const isLoanStatementBlocked =
    data.type === 'loan_statement' &&
    Boolean(data.loan) &&
    (isScheduleLoading || Boolean(scheduleLoadError) || loadedLoanSchedule === null);

  const getFilename = () => {
    if (data.type === 'property_invoice') return `Factura_Inmueble_FAC-2026-${data.acquisition?.id || '101'}`;
    if (data.type === 'rental_installment_invoice') return `Factura_Alquiler_${data.rentalInvoice?.invoiceNumber || data.obligation?.id || 'MENSUAL'}`;
    if (data.type === 'machinery_invoice') return `Factura_Maquinaria_FAC-2026-${data.machineryAcquisition?.id || '201'}`;
    if (data.type === 'machinery_relocation_invoice') return `Factura_Traslado_Maquinaria_FAC-2026-${data.relocationInvoice?.id || '250'}`;
    if (data.type === 'vehicle_invoice') return `Factura_Vehiculo_VE-2026-${data.vehicle?.id || '301'}`;
    if (data.type === 'obligation_statement') return `Extracto_Pago_Aplazado_${data.obligation?.id || 'OBL'}`;
    if (data.type === 'loan_statement') return `Extracto_Prestamo_Bancario_${data.loan?.id || 'PR'}`;
    if (data.type === 'transfer_statement') return `Extracto_Transferencia_${data.transfer?.id || 'TX'}`;
    if (data.type === 'payroll_payslip') return buildPayrollPayslipFilename(data);
    if (data.type === 'finiquito_document') return `Finiquito_${data.employeeName || data.hiredEmployee?.employeeName || 'Empleado'}_${data.finiquitoData?.dismissalDate ? data.finiquitoData.dismissalDate.split('T')[0] : '2026'}`;
    return 'Documento_Contable';
  };

  const handleDownloadPDF = async () => {
    if (!printableRef.current || isLoanStatementBlocked) return;
    setIsDownloading(true);
    try {
      await downloadElementAsPDF(printableRef.current, getFilename());
    } catch (err) {
      console.error('PDF generation error:', err);
      printElementFallback(printableRef.current);
    } finally {
      setIsDownloading(false);
    }
  };

  const handlePrint = () => {
    if (isLoanStatementBlocked) return;
    if (printableRef.current) {
      printElementFallback(printableRef.current);
    } else {
      try {
        window.focus();
        setTimeout(() => window.print(), 50);
      } catch (e) {
        console.error('Print error:', e);
      }
    }
  };

  const handleCopyText = () => {
    let textContent = '';

    if (data.type === 'property_invoice') {
      const acq = data.acquisition;
      const title = acq?.propertyTitle || 'Inmueble Comercial';
      const isRent = acq?.operation === 'alquiler';
      const basePrice = acq?.basePrice || 0;
      const ivaAmount = acq?.ivaAmount || 0;
      const totalPrice = acq?.totalPrice || 0;
      const downPayment = acq?.downPaymentPaid || totalPrice;
      const pendingBalance = acq?.pendingBalance || 0;

      textContent = `================================================
FACTURA OFICIAL DE ${isRent ? 'ARRENDAMIENTO' : 'COMPRAVENTA DE INMUEBLE'}
Nº Factura Única: FAC-2026-${(acq?.id || '101').toUpperCase()}
Fecha de Expedición: ${new Date(acq?.purchaseDate || (acq as any)?.fecha_compra || (acq as any)?.fechaCompra || '2026-09-01T00:00:00.000Z').toLocaleDateString('es-ES')}
------------------------------------------------
EMISOR (Vendedor/Arrendador):
Inmobiliaria Polígonos de España S.A.
NIF: A-28009988 | C/ Alcalá 140, 28009 Madrid

CLIENTE / COMPRADOR:
${acq?.studentName || 'Empresa Estudiante'}
------------------------------------------------
DESGLOSE DEL INMUEBLE:
Inmueble: ${title}
Superficie: ${acq?.surfaceM2 || 'N/A'} m² | Ubicación: ${acq?.location || 'España'}

Base Imponible: ${formatNumber(basePrice)} €
IVA (21%): ${formatNumber(ivaAmount)} €
TOTAL FACTURA: ${formatNumber(totalPrice)} €
------------------------------------------------
CONDICIONES DE PAGO:
- Parte pagada al contado (entrada / inicial): ${formatNumber(downPayment)} €
- Parte pendiente de pago (saldo aplazado): ${formatNumber(pendingBalance)} €
Forma de pago: ${acq?.paymentMethod === 'contado' ? 'Al contado' : 'Pago aplazado (letras / pagarés)'}
================================================`;
    } else if (data.type === 'rental_installment_invoice') {
      const inv = data.rentalInvoice;
      const acq = data.acquisition;
      const ob = data.obligation;
      const periodFallback = computeRentalInstallmentPeriod(
        inv?.dueDate || ob?.dueDate || new Date().toISOString(),
        acq?.purchaseDate,
        inv?.installmentNumber || ob?.installmentNumber
      );
      const periodLabel = inv?.periodLabel || periodFallback.periodLabel;
      const periodRange = (inv?.periodStartDate && inv?.periodEndDate)
        ? `${formatUtcDateEs(inv.periodStartDate)} - ${formatUtcDateEs(inv.periodEndDate)}`
        : periodFallback.periodRangeLabel;
      const installmentNum = inv?.installmentNumber || ob?.installmentNumber || 2;
      const totalInstallments = inv?.totalInstallments || ob?.totalInstallments || 12;

      textContent = `================================================
FACTURA DE MENSUALIDAD DE ARRENDAMIENTO INMOBILIARIO
Nº Factura Única: ${inv?.invoiceNumber || 'PENDIENTE'}
Fecha de Expedición: ${inv?.issueDate ? new Date(inv.issueDate).toLocaleDateString('es-ES') : '—'}
Fecha Efectiva de Pago: ${inv?.paidDate ? new Date(inv.paidDate).toLocaleDateString('es-ES') : '—'}
Fecha de Vencimiento Cuota: ${inv?.dueDate ? new Date(inv.dueDate).toLocaleDateString('es-ES') : '—'}
------------------------------------------------
ARRENDADOR (Emisor):
${inv?.landlordName || DEFAULT_LANDLORD_NAME}
NIF/CIF: ${inv?.landlordNifCif || DEFAULT_LANDLORD_NIF} | ${inv?.landlordAddress || DEFAULT_LANDLORD_ADDRESS}
IBAN: ${inv?.landlordIban || DEFAULT_LANDLORD_IBAN}

ARRENDATARIO (Cliente):
${inv?.studentName || acq?.studentName || 'Empresa Estudiante'}
NIF/CIF: ${inv?.studentNifCif || 'B-87654321'}
------------------------------------------------
DETALLE DEL ARRENDAMIENTO:
Inmueble: ${inv?.propertyTitle || acq?.propertyTitle || ob?.propertyTitle || 'Inmueble arrendado'}
Ubicación: ${inv?.propertyLocation || acq?.location || 'Polígono industrial'}
Ref. Contrato / Adquisición: #${inv?.acquisitionId || acq?.id || '—'}
Mensualidad Facturada: Cuota ${installmentNum} de ${totalInstallments}
Periodo Mensual Facturado: ${periodLabel} (${periodRange})

Base Imponible: ${formatNumber(inv?.baseAmount || 0)} €
IVA (${inv?.ivaRate || 21}%): ${formatNumber(inv?.ivaAmount || 0)} €
TOTAL FACTURA: ${formatNumber(inv?.totalAmount || 0)} €
------------------------------------------------
ESTADO DE COBRO: PAGADA (${inv?.paymentMethod || 'Domiciliación bancaria automática'})${inv?.transferId ? `\nRef. Movimiento Bancario: ${inv.transferId}` : ''}
================================================`;
    } else if (data.type === 'machinery_invoice') {
      const mac = data.machineryAcquisition;
      const title = mac?.title || mac?.lineTitle || 'Línea de producción industrial';
      const basePrice = mac?.basePrice || 0;
      const ivaAmount = mac?.ivaAmount || 0;
      const totalPrice = mac?.totalPrice || 0;
      const downPayment = mac?.downPaymentPaid || totalPrice;
      const pendingBalance = mac?.pendingBalance || 0;

      textContent = `================================================
FACTURA OFICIAL DE COMPRA DE MAQUINARIA INDUSTRIAL
Nº Factura Única: FAC-2026-${(mac?.id || '201').toUpperCase()}
Fecha de Expedición: ${new Date(mac?.purchaseDate || (mac as any)?.fecha_compra || (mac as any)?.fechaCompra || '2026-09-01T00:00:00.000Z').toLocaleDateString('es-ES')}
------------------------------------------------
PROVEEDOR / EMISOR:
Maquinarias e Instalaciones Industriales S.A.
NIF: A-99887766 | Polígono Industrial Central, Madrid

CLIENTE / COMPRADOR:
${mac?.studentName || 'Empresa Estudiante'}
------------------------------------------------
EQUIPAMIENTO / LÍNEA ADQUIRIDA:
Línea: ${title} (${mac?.optionTitle || 'Configuración estándar'})
Ubicación instalada: ${mac?.installationNaveTitle || 'Nave industrial'}
Capacidad producción: ${mac?.productionCapacityUnitsPerHour || 60} unid/hora
Plazo de montaje: 8 horas reales (Estado: ${mac?.status === 'montaje' ? 'En montaje' : 'En funcionamiento'})

Base imponible (llave en mano): ${formatNumber(basePrice)} €
IVA (21%): ${formatNumber(ivaAmount)} €
TOTAL FACTURA: ${formatNumber(totalPrice)} €
------------------------------------------------
CONDICIONES DE PAGO:
- Parte pagada al contado (entrada + IVA): ${formatNumber(downPayment)} €
- Parte pendiente de pago (saldo aplazado en pagarés): ${formatNumber(pendingBalance)} €
Forma de pago: ${mac?.paymentMethod === 'contado' ? 'Al contado' : 'Pago aplazado (24 pagarés mensuales)'}
================================================`;
    } else if (data.type === 'machinery_relocation_invoice') {
      const relInv = data.relocationInvoice || data.machineryAcquisition?.relocationInvoices?.[0] || data.machineryAcquisition?.relocationInvoice;
      const mac = data.machineryAcquisition;
      const macTitle = relInv?.machineryTitle || mac?.lineTitle || mac?.title || 'Línea de producción industrial';
      const invoiceNo = relInv?.invoiceNumber || `FACT-TRSL-2026-${(mac?.id || '301').toUpperCase()}`;
      const distanceKm = relInv?.distanceKm || 25;
      const subtotal = relInv?.subtotal || 3100;
      const ivaAmount = relInv?.ivaAmount || (subtotal * 0.21);
      const totalAmount = relInv?.totalAmount || (subtotal + ivaAmount);

      textContent = `================================================
FACTURA DE TRASLADO Y MONTAJE DE MAQUINARIA INDUSTRIAL
Nº Factura: ${invoiceNo}
Fecha: ${relInv?.issueDate ? new Date(relInv.issueDate).toLocaleDateString('es-ES') : (mac?.purchaseDate ? new Date(mac.purchaseDate).toLocaleDateString('es-ES') : '—')}
------------------------------------------------
PROVEEDOR: Logística y Montajes Industriales España S.L. (CIF: B-88442211)
CLIENTE: ${relInv?.companyName || mac?.studentName || 'Empresa estudiante'}

EQUIPO TRASLADADO: ${macTitle}
ORIGEN: ${relInv?.sourceNaveTitle || 'Nave origen'}
DESTINO: ${relInv?.targetNaveTitle || 'Nave destino'}
DISTANCIA TRAYECTO: ${distanceKm} km

1. Desmontaje técnico: ${formatNumber(relInv?.disassemblyFee || 1500)} €
2. Transporte pesado góndola (${distanceKm} km): ${formatNumber(relInv?.transportFee || 800)} €
3. Remontaje y calibración: ${formatNumber(relInv?.reassemblyFee || 1800)} €

Subtotal: ${formatNumber(subtotal)} €
IVA (21%): ${formatNumber(ivaAmount)} €
TOTAL PAGADO: ${formatNumber(totalAmount)} € (PAGADO AL CONTADO)
================================================`;
    } else if (data.type === 'obligation_statement') {
      const ob = data.obligation;
      const code = `EXT-2026-${(ob?.id || '001').toUpperCase()}`;
      const isPaid = ob?.status === 'pagado';
      const instrumentName = ob?.type === 'pagare' ? 'Pagaré mercantil' : ob?.type === 'letra_cambio' ? 'Letra de cambio' : 'Cuota de alquiler';
      const extractEmissionDate = (ob as any)?.createdAt || ob?.paidDate || ob?.dueDate;
      const formattedExtractDate = extractEmissionDate ? new Date(extractEmissionDate).toLocaleDateString('es-ES') : '';

      textContent = `================================================
EXTRACTO CONTABLE DE Pago aplazado / efecto mercantil
Nº extracto único: ${code}
Fecha de emisión extracto: ${formattedExtractDate}
------------------------------------------------
TITULAR Y DEUDOR:
${ob?.studentName || 'Empresa estudiante'}

OPERACIÓN ORIGEN:
Concepto: ${ob?.propertyTitle || 'Operación empresarial'}
Tipo de Efecto: ${instrumentName} (${ob?.installmentNumber || 1}/${ob?.totalInstallments || 1})
Vencimiento: ${ob?.dueDate ? new Date(ob.dueDate).toLocaleDateString('es-ES') : '—'}
------------------------------------------------
LIQUIDACIÓN DEL VENCIMIENTO:
Importe del Vencimiento: ${formatNumber(ob?.amount || 0)} €
Estado: ${isPaid ? `PAGADO Y ABONADO el ${ob?.paidDate ? new Date(ob.paidDate).toLocaleDateString('es-ES') : '—'}` : 'PENDIENTE DE COBRO / VENCIMIENTO'}
================================================`;
    } else if (data.type === 'loan_statement') {
      if (isLoanStatementBlocked) return;
      const loan = effectiveLoan;
      const row = data.loanInstallment || (data.installmentPeriod && loan?.schedule ? loan.schedule.find(s => s.period === data.installmentPeriod) : undefined);
      const principal = loan?.approvedAmount || loan?.offeredAmount || 0;
      const annualRate = (loan?.annualInterestRate || 4.50);

      const scheduleText = (loan?.schedule || []).map(s => 
        `Mes ${s.period} [${new Date(s.dueDate).toLocaleDateString('es-ES')}]: Cuota: ${formatNumber(s.payment)} € | Capital: ${formatNumber(s.principal)} € | Interés: ${formatNumber(s.interest)} € | Cap. Pendiente: ${formatNumber(s.pendingBalance)} €`
      ).join('\n');

      textContent = `================================================
BANCO CENTRAL HIPOTECARIO S.A.
PÓLIZA DE PRÉSTAMO HIPOTECARIO Y LIQUIDACIÓN
Nº póliza única: POL-HIP-2026-${(loan?.id || '000').toUpperCase()}
Fecha: ${new Date(loan?.createdAt || loan?.acceptedAt || (loan as any)?.fechaAprobacion || '2026-09-01T00:00:00.000Z').toLocaleDateString('es-ES')}
------------------------------------------------
PRESTATARIO / TITULAR:
${loan?.studentName || 'Estudiante'}
IBAN de Cuenta: ${loan?.studentAccount || 'ES21...'}

CONDICIONES FINANCIERAS:
Capital Concedido: ${formatNumber(principal)} €
Tipo de Interés: ${formatNumber(annualRate, 2)}% TIN
Plazo: ${loan?.termMonths || 36} Meses
Comisión Apertura (0.10%): ${formatNumber(principal * 0.001)} €

${row ? `
LIQUIDACIÓN DE CUOTA Nº ${row.period}:
Vencimiento: ${new Date(row.dueDate).toLocaleDateString('es-ES')}
- Amortización Capital: ${formatNumber(row.principal)} €
- Intereses Periodo: ${formatNumber(row.interest)} €
- TOTAL CUOTA: ${formatNumber(row.payment)} €
- Capital Pendiente tras Cuota: ${formatNumber(row.pendingBalance)} €
` : ''}
------------------------------------------------
CUADRO COMPLETO DE AMORTIZACIÓN:
${scheduleText}
================================================`;
    } else if (data.type === 'transfer_statement') {
      const tx = data.transfer;
      const code = `EXT-TX-2026-${(tx?.id || '001').toUpperCase()}`;

      textContent = `================================================
BANCO CENTRAL DEL ALUMNADO / BANCA DIGITAL
EXTRACTO OFICIAL DE MOVIMIENTO / TRANSFERENCIA BANCARIA
Nº justificante único: ${code}
Fecha de Registro: ${tx ? new Date(tx.timestamp).toLocaleString('es-ES') : new Date().toLocaleString('es-ES')}
------------------------------------------------
ORDENANTE / DEUDOR:
Titular: ${tx?.senderName || 'Titular ordenante'}
IBAN: ${tx?.senderAccount || 'ES...'}

BENEFICIARIO / RECEPTOR:
Titular: ${tx?.receiverName || 'Titular beneficiario'}
IBAN: ${tx?.receiverAccount || 'ES...'}
------------------------------------------------
DETALLES DE LA TRANSACCIÓN:
Concepto: ${tx?.concept || 'Transferencia bancaria'}
Importe Operación: ${formatNumber(tx?.amount || 0)} €
Estado Contable: EJECUTADO Y ABONADO
================================================`;
    } else if (data.type === 'payroll_payslip') {
      const vm = resolvePayrollPayslipModel(data);
      const docCodeLine = vm.documentCode
        ? `Código individual: ${vm.documentCode}${vm.collectiveCode ? ` (Colectivo: ${vm.collectiveCode})` : ''}${vm.isRetrospectiveArchive ? ' [Código de archivo retrospectivo]' : ''}`
        : `Código documental: ${vm.isPreviewMode ? 'Sin código documental (previsualización)' : 'Sin código documental asignado'}${vm.collectiveCode ? ` (Colectivo: ${vm.collectiveCode})` : ''}`;

      const companyLines = [
        `Empresa: ${vm.compName}`,
        vm.compNifCif ? `CIF / NIF: ${vm.compNifCif}` : null,
        vm.compCcc ? `C.C.C. Seg. Social: ${vm.compCcc}` : null,
        vm.compAddress ? `Domicilio: ${vm.compAddress}` : null,
        vm.compAccountNumber ? `Cuenta bancaria: ${vm.compAccountNumber}` : null
      ].filter(Boolean).join('\n');

      const employeeLines = [
        `Trabajador/a: ${vm.empName}`,
        vm.empId ? `ID trabajador: ${vm.empId}` : null,
        vm.empRoleLabel ? `Categoría / puesto: ${vm.empRoleLabel}` : null,
        vm.hireDateIso ? `Fecha de alta: ${new Date(vm.hireDateIso).toLocaleDateString('es-ES')}` : null
      ].filter(Boolean).join('\n');

      const paidLine = vm.isStrictHistorical
        ? vm.paidAt
          ? `Abonado el ${new Date(vm.paidAt).toLocaleString('es-ES')}${vm.transferId ? ` (Ref.: ${vm.transferId})` : ''}`
          : `Fecha de pago no registrada${vm.transferId ? ` (Ref.: ${vm.transferId})` : ''}`
        : 'Previsión de abono por transferencia bancaria (día 26 del mes correspondiente)';

      textContent = `================================================
${vm.isPreviewMode ? 'PREVISUALIZACIÓN ESTIMADA DE NÓMINA (PENDIENTE DE EMISIÓN OFICIAL)\n' : ''}NÓMINA INDIVIDUAL DE SALARIOS
Periodo de liquidación: ${vm.periodLabel}${vm.workedDays !== undefined && vm.totalDays !== undefined ? ` (${vm.workedDays}/${vm.totalDays} días)` : ''}
${docCodeLine}
------------------------------------------------
${companyLines}

${employeeLines}
------------------------------------------------
DEVENGOS:
A. Total devengado (sueldo bruto): ${formatNumber(vm.gross)} €

DEDUCCIONES:
- Aportaciones Seguridad Social del trabajador (tipo aplicado 6,48 %): ${formatNumber(vm.ssEmp)} €
- Retención a cuenta del IRPF (17,00 %): ${formatNumber(vm.irpf)} €
B. Total deducciones (SS + IRPF): ${formatNumber(vm.totalDeductions)} €

LÍQUIDO A PERCIBIR (SUELDO NETO): ${formatNumber(vm.net)} €
${paidLine}
------------------------------------------------
COSTE EMPRESA:
Aportación empresa SS (75,00 %): ${formatNumber(vm.ssComp)} €
Coste total empresa: ${formatNumber(vm.totalCost)} €${vm.isRetrospectiveArchive ? '\n------------------------------------------------\nNota: Código documental asignado con posterioridad a la liquidación original de noviembre de 2026 a efectos de archivo y consulta. Los importes y fechas reflejan el registro histórico original.' : ''}
================================================`;
    }

    navigator.clipboard.writeText(textContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return createPortal(
    <div className="printable-modal-backdrop fixed inset-0 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 z-50 overflow-y-auto print:static print:p-0 print:bg-white print:block">
      {/* Container - A4 Paper Sheet Styling */}
      <div className="printable-document-modal bg-white rounded-2xl max-w-3xl w-full shadow-2xl border border-slate-300 flex flex-col max-h-[92vh] overflow-hidden print:max-h-none print:shadow-none print:border-none print:w-full print:rounded-none">
        
        {/* NON-PRINTABLE TOP CONTROL BAR */}
        <div className="bg-slate-900 text-white p-4 flex items-center justify-between print:hidden shrink-0">
          <div className="flex items-center space-x-2">
            <Receipt className="w-5 h-5 text-amber-400" />
            <span className="font-bold text-sm">
              {data.type === 'obligation_statement' ? 'Extracto contable de pago aplazado' : 'Factura oficial / documento contable (vista de impresión)'}
            </span>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={handleCopyText}
              disabled={isLoanStatementBlocked}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold flex items-center space-x-1.5 transition cursor-pointer border border-slate-700 disabled:opacity-50 disabled:cursor-not-allowed"
              title="Copiar texto para ejercicios de contabilidad"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span className="hidden md:inline">{copied ? '¡Copiado!' : 'Copiar texto'}</span>
            </button>

            <button
              onClick={handleDownloadPDF}
              disabled={isDownloading || isLoanStatementBlocked}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 transition cursor-pointer shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
              title="Descargar documento directamente en archivo PDF"
            >
              {isDownloading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>{isDownloading ? 'Generando PDF...' : isScheduleLoading ? 'Cargando cuadro...' : 'Descargar PDF'}</span>
            </button>

            <button
              onClick={onClose}
              className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer text-xs font-bold"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* PRINTABLE SHEET BODY */}
        <div ref={printableRef} className="p-8 sm:p-12 overflow-y-auto font-sans text-slate-900 space-y-8 print:p-0 print:overflow-visible text-xs">
          
          {/* DOCUMENT TYPE 1: PROPERTY INVOICE */}
          {data.type === 'property_invoice' && (() => {
            const acq = data.acquisition;
            const title = acq?.propertyTitle || 'Inmueble comercial';
            const isRent = acq?.operation === 'alquiler';
            const basePrice = acq?.basePrice || 0;
            const ivaAmount = acq?.ivaAmount || 0;
            const totalPrice = acq?.totalPrice || 0;
            const downPayment = acq?.downPaymentPaid || totalPrice;
            const pendingBalance = acq?.pendingBalance || 0;
            const landPct = acq?.landPercentage || 30;
            const landValue = Number(((basePrice * landPct) / 100).toFixed(2));
            const buildingValue = Number((basePrice - landValue).toFixed(2));
            const invoiceNo = `FAC-2026-${(acq?.id || '101').replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}`;
            const issueDate = new Date(acq?.purchaseDate || (acq as any)?.fecha_compra || (acq as any)?.fechaCompra || '2026-09-01T00:00:00.000Z').toLocaleDateString('es-ES', {
              year: 'numeric', month: 'long', day: 'numeric'
            });

            return (
              <div className="space-y-8">
                
                {/* Header */}
                <div className="flex flex-col sm:flex-row justify-between items-start gap-4 border-b-2 border-slate-900 pb-6">
                  <div>
                    <div className="flex items-center space-x-2 text-slate-900 font-black text-lg tracking-tight">
                      <Building2 className="w-6 h-6 text-slate-800" />
                      <span>Inmobiliaria Polígonos de España S.A.</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Promoción, gestión e inversiones inmobiliarias
                    </p>
                    <p className="text-[10px] text-slate-400">
                      NIF: A-28009988 | Registro Mercantil de Madrid, Tomo 1420, Folio 45
                    </p>
                    <p className="text-[10px] text-slate-400">
                      Av. de la Industria 45, Polígono Industrial, 28009 Madrid
                    </p>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-300 text-right w-full sm:w-auto font-mono">
                    <span className="text-[10px] uppercase font-bold text-slate-500 block">Factura oficial única</span>
                    <span className="text-base font-extrabold text-slate-900 block">{invoiceNo}</span>
                    <span className="text-[11px] text-slate-600 block mt-1">Fecha: {issueDate}</span>
                  </div>
                </div>

                {/* Issuer & Client Info Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Datos del emisor / vendedor
                    </span>
                    <p className="font-bold text-slate-900">Inmobiliaria Polígonos de España S.A.</p>
                    <p className="text-slate-600">CIF: A-28009988</p>
                    <p className="text-slate-600">Domicilio: Av. de la Industria 45, Madrid</p>
                    <p className="text-slate-600 font-mono">IBAN cobro: ES21 0001 0002 9988 7755</p>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Datos del cliente / receptor
                    </span>
                    <p className="font-bold text-slate-900">{acq?.studentName || 'Empresa Estudiante S.L.'}</p>
                    <p className="text-slate-600">NIF/CIF: B-87654321</p>
                    <p className="text-slate-600">Titular de cuenta de explotación comercial</p>
                    <p className="text-slate-600 font-mono">Ref. adquisición: #{acq?.id || '001'}</p>
                  </div>
                </div>

                {/* Line Items Table */}
                <div className="border border-slate-300 rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-900 text-white font-bold text-[11px] uppercase tracking-wider print:bg-slate-900 print:text-white">
                        <th className="p-3">Concepto y descripción del inmueble</th>
                        <th className="p-3 text-center">Superficie</th>
                        <th className="p-3 text-right">Base imponible</th>
                        <th className="p-3 text-right">IVA (21%)</th>
                        <th className="p-3 text-right">Total importe</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-mono text-xs">
                      <tr>
                        <td className="p-3 font-sans">
                          <span className="font-bold text-slate-900 block">{title}</span>
                          <span className="text-[11px] text-slate-500 block">
                            {isRent ? 'Arrendamiento de local/nave comercial de uso empresarial' : 'Transmisión de propiedad inmobiliaria de naturaleza urbana'}
                          </span>
                          <span className="text-[10px] text-slate-400 block font-mono">
                            Ubicación: {acq?.location || 'Polígono industrial'}
                          </span>
                        </td>
                        <td className="p-3 text-center font-bold">{acq?.surfaceM2 || 150} m²</td>
                        <td className="p-3 text-right font-medium">{formatNumber(basePrice)} €</td>
                        <td className="p-3 text-right font-medium text-slate-600">{formatNumber(ivaAmount)} €</td>
                        <td className="p-3 text-right font-bold text-slate-900">{formatNumber(totalPrice)} €</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Payment Breakdown Box: Cash vs Deferred */}
                <div className="p-5 bg-amber-50 rounded-xl border border-amber-300 space-y-3 font-mono">
                  <h4 className="font-bold text-amber-900 font-sans text-xs flex items-center space-x-1.5 uppercase tracking-wider">
                    <Receipt className="w-4 h-4 text-amber-700" />
                    <span>Desglose y condiciones de pago de la compra</span>
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-sans">
                    <div className="p-3.5 bg-white rounded-lg border border-amber-200">
                      <span className="text-[10px] font-bold text-emerald-800 uppercase block mb-1">Parte pagada al contado (entrada)</span>
                      <span className="text-base font-extrabold text-emerald-900 block font-mono">{formatNumber(downPayment)} €</span>
                      <span className="text-[11px] text-slate-500 block mt-0.5">Abonado mediante transferencia bancaria inicial</span>
                    </div>

                    <div className="p-3.5 bg-white rounded-lg border border-amber-200">
                      <span className="text-[10px] font-bold text-amber-800 uppercase block mb-1">Parte pendiente de pago (saldo aplazado)</span>
                      <span className="text-base font-extrabold text-amber-900 block font-mono">{formatNumber(pendingBalance)} €</span>
                      <span className="text-[11px] text-slate-500 block mt-0.5">
                        {pendingBalance > 0 ? 'Financiado mediante efectos mercantiles / pagarés pendientes' : 'Operación 100% abonada al contado'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Property Accounting Breakdown Box */}
                {!isRent && (
                  <div className="p-4 bg-slate-100 rounded-xl border border-slate-300 space-y-2">
                    <h4 className="font-bold text-slate-900 flex items-center space-x-1 text-xs">
                      <ShieldCheck className="w-4 h-4 text-slate-700" />
                      <span>Desglose patrimonial legal y contable</span>
                    </h4>

                    <div className="grid grid-cols-2 gap-4 pt-1 font-mono text-xs">
                      <div className="p-3 bg-white rounded-lg border border-slate-200">
                        <span className="text-[10px] font-bold text-slate-500 uppercase block">Subcuenta (210) terrenos ({landPct}%)</span>
                        <span className="text-sm font-bold text-slate-900 block">{formatNumber(landValue)} €</span>
                        <span className="text-[10px] text-slate-500 font-sans">Bien no amortizable</span>
                      </div>

                      <div className="p-3 bg-white rounded-lg border border-slate-200">
                        <span className="text-[10px] font-bold text-slate-500 uppercase block">Subcuenta (211) construcciones ({100 - landPct}%)</span>
                        <span className="text-sm font-bold text-slate-900 block">{formatNumber(buildingValue)} €</span>
                        <span className="text-[10px] text-slate-500 font-sans">Amortizable linealmente (2,00% anual)</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Total Summary Footer */}
                <div className="flex justify-end pt-2">
                  <div className="w-full sm:w-80 bg-slate-900 text-white p-4 rounded-xl space-y-2 font-mono print:bg-slate-900 print:text-white border border-slate-900">
                    <div className="flex justify-between text-xs text-slate-300 print:text-slate-200">
                      <span>Base imponible:</span>
                      <span>{formatNumber(basePrice)} €</span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-300 print:text-slate-200">
                      <span>21,00% IVA soportado:</span>
                      <span>+{formatNumber(ivaAmount)} €</span>
                    </div>
                    <div className="pt-2 border-t border-slate-700 flex justify-between font-bold text-sm text-amber-400 print:text-amber-300">
                      <span>Total factura:</span>
                      <span>{formatNumber(totalPrice)} €</span>
                    </div>
                  </div>
                </div>

                <div className="pt-8 border-t border-slate-200 text-center text-[10px] text-slate-400">
                  Documento emitido electrónicamente. Código de factura único e irrepetible.
                </div>

              </div>
            );
          })()}

          {/* DOCUMENT TYPE 1B: RENTAL INSTALLMENT INVOICE */}
          {data.type === 'rental_installment_invoice' && (() => {
            const inv = data.rentalInvoice;
            const acq = data.acquisition;
            const ob = data.obligation;
            if (!inv) {
              return (
                <div className="p-8 text-center text-slate-500">
                  No se ha localizado la factura emitida para esta mensualidad de alquiler.
                </div>
              );
            }

            const periodFallback = computeRentalInstallmentPeriod(
              inv.dueDate || ob?.dueDate || inv.issueDate,
              acq?.purchaseDate,
              inv.installmentNumber
            );
            const periodLabel = inv.periodLabel || periodFallback.periodLabel;
            const periodRange = (inv.periodStartDate && inv.periodEndDate)
              ? `${formatUtcDateEs(inv.periodStartDate)} – ${formatUtcDateEs(inv.periodEndDate)}`
              : periodFallback.periodRangeLabel;
            const issueDateStr = new Date(inv.issueDate).toLocaleDateString('es-ES', {
              year: 'numeric', month: 'long', day: 'numeric'
            });
            const paidDateStr = new Date(inv.paidDate).toLocaleDateString('es-ES', {
              year: 'numeric', month: 'long', day: 'numeric'
            });
            const dueDateStr = new Date(inv.dueDate).toLocaleDateString('es-ES', {
              year: 'numeric', month: 'long', day: 'numeric'
            });

            return (
              <div className="space-y-8">
                {/* Header */}
                <div className="flex flex-col sm:flex-row justify-between items-start gap-4 border-b-2 border-slate-900 pb-6">
                  <div>
                    <div className="flex items-center space-x-2 text-slate-900 font-black text-lg tracking-tight">
                      <Building2 className="w-6 h-6 text-indigo-700" />
                      <span>{inv.landlordName || DEFAULT_LANDLORD_NAME}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Gestión patrimonial y arrendamiento de inmuebles industriales y comerciales
                    </p>
                    <p className="text-[10px] text-slate-400">
                      NIF/CIF: {inv.landlordNifCif || DEFAULT_LANDLORD_NIF} | Domicilio: {inv.landlordAddress || DEFAULT_LANDLORD_ADDRESS}
                    </p>
                  </div>

                  <div className="bg-indigo-50/70 p-4 rounded-xl border border-indigo-200 text-right w-full sm:w-auto font-mono">
                    <span className="text-[10px] uppercase font-bold text-indigo-700 block">
                      Factura mensual de arrendamiento
                    </span>
                    <span className="text-base font-extrabold text-slate-900 block">{inv.invoiceNumber}</span>
                    <span className="text-[11px] text-slate-600 block mt-1">Expedición: {issueDateStr}</span>
                    <span className="text-[10px] text-indigo-800 font-bold block mt-0.5">
                      Mensualidad {inv.installmentNumber} / {inv.totalInstallments} • {periodLabel}
                    </span>
                  </div>
                </div>

                {/* Issuer & Tenant Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Datos del arrendador / emisor
                    </span>
                    <p className="font-bold text-slate-900">{inv.landlordName || DEFAULT_LANDLORD_NAME}</p>
                    <p className="text-slate-600">NIF/CIF: {inv.landlordNifCif || DEFAULT_LANDLORD_NIF}</p>
                    <p className="text-slate-600">Domicilio: {inv.landlordAddress || DEFAULT_LANDLORD_ADDRESS}</p>
                    <p className="text-slate-600 font-mono">IBAN cobro: {inv.landlordIban || DEFAULT_LANDLORD_IBAN}</p>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Datos del arrendatario / cliente
                    </span>
                    <p className="font-bold text-slate-900">{inv.studentName}</p>
                    <p className="text-slate-600">NIF/CIF: {inv.studentNifCif || 'B-87654321'}</p>
                    <p className="text-slate-600 font-mono">Ref. contrato alquiler: #{inv.acquisitionId}</p>
                    <p className="text-slate-600 font-mono">Ref. obligación cuota: #{inv.obligationId}</p>
                  </div>
                </div>

                {/* Dates & Period Distinction Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Periodo mensual facturado</span>
                    <span className="font-bold text-indigo-900 block">{periodLabel}</span>
                    <span className="text-[10px] font-mono text-slate-500">{periodRange}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Vencimiento de cuota</span>
                    <span className="font-bold text-slate-800 block">{dueDateStr}</span>
                    <span className="text-[10px] text-slate-500">Cuota {inv.installmentNumber} de {inv.totalInstallments}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Fecha efectiva de pago</span>
                    <span className="font-bold text-emerald-800 block">{paidDateStr}</span>
                    <span className="text-[10px] text-emerald-700">Cargo confirmado</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Fecha de expedición</span>
                    <span className="font-bold text-slate-900 block">{issueDateStr}</span>
                    <span className="text-[10px] text-slate-500">Emisión tras cobro</span>
                  </div>
                </div>

                {/* Line Items Table */}
                <div className="border border-slate-300 rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-900 text-white font-bold text-[11px] uppercase tracking-wider print:bg-slate-900 print:text-white">
                        <th className="p-3">Concepto y descripción del servicio</th>
                        <th className="p-3 text-center">Periodo / Cuota</th>
                        <th className="p-3 text-right">Base imponible</th>
                        <th className="p-3 text-right">IVA ({inv.ivaRate || 21}%)</th>
                        <th className="p-3 text-right">Total importe</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-mono text-xs">
                      <tr>
                        <td className="p-3 font-sans">
                          <span className="font-bold text-slate-900 block">
                            Renta mensual de arrendamiento — {inv.propertyTitle}
                          </span>
                          <span className="text-[11px] text-slate-500 block">
                            Arrendamiento de inmueble de uso empresarial correspondiente al periodo {periodLabel} ({periodRange})
                          </span>
                          <span className="text-[10px] text-slate-400 block font-mono mt-0.5">
                            Ubicación: {inv.propertyLocation || acq?.location || 'Polígono industrial'}
                          </span>
                        </td>
                        <td className="p-3 text-center font-sans">
                          <span className="font-bold text-slate-900 block">{periodLabel}</span>
                          <span className="text-[10px] text-slate-500">Mensualidad {inv.installmentNumber}/{inv.totalInstallments}</span>
                        </td>
                        <td className="p-3 text-right font-medium">{formatNumber(inv.baseAmount)} €</td>
                        <td className="p-3 text-right font-medium text-slate-600">{formatNumber(inv.ivaAmount)} €</td>
                        <td className="p-3 text-right font-bold text-slate-900">{formatNumber(inv.totalAmount)} €</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Confirmed Payment & Legal Clarification */}
                <div className="p-5 bg-emerald-50 rounded-xl border border-emerald-200 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center space-x-2 text-emerald-900 font-bold uppercase tracking-wider">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                      <span>Factura liquidada y pagada al 100%</span>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-200/70 text-emerald-900 font-bold text-[10px] uppercase">
                      Estado: Pagada
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-slate-700">
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-bold">Forma de pago confirmada</span>
                      <span className="font-semibold">{inv.paymentMethod}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-bold">Referencia del cargo bancario</span>
                      <span className="font-mono font-semibold">{inv.transferId || 'Cargo automático confirmado'}</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-emerald-900/80 pt-1">
                    Esta factura corresponde exclusivamente a la mensualidad de renta indicada y su IVA soportado (21%). La fianza legal del contrato fue liquidada en la factura inicial del arrendamiento y no se vuelve a repercutir en las mensualidades sucesivas.
                  </p>
                </div>

                {/* Total Summary Footer */}
                <div className="flex justify-end pt-2">
                  <div className="w-full sm:w-80 bg-slate-900 text-white p-4 rounded-xl space-y-2 font-mono print:bg-slate-900 print:text-white border border-slate-900">
                    <div className="flex justify-between text-xs text-slate-300 print:text-slate-200">
                      <span>Base imponible renta:</span>
                      <span>{formatNumber(inv.baseAmount)} €</span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-300 print:text-slate-200">
                      <span>{formatNumber(inv.ivaRate || 21, 2)}% IVA soportado:</span>
                      <span>+{formatNumber(inv.ivaAmount)} €</span>
                    </div>
                    <div className="pt-2 border-t border-slate-700 flex justify-between font-bold text-sm text-amber-400 print:text-amber-300">
                      <span>Total factura:</span>
                      <span>{formatNumber(inv.totalAmount)} €</span>
                    </div>
                  </div>
                </div>

                <div className="pt-6 border-t border-slate-200 text-center text-[10px] text-slate-400">
                  Factura independiente generada automáticamente tras la confirmación del pago de la mensualidad. Código único: {inv.invoiceNumber}.
                </div>
              </div>
            );
          })()}

          {/* DOCUMENT TYPE 2: MACHINERY INVOICE */}
          {data.type === 'machinery_invoice' && (() => {
            const mac = data.machineryAcquisition;
            const title = mac?.title || mac?.lineTitle || 'Línea de producción industrial';
            const basePrice = mac?.basePrice || 0;
            const ivaAmount = mac?.ivaAmount || 0;
            const totalPrice = mac?.totalPrice || 0;
            const downPayment = mac?.downPaymentPaid || totalPrice;
            const pendingBalance = mac?.pendingBalance || 0;
            const invoiceNo = `FAC-2026-${(mac?.id || '201').replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}`;
            const issueDate = new Date(mac?.purchaseDate || (mac as any)?.fecha_compra || (mac as any)?.fechaCompra || '2026-09-01T00:00:00.000Z').toLocaleDateString('es-ES', {
              year: 'numeric', month: 'long', day: 'numeric'
            });

            return (
              <div className="space-y-8">
                
                {/* Header */}
                <div className="flex flex-col sm:flex-row justify-between items-start gap-4 border-b-2 border-slate-900 pb-6">
                  <div>
                    <div className="flex items-center space-x-2 text-slate-900 font-black text-lg tracking-tight">
                      <Wrench className="w-6 h-6 text-amber-600" />
                      <span>Maquinarias e Instalaciones Industriales S.A.</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Suministros llave en mano de líneas de producción y torneado
                    </p>
                    <p className="text-[10px] text-slate-400">
                      NIF: A-99887766 | Reg. Mercantil de Madrid, Tomo 8810, Folio 12
                    </p>
                    <p className="text-[10px] text-slate-400">
                      Polígono Industrial Central, Av. de la Tecnología 12, Madrid
                    </p>
                  </div>

                  <div className="bg-amber-50 p-4 rounded-xl border border-amber-300 text-right w-full sm:w-auto font-mono">
                    <span className="text-[10px] uppercase font-bold text-amber-800 block">Factura oficial única</span>
                    <span className="text-base font-extrabold text-slate-900 block">{invoiceNo}</span>
                    <span className="text-[11px] text-slate-600 block mt-1">Fecha: {issueDate}</span>
                  </div>
                </div>

                {/* Issuer & Client Info Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Proveedor / emisor
                    </span>
                    <p className="font-bold text-slate-900">Maquinarias e Instalaciones Industriales S.A.</p>
                    <p className="text-slate-600">CIF: A-99887766</p>
                    <p className="text-slate-600">Domicilio: Polígono Industrial Central, Madrid</p>
                    <p className="text-slate-600 font-mono">IBAN cobro: ES21 0001 0002 9988 7799</p>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Cliente / comprador
                    </span>
                    <p className="font-bold text-slate-900">{mac?.studentName || 'Empresa Estudiante'}</p>
                    <p className="text-slate-600">Ubicación instalación: {mac?.installationNaveTitle || 'Nave industrial'}</p>
                    <p className="text-slate-600 font-mono">Ref. maquinaria: #{mac?.id || '001'}</p>
                  </div>
                </div>

                {/* Line Items Table */}
                <div className="border border-slate-300 rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-900 text-white font-bold text-[11px] uppercase tracking-wider print:bg-slate-900 print:text-white">
                        <th className="p-3">Concepto y especificación de la maquinaria</th>
                        <th className="p-3 text-center">Capacidad</th>
                        <th className="p-3 text-right">Base imponible</th>
                        <th className="p-3 text-right">IVA (21%)</th>
                        <th className="p-3 text-right">Total importe</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-mono text-xs">
                      <tr>
                        <td className="p-3 font-sans">
                          <span className="font-bold text-slate-900 block">{title}</span>
                          <span className="text-[11px] text-amber-900 block font-semibold">
                            {mac?.optionTitle || 'Configuración industrial estándar'}
                          </span>
                          <span className="text-[10px] text-slate-500 block">
                            Precio llave en mano: incluye transporte, seguro de transporte y montaje completo.
                          </span>
                        </td>
                        <td className="p-3 text-center font-bold text-slate-800">{mac?.productionCapacityUnitsPerHour || 60} u/h</td>
                        <td className="p-3 text-right font-medium">{formatNumber(basePrice)} €</td>
                        <td className="p-3 text-right font-medium text-slate-600">{formatNumber(ivaAmount)} €</td>
                        <td className="p-3 text-right font-bold text-slate-900">{formatNumber(totalPrice)} €</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Assembly and Delivery Notice */}
                <div className="p-4 bg-amber-50 rounded-xl border border-amber-200 flex items-start gap-3">
                  <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-amber-950">
                    <strong className="block font-extrabold text-amber-900">Plazo oficial de montaje de 8 horas reales:</strong>
                    La maquinaria se entrega en régimen de montaje con un periodo garantizado de 8 horas reales desde la compra antes de estar 100% operativa. Estado actual: <span className="font-bold uppercase text-amber-800">{mac?.status === 'montaje' ? 'En montaje' : 'En funcionamiento / operativa'}</span>.
                  </div>
                </div>

                {/* Payment Breakdown Box */}
                <div className="p-5 bg-slate-50 rounded-xl border border-slate-300 space-y-3 font-mono">
                  <h4 className="font-bold text-slate-900 font-sans text-xs flex items-center space-x-1.5 uppercase tracking-wider">
                    <Receipt className="w-4 h-4 text-slate-700" />
                    <span>Condiciones y desglose de pago</span>
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-sans">
                    <div className="p-3.5 bg-white rounded-lg border border-slate-200">
                      <span className="text-[10px] font-bold text-emerald-800 uppercase block mb-1">Parte pagada al contado (entrada + IVA)</span>
                      <span className="text-base font-extrabold text-emerald-900 block font-mono">{formatNumber(downPayment)} €</span>
                      <span className="text-[11px] text-slate-500 block mt-0.5">Abonado en cuenta al formalizar la compra</span>
                    </div>

                    <div className="p-3.5 bg-white rounded-lg border border-slate-200">
                      <span className="text-[10px] font-bold text-amber-800 uppercase block mb-1">Parte pendiente de pago (saldo aplazado en pagarés)</span>
                      <span className="text-base font-extrabold text-amber-900 block font-mono">{formatNumber(pendingBalance)} €</span>
                      <span className="text-[11px] text-slate-500 block mt-0.5">
                        {pendingBalance > 0 ? 'Financiado en 24 pagarés mensuales de vencimiento automático' : 'Sin saldo pendiente / pago al contado'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Total Summary Footer */}
                <div className="flex justify-end pt-2">
                  <div className="w-full sm:w-80 bg-slate-900 text-white p-4 rounded-xl space-y-2 font-mono print:bg-slate-900 print:text-white border border-slate-900">
                    <div className="flex justify-between text-xs text-slate-300 print:text-slate-200">
                      <span>Base imponible llave en mano:</span>
                      <span>{formatNumber(basePrice)} €</span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-300 print:text-slate-200">
                      <span>21,00% IVA soportado:</span>
                      <span>+{formatNumber(ivaAmount)} €</span>
                    </div>
                    <div className="pt-2 border-t border-slate-700 flex justify-between font-bold text-sm text-amber-400 print:text-amber-300">
                      <span>Total factura:</span>
                      <span>{formatNumber(totalPrice)} €</span>
                    </div>
                  </div>
                </div>

                <div className="pt-8 border-t border-slate-200 text-center text-[10px] text-slate-400">
                  Documento emitido electrónicamente. Código de factura único e irrepetible.
                </div>

              </div>
            );
          })()}

          {/* MACHINERY RELOCATION INVOICE VIEW */}
          {data.type === 'machinery_relocation_invoice' && (() => {
            const relInv = data.relocationInvoice || data.machineryAcquisition?.relocationInvoices?.[0] || data.machineryAcquisition?.relocationInvoice;
            const mac = data.machineryAcquisition;
            const macTitle = relInv?.machineryTitle || mac?.lineTitle || mac?.title || 'Línea de producción industrial';
            const invoiceNo = relInv?.invoiceNumber || `FACT-TRSL-2026-${(mac?.id || '301').replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}`;
            const issueDate = relInv?.issueDate ? new Date(relInv.issueDate).toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' }) : new Date().toLocaleDateString('es-ES');
            
            const distanceKm = relInv?.distanceKm || 25;
            const disassemblyFee = relInv?.disassemblyFee || 1500;
            const transportFee = relInv?.transportFee || 800;
            const reassemblyFee = relInv?.reassemblyFee || 1800;
            const subtotal = relInv?.subtotal || (disassemblyFee + transportFee + reassemblyFee);
            const ivaAmount = relInv?.ivaAmount || (subtotal * 0.21);
            const totalAmount = relInv?.totalAmount || (subtotal + ivaAmount);

            return (
              <div className="space-y-8">
                {/* Header */}
                <div className="flex flex-col sm:flex-row justify-between items-start gap-4 border-b-2 border-slate-900 pb-6">
                  <div>
                    <div className="flex items-center space-x-2 text-slate-900 font-black text-lg tracking-tight">
                      <Truck className="w-6 h-6 text-indigo-600" />
                      <span>Logística y Montajes Industriales España S.L.</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Especialistas en desmontaje, transporte pesado y remontaje de maquinaria
                    </p>
                    <p className="text-[10px] text-slate-400">
                      NIF: B-88442211 | Reg. Mercantil de Madrid, Tomo 9102, Folio 45
                    </p>
                    <p className="text-[10px] text-slate-400">
                      Polígono Industrial Sur, Av. de la Logística 88, Madrid
                    </p>
                  </div>

                  <div className="bg-indigo-50 p-4 rounded-xl border border-indigo-300 text-right w-full sm:w-auto font-mono">
                    <span className="text-[10px] uppercase font-bold text-indigo-800 block">Factura de traslado y servicios</span>
                    <span className="text-base font-extrabold text-slate-900 block">{invoiceNo}</span>
                    <span className="text-[11px] text-slate-600 block mt-1">Fecha: {issueDate}</span>
                  </div>
                </div>

                {/* Issuer & Client Info Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Proveedor del servicio logístico
                    </span>
                    <p className="font-bold text-slate-900">Logística y Montajes Industriales España S.L.</p>
                    <p className="text-slate-600">CIF: B-88442211</p>
                    <p className="text-slate-600">Servicio: Reubicación de equipos pesados</p>
                    <p className="text-slate-600 font-mono">IBAN cobro: ES44 2100 0088 9911 2233</p>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Cliente / titular de la maquinaria
                    </span>
                    <p className="font-bold text-slate-900">{relInv?.companyName || mac?.studentName || 'Empresa Estudiante'}</p>
                    <p className="text-slate-600 font-mono">CIF/NIF: {relInv?.cifNif || 'B-99887766'}</p>
                    <p className="text-slate-600">Maquinaria trasladada: <strong>{macTitle}</strong></p>
                  </div>
                </div>

                {/* Route detail */}
                <div className="p-4 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-2">
                  <span className="text-[10px] font-extrabold uppercase text-indigo-900 tracking-wider block">Detalle de la ruta y trayecto</span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <span className="text-[10px] text-slate-500 uppercase block font-bold">Nave de origen</span>
                      <span className="font-bold text-slate-900">{relInv?.sourceNaveTitle || mac?.installationNaveTitle || 'Nave de origen'}</span>
                      <span className="text-[11px] text-slate-500 block">{relInv?.sourceLocation || 'Instalación de origen'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 uppercase block font-bold">Nave de destino</span>
                      <span className="font-bold text-slate-900">{relInv?.targetNaveTitle || mac?.relocationTargetNaveTitle || 'Nave de destino'}</span>
                      <span className="text-[11px] text-slate-500 block">{relInv?.targetLocation || 'Instalación de destino'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 uppercase block font-bold">Distancia estimada</span>
                      <span className="font-bold text-indigo-900 font-mono text-sm">{distanceKm} km</span>
                      <span className="text-[11px] text-slate-500 block">Transporte en góndola especial</span>
                    </div>
                  </div>
                </div>

                {/* Line Items Table */}
                <div className="border border-slate-300 rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-900 text-white font-bold text-[11px] uppercase tracking-wider">
                        <th className="p-3">Concepto y desglose técnico del servicio</th>
                        <th className="p-3 text-right">Importe neto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-mono text-xs">
                      <tr>
                        <td className="p-3 font-sans">
                          <span className="font-bold text-slate-900 block">1. Desmontaje y desacople técnico de maquinaria</span>
                          <span className="text-[11px] text-slate-500 block">
                            Desconexión de acometidas eléctricas, desacople hidráulico, etiquetado de piezas y embalaje industrial.
                          </span>
                        </td>
                        <td className="p-3 text-right font-medium">{formatNumber(disassemblyFee)} €</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-sans">
                          <span className="font-bold text-slate-900 block">2. Transporte especial de gran tonelaje ({distanceKm} km)</span>
                          <span className="text-[11px] text-slate-500 block">
                            Carga con grúa de gran tonelaje, flete en camión góndola de piso bajo y seguro de transporte pesado.
                          </span>
                        </td>
                        <td className="p-3 text-right font-medium">{formatNumber(transportFee)} €</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-sans">
                          <span className="font-bold text-slate-900 block">3. Remontaje, nivelación y calibración en nave de destino</span>
                          <span className="text-[11px] text-slate-500 block">
                            Descarga, colocación en solera, alineación de ejes, conexionado eléctrico y prueba de puesta a punto.
                          </span>
                        </td>
                        <td className="p-3 text-right font-medium">{formatNumber(reassemblyFee)} €</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Payment Status Banner */}
                <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-300 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                    <div className="text-xs text-emerald-950">
                      <strong className="block font-extrabold text-emerald-900">Pagado al contado por transferencia bancaria:</strong>
                      El importe total del servicio ha sido abonado íntegramente mediante cargo en la cuenta bancaria de la empresa.
                    </div>
                  </div>
                  <span className="px-3 py-1 bg-emerald-700 text-white font-extrabold text-xs uppercase rounded-full shrink-0">
                    Pagado
                  </span>
                </div>

                {/* Total Summary Footer */}
                <div className="flex justify-end pt-2">
                  <div className="w-full sm:w-80 bg-slate-900 text-white p-4 rounded-xl space-y-2 font-mono border border-slate-900">
                    <div className="flex justify-between text-xs text-slate-300">
                      <span>Subtotal servicios logísticos:</span>
                      <span>{formatNumber(subtotal)} €</span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-300">
                      <span>21,00% IVA soportado:</span>
                      <span>+{formatNumber(ivaAmount)} €</span>
                    </div>
                    <div className="pt-2 border-t border-slate-700 flex justify-between font-bold text-sm text-indigo-300">
                      <span>Total factura:</span>
                      <span>{formatNumber(totalAmount)} €</span>
                    </div>
                  </div>
                </div>

                <div className="pt-8 border-t border-slate-200 text-center text-[10px] text-slate-400">
                  Documento fiscal emitido conforme a la normativa de transporte de mercancías e instalaciones industriales.
                </div>
              </div>
            );
          })()}

          {/* DOCUMENT TYPE: VEHICLE INVOICE */}
          {data.type === 'vehicle_invoice' && (() => {
            const veh = data.vehicle;
            const title = veh?.title || 'Vehículo comercial de empresa';
            const basePrice = veh?.basePrice || 0;
            const ivaAmount = veh?.ivaAmount || (basePrice * 0.21);
            const totalPrice = veh?.totalPrice || (basePrice + ivaAmount);
            const invoiceNo = `FAC-VEH-2026-${(veh?.id || '301').replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}`;
            const issueDate = new Date(veh?.purchaseDate || (veh as any)?.fecha_compra || (veh as any)?.fechaCompra || '2026-09-01T00:00:00.000Z').toLocaleDateString('es-ES', {
              year: 'numeric', month: 'long', day: 'numeric'
            });

            return (
              <div className="space-y-8">
                {/* Header */}
                <div className="flex flex-col sm:flex-row justify-between items-start gap-4 border-b-2 border-slate-900 pb-6">
                  <div>
                    <div className="flex items-center space-x-2 text-slate-900 font-black text-lg tracking-tight">
                      <Truck className="w-6 h-6 text-blue-700" />
                      <span>Concesionario y Motor Industrial S.A.</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Venta y distribución oficial de vehículos industriales, camiones y furgonetas
                    </p>
                    <p className="text-[10px] text-slate-400">
                      NIF: A-77665544 | Reg. Mercantil de Madrid, Tomo 7710, Folio 45
                    </p>
                    <p className="text-[10px] text-slate-400">
                      Vía Automoción 88, 28052 Madrid
                    </p>
                  </div>

                  <div className="bg-blue-50 p-4 rounded-xl border border-blue-200 text-right w-full sm:w-auto font-mono">
                    <span className="text-[10px] uppercase font-bold text-blue-800 block">Factura comercial venta vehículo</span>
                    <span className="text-base font-extrabold text-slate-900 block">{invoiceNo}</span>
                    <span className="text-[11px] text-slate-600 block mt-1">
                      Fecha: {issueDate}
                    </span>
                  </div>
                </div>

                {/* Parties Info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Emisor / vendedor
                    </span>
                    <p className="font-bold text-slate-900">Concesionario y Motor Industrial S.A.</p>
                    <p className="text-slate-600">NIF: A-77665544</p>
                    <p className="text-slate-600">Domicilio: Vía Automoción 88, Madrid</p>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Cliente / adquirente
                    </span>
                    <p className="font-bold text-slate-900">{veh?.studentName || data.studentName || 'Empresa Compradora'}</p>
                    <p className="text-slate-600 font-mono">ID alumno: #{veh?.studentId || '1'}</p>
                    <p className="text-slate-600">Forma de pago: <span className="font-bold text-slate-900 capitalize">{veh?.paymentMethod === 'contado' ? 'Al contado (transferencia)' : 'Financiado / aplazado'}</span></p>
                  </div>
                </div>

                {/* Concept breakdown */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-900 text-white font-bold text-[11px] uppercase tracking-wider">
                        <th className="p-3">Concepto / descripción del vehículo</th>
                        <th className="p-3 text-center">Tipo</th>
                        <th className="p-3 text-right">Base imponible</th>
                        <th className="p-3 text-right">IVA (21%)</th>
                        <th className="p-3 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs">
                      <tr>
                        <td className="p-3">
                          <p className="font-bold text-slate-900">{title}</p>
                          <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                            Matrícula / bastidor: VE-2026-{(veh?.id || '301').toUpperCase()}
                          </p>
                        </td>
                        <td className="p-3 text-center font-mono capitalize">
                          {veh?.vehicleType === 'camion_trailer' ? 'Camión tráiler' : veh?.vehicleType === 'carretilla_elevadora' ? 'Carretilla elevadora' : 'Furgoneta / coche'}
                        </td>
                        <td className="p-3 text-right font-mono font-semibold">{formatNumber(basePrice)} €</td>
                        <td className="p-3 text-right font-mono text-slate-600">{formatNumber(ivaAmount)} €</td>
                        <td className="p-3 text-right font-mono font-bold text-slate-900">{formatNumber(totalPrice)} €</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Totals box */}
                <div className="flex justify-end">
                  <div className="w-full sm:w-80 bg-slate-900 text-white p-4 rounded-xl space-y-2 font-mono border border-slate-900">
                    <div className="flex justify-between text-xs text-slate-300">
                      <span>Base imponible:</span>
                      <span>{formatNumber(basePrice)} €</span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-300">
                      <span>IVA (21% soportado):</span>
                      <span>{formatNumber(ivaAmount)} €</span>
                    </div>
                    <div className="pt-2 border-t border-slate-700 flex justify-between font-bold text-sm text-blue-300">
                      <span>Total factura:</span>
                      <span>{formatNumber(totalPrice)} €</span>
                    </div>
                  </div>
                </div>

                <div className="pt-8 border-t border-slate-200 text-center text-[10px] text-slate-400">
                  Documento fiscal y factura de adquisición emitida electrónicamente conforme al reglamento de facturación vigente.
                </div>
              </div>
            );
          })()}

          {/* DOCUMENT TYPE 3: OBLIGATION STATEMENT (EXTRACTO DE PAGO) */}
          {data.type === 'obligation_statement' && (() => {
            const ob = data.obligation;
            const extractNo = `EXT-2026-${(ob?.id || '001').replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}`;
            const isPaid = ob?.status === 'pagado';
            const instrumentName = ob?.type === 'pagare' ? 'Pagaré mercantil' : ob?.type === 'letra_cambio' ? 'Letra de cambio' : 'Cuota de alquiler';
            const extractEmissionDate = (ob as any)?.createdAt || ob?.paidDate || ob?.dueDate;
            const formattedExtractDate = extractEmissionDate ? new Date(extractEmissionDate).toLocaleDateString('es-ES') : '';

            return (
              <div className="space-y-8">
                
                {/* Header */}
                <div className="flex flex-col sm:flex-row justify-between items-start gap-4 border-b-2 border-slate-900 pb-6">
                  <div>
                    <div className="flex items-center space-x-2 text-slate-900 font-black text-lg tracking-tight">
                      <FileText className="w-6 h-6 text-indigo-700" />
                      <span>Tenedor de Efectos y Servicios Financieros S.A.</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Gestión contable de efectos mercantiles y compromisos de pago aplazado
                    </p>
                    <p className="text-[10px] text-slate-400">
                      NIF: A-28001122 | Registro Mercantil de Madrid, Tomo 9912, Folio 30
                    </p>
                  </div>

                  <div className="bg-indigo-50 p-4 rounded-xl border border-indigo-200 text-right w-full sm:w-auto font-mono">
                    <span className="text-[10px] uppercase font-bold text-indigo-800 block">Extracto contable único</span>
                    <span className="text-base font-extrabold text-slate-900 block">{extractNo}</span>
                    <span className="text-[11px] text-slate-600 block mt-1">
                      Fecha extracto: {formattedExtractDate}
                    </span>
                  </div>
                </div>

                {/* Issuer & Client Info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Tenedor del efecto / beneficiario
                    </span>
                    <p className="font-bold text-slate-900">Tenedor de Efectos Comerciales S.A.</p>
                    <p className="text-slate-600">NIF: A-28001122</p>
                    <p className="text-slate-600 font-mono">Cuenta cobro: ES21 0001 0002 9988 7755</p>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Deudor / titular de la empresa
                    </span>
                    <p className="font-bold text-slate-900">{ob?.studentName || 'Empresa Estudiante'}</p>
                    <p className="text-slate-600">Estado vencimiento: <span className={`font-bold ${isPaid ? 'text-emerald-700' : 'text-amber-700'}`}>{isPaid ? 'Pagado y liquidado' : 'Pendiente de cobro'}</span></p>
                  </div>
                </div>

                {/* Extract Detail Box */}
                <div className="border border-slate-300 rounded-xl p-5 bg-slate-50 space-y-4">
                  <h3 className="font-bold text-slate-900 uppercase text-xs tracking-wider border-b border-slate-200 pb-2 flex items-center justify-between">
                    <span>Detalle del vencimiento aplazado</span>
                    <span className="text-[10px] font-mono text-slate-500">Ref. obligación: #{ob?.id}</span>
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 font-mono text-xs">
                    <div className="bg-white p-3.5 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-400 font-sans uppercase block">Operación origen</span>
                      <span className="text-xs font-bold text-slate-900 block mt-0.5">{ob?.propertyTitle || 'Adquisición de activo'}</span>
                    </div>

                    <div className="bg-white p-3.5 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-400 font-sans uppercase block">Tipo de efecto / cuota</span>
                      <span className="text-xs font-bold text-slate-900 block mt-0.5">
                        {instrumentName} {ob?.installmentNumber ? `(${ob.installmentNumber}/${ob.totalInstallments || 24})` : ''}
                      </span>
                    </div>

                    <div className="bg-white p-3.5 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-400 font-sans uppercase block">Fecha de vencimiento</span>
                      <span className="text-xs font-bold text-slate-900 block mt-0.5">
                        {ob?.dueDate ? new Date(ob.dueDate).toLocaleDateString('es-ES') : '—'}
                      </span>
                    </div>
                  </div>

                  <div className="bg-white p-4 rounded-lg border border-slate-200 flex justify-between items-center font-mono">
                    <div>
                      <span className="text-xs font-sans font-bold text-slate-800 block">Importe del extracto / vencimiento:</span>
                      <span className="text-[10px] text-slate-500 font-sans">
                        {isPaid ? (ob?.paidDate ? `Abonado en cuenta el ${new Date(ob.paidDate).toLocaleDateString('es-ES')}` : 'Abonado en cuenta') : 'Cargo programado mediante vencimiento automático'}
                      </span>
                    </div>
                    <span className={`text-lg font-extrabold px-3 py-1 rounded-lg border ${isPaid ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-amber-900 bg-amber-50 border-amber-300'}`}>
                      {formatNumber(ob?.amount || 0)} €
                    </span>
                  </div>
                </div>

                <div className="pt-8 border-t border-slate-200 text-center text-[10px] text-slate-400">
                  Extracto oficial emitido con código único e irrepetible. Válido a efectos de comprobación contable.
                </div>

              </div>
            );
          })()}

          {/* DOCUMENT TYPE 4: BANK LOAN STATEMENT / CONTRACT */}
          {data.type === 'loan_statement' && (() => {
            const loan = effectiveLoan;
            const row = data.loanInstallment || (data.installmentPeriod && loan?.schedule ? loan.schedule.find(s => s.period === data.installmentPeriod) : undefined);
            const principal = loan?.approvedAmount || loan?.offeredAmount || 0;
            const openingFee = Number((principal * 0.001).toFixed(2));
            const netDisbursed = Number((principal - openingFee).toFixed(2));
            const annualRate = (loan?.annualInterestRate || 4.50);

            const schedule: AmortizationRow[] = (loan?.schedule && loan.schedule.length > 0)
              ? loan.schedule
              : [];

            return (
              <div className="space-y-8">
                
                {/* Header */}
                <div className="flex flex-col sm:flex-row justify-between items-start gap-4 border-b-2 border-slate-900 pb-6">
                  <div>
                    <div className="flex items-center space-x-2 text-slate-900 font-black text-lg tracking-tight">
                      <Landmark className="w-6 h-6 text-emerald-800" />
                      <span>Banco Central Hipotecario S.A.</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Departamento de riesgos y crédito hipotecario empresarial
                    </p>
                    <p className="text-[10px] text-slate-400">
                      NIF: A-88776655 | Reg. Mercantil de Madrid, Tomo 12450, Folio 88
                    </p>
                  </div>

                  <div className="bg-emerald-50 p-4 rounded-xl border border-emerald-300 text-right w-full sm:w-auto font-mono">
                    <span className="text-[10px] uppercase font-bold text-emerald-800 block">Póliza de préstamo única</span>
                    <span className="text-base font-extrabold text-slate-900 block">POL-HIP-2026-{(loan?.id || '001').replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}</span>
                    <span className="text-[11px] text-slate-600 block mt-1">
                      Fecha operación: {new Date(loan?.createdAt || loan?.acceptedAt || (loan as any)?.fechaAprobacion || '2026-09-01T00:00:00.000Z').toLocaleDateString('es-ES')}
                    </span>
                  </div>
                </div>

                {/* Loan Borrower Details & Account Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Entidad bancaria financiadora
                    </span>
                    <p className="font-bold text-slate-900">Banco Central Hipotecario S.A.</p>
                    <p className="text-slate-600">NIF: A-88776655</p>
                    <p className="text-slate-600 font-mono">Cuenta emisora fondo: ES21 0001 0002 9988 7700</p>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Prestatario / titular de la operación
                    </span>
                    <p className="font-bold text-slate-900">{loan?.studentName || 'Empresa Estudiante'}</p>
                    <p className="text-slate-600 font-mono">IBAN abono/adeudo: {loan?.studentAccount || 'ES21...'}</p>
                    <p className="text-slate-600">Estado de operación: <span className="font-bold text-emerald-700">Activo y concedido</span></p>
                  </div>
                </div>

                {/* Financial Terms Summary Box */}
                <div className="border border-slate-300 rounded-xl p-5 bg-slate-50 space-y-4">
                  <h3 className="font-bold text-slate-900 uppercase text-xs tracking-wider border-b border-slate-200 pb-2">
                    Condiciones financieras y estructura de la póliza
                  </h3>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 font-mono text-xs">
                    <div className="bg-white p-3 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-400 font-sans uppercase block">Capital concedido</span>
                      <span className="text-sm font-bold text-slate-900">{formatNumber(principal)} €</span>
                    </div>

                    <div className="bg-white p-3 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-400 font-sans uppercase block">Tipo de interés (TIN)</span>
                      <span className="text-sm font-bold text-slate-900">{formatNumber(annualRate, 2)}%</span>
                    </div>

                    <div className="bg-white p-3 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-400 font-sans uppercase block">Plazo amortización</span>
                      <span className="text-sm font-bold text-slate-900">{loan?.termMonths || 36} Meses</span>
                    </div>

                    <div className="bg-white p-3 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-400 font-sans uppercase block">Comisión apertura</span>
                      <span className="text-sm font-bold text-slate-900">{formatNumber(openingFee)} €</span>
                    </div>
                  </div>
                </div>

                {/* CUADRO COMPLETO DE AMORTIZACIÓN DEL PRÉSTAMO */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between border-b-2 border-slate-900 pb-2">
                    <div className="flex items-center space-x-2">
                      <Calculator className="w-4 h-4 text-emerald-800 shrink-0" />
                      <h3 className="font-extrabold text-slate-900 uppercase text-xs tracking-wider">
                        Cuadro completo de amortización (sistema francés)
                      </h3>
                    </div>
                  </div>

                  {isScheduleLoading ? (
                    <div className="py-8 border border-slate-200 rounded-xl flex items-center justify-center gap-2 text-xs text-slate-500 bg-slate-50">
                      <RefreshCw className="w-4 h-4 animate-spin text-emerald-700" />
                      <span>Cargando cuadro de amortización completo...</span>
                    </div>
                  ) : scheduleLoadError ? (
                    <div className="py-6 px-4 border border-rose-200 rounded-xl bg-rose-50 text-center space-y-2.5">
                      <div className="flex items-center justify-center gap-2 text-rose-700 font-bold text-xs">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>{scheduleLoadError}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setScheduleRetryTick((t) => t + 1)}
                        className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Reintentar</span>
                      </button>
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-slate-300 rounded-xl">
                      <table className="w-full text-left text-[11px] border-collapse">
                        <thead>
                          <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-300 uppercase text-[10px]">
                            <th className="py-2 px-2 text-center w-10">N.º</th>
                            <th className="py-2 px-2.5">Vencimiento</th>
                            <th className="py-2 px-2.5 text-right">Cuota total</th>
                            <th className="py-2 px-2.5 text-right">Capital</th>
                            <th className="py-2 px-2.5 text-right">Intereses</th>
                            <th className="py-2 px-2.5 text-right">Cap. pendiente</th>
                            <th className="py-2 px-2 text-center w-20">Estado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 font-mono text-slate-800 text-[10.5px]">
                          {schedule.map((sRow) => (
                            <tr key={sRow.period} className={sRow.period % 2 === 0 ? 'bg-slate-50/60' : 'bg-white'}>
                              <td className="py-1.5 px-2 text-center font-bold text-slate-600">{sRow.period}</td>
                              <td className="py-1.5 px-2.5 font-sans">{new Date(sRow.dueDate).toLocaleDateString('es-ES')}</td>
                              <td className="py-1.5 px-2.5 text-right font-bold text-slate-900">{formatNumber(sRow.payment)} €</td>
                              <td className="py-1.5 px-2.5 text-right text-emerald-800 font-medium">{formatNumber(sRow.principal)} €</td>
                              <td className="py-1.5 px-2.5 text-right text-amber-800">{formatNumber(sRow.interest)} €</td>
                              <td className="py-1.5 px-2.5 text-right font-bold text-slate-900">{formatNumber(sRow.pendingBalance)} €</td>
                              <td className="py-1.5 px-2 text-center font-sans text-[9.5px]">
                                {sRow.paid ? (
                                  <span className="inline-block px-1.5 py-0.5 bg-emerald-100 text-emerald-800 rounded font-bold">Pagado</span>
                                ) : (
                                  <span className="inline-block px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded font-medium">Pendiente</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="pt-8 border-t border-slate-200 text-center text-[10px] text-slate-400">
                  Documentación bancaria oficial simulada.
                </div>

              </div>
            );
          })()}

          {/* DOCUMENT TYPE 5: BANK TRANSFER / MOVEMENT STATEMENT */}
          {data.type === 'transfer_statement' && (() => {
            const tx = data.transfer;
            const code = `EXT-TX-2026-${(tx?.id || '001').toUpperCase()}`;

            return (
              <div className="space-y-8">
                {/* Header */}
                <div className="flex flex-col sm:flex-row justify-between items-start gap-4 border-b-2 border-slate-900 pb-6">
                  <div>
                    <div className="flex items-center space-x-2 text-slate-900 font-black text-lg tracking-tight">
                      <Landmark className="w-6 h-6 text-indigo-700" />
                      <span>Banco Central del Alumnado</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Sistema integrado de transferencias y pagos automáticos
                    </p>
                    <p className="text-[10px] text-slate-400">
                      Entidad bancaria central del sistema educativo comercial
                    </p>
                  </div>

                  <div className="bg-indigo-50 p-4 rounded-xl border border-indigo-200 text-right w-full sm:w-auto font-mono">
                    <span className="text-[10px] uppercase font-bold text-indigo-800 block">Extracto bancario oficial</span>
                    <span className="text-base font-extrabold text-slate-900 block">{code}</span>
                    <span className="text-[11px] text-slate-600 block mt-1">
                      Fecha: {tx ? new Date(tx.timestamp).toLocaleString('es-ES') : new Date().toLocaleString('es-ES')}
                    </span>
                  </div>
                </div>

                {/* Sender & Receiver Info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Cuenta ordenante
                    </span>
                    <p className="font-bold text-slate-900">{tx?.senderName || 'Ordenante'}</p>
                    <p className="text-slate-600 font-mono text-xs">{tx?.senderAccount || 'ES21...'}</p>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Cuenta beneficiaria
                    </span>
                    <p className="font-bold text-slate-900">{tx?.receiverName || 'Beneficiario'}</p>
                    <p className="text-slate-600 font-mono text-xs">{tx?.receiverAccount || 'ES21...'}</p>
                  </div>
                </div>

                {/* Transaction Detail Box */}
                <div className="border border-slate-300 rounded-xl p-5 bg-slate-50 space-y-4">
                  <h3 className="font-bold text-slate-900 uppercase text-xs tracking-wider border-b border-slate-200 pb-2 flex justify-between">
                    <span>Concepto y detalles de la liquidación</span>
                    <span className="text-[10px] font-mono text-slate-500">Estado: Liquidado y ejecutado</span>
                  </h3>

                  <div className="bg-white p-4 rounded-lg border border-slate-200 font-mono text-xs space-y-2">
                    <div className="text-slate-700">
                      <span className="font-bold font-sans text-slate-500 text-[11px] block uppercase">Concepto de la operación:</span>
                      <p className="text-sm font-semibold text-slate-900 mt-1">"{tx?.concept}"</p>
                    </div>
                  </div>

                  <div className="bg-white p-4 rounded-lg border border-slate-200 flex justify-between items-center font-mono">
                    <div>
                      <span className="text-xs font-sans font-bold text-slate-800 block">Importe total transacción:</span>
                      <span className="text-[10px] text-slate-500 font-sans">Movimiento bancario procesado correctamente</span>
                    </div>
                    <span className="text-xl font-extrabold px-3 py-1.5 rounded-lg border text-emerald-800 bg-emerald-50 border-emerald-300">
                      {formatNumber(tx?.amount || 0)} €
                    </span>
                  </div>
                </div>

                <div className="pt-8 border-t border-slate-200 text-center text-[10px] text-slate-400">
                  Documento y justificante de liquidación bancaria emitida electrónicamente.
                </div>
              </div>
            );
          })()}

          {/* DOCUMENT TYPE 6: OFFICIAL PAYROLL PAYSLIP */}
          {data.type === 'payroll_payslip' && (() => {
            const vm = resolvePayrollPayslipModel(data);
            const hireDateStr = vm.hireDateIso
              ? new Date(vm.hireDateIso).toLocaleDateString('es-ES')
              : undefined;
            const hireDayNum = vm.hireDateIso
              ? (() => {
                  const p = String(vm.hireDateIso).split('T')[0].split('-');
                  const day = parseInt(p[2] || '', 10);
                  return Number.isFinite(day) ? day : undefined;
                })()
              : undefined;
            const paidAtStr = vm.paidAt
              ? new Date(vm.paidAt).toLocaleString('es-ES', {
                  year: 'numeric',
                  month: '2-digit',
                  day: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit'
                })
              : undefined;
            const issuedAtStr = vm.documentIssuedAt
              ? new Date(vm.documentIssuedAt).toLocaleDateString('es-ES', {
                  year: 'numeric',
                  month: '2-digit',
                  day: '2-digit'
                })
              : undefined;

            return (
              <div className="space-y-6">
                {/* Preview banner (Mode A only) */}
                {vm.isPreviewMode && (
                  <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-2.5 text-xs text-amber-950 flex items-start gap-2.5">
                    <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold block">Previsualización estimada del mes en curso (pendiente de emisión oficial)</span>
                      <span className="text-[11px] text-amber-800">
                        Los importes mostrados son una estimación previa según la ficha activa actual y carecen de código documental emitido.
                      </span>
                    </div>
                  </div>
                )}

                {/* Header */}
                <div className="flex flex-col sm:flex-row justify-between items-start gap-4 border-b-2 border-slate-900 pb-5">
                  <div>
                    <div className="flex items-center space-x-2 text-slate-900 font-black text-lg tracking-tight">
                      <Receipt className="w-6 h-6 text-blue-700" />
                      <span>Nómina individual de salarios</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 font-mono">
                      Recibo de salarios • Liquidación salarial de la simulación contable
                    </p>

                    {/* Documentary Code Identification */}
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
                      {vm.documentCode ? (
                        <span className="font-mono font-bold px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-900 border border-slate-300">
                          Cód. ind.: {vm.documentCode}
                        </span>
                      ) : (
                        <span className="font-mono px-2.5 py-0.5 rounded-md bg-slate-50 text-slate-500 border border-slate-200">
                          {vm.isPreviewMode ? 'Sin código documental (previsualización)' : 'Sin código documental asignado'}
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

                      {vm.documentCode && !vm.isRetrospectiveArchive && issuedAtStr && (
                        <span className="text-slate-500 font-mono">
                          Emitido el {issuedAtStr}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="bg-blue-50 p-3.5 rounded-xl border border-blue-200 text-right w-full sm:w-auto font-mono">
                    <span className="text-[10px] uppercase font-bold text-blue-800 block">Periodo de liquidación</span>
                    <span className="text-sm font-extrabold text-slate-900 block capitalize">{vm.periodLabel}</span>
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

                {/* Company & Employee Data Grid (Strictly stored/captured data, zero invented placeholders) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block border-b border-slate-200 pb-1">
                      Datos de la empresa
                    </span>
                    <p className="font-bold text-slate-900">{vm.compName}</p>
                    {vm.compNifCif && (
                      <p className="text-slate-600">CIF / NIF: <span className="font-mono">{vm.compNifCif}</span></p>
                    )}
                    {vm.compCcc && (
                      <p className="text-slate-600">C.C.C. Seg. Social: <span className="font-mono">{vm.compCcc}</span></p>
                    )}
                    {vm.compAddress && (
                      <p className="text-slate-600">Domicilio: {vm.compAddress}</p>
                    )}
                    {vm.compAccountNumber && (
                      <p className="text-slate-600">Cuenta bancaria: <span className="font-mono">{vm.compAccountNumber}</span></p>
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
                      <p className="text-slate-600">ID trabajador: <span className="font-mono">{vm.empId}</span></p>
                    )}
                    {vm.empRoleLabel && (
                      <p className="text-slate-600">Categoría / puesto: {vm.empRoleLabel}</p>
                    )}
                    {hireDateStr && (
                      <p className="text-slate-600">Fecha de alta / antigüedad: <span className="font-mono">{hireDateStr}</span></p>
                    )}
                    {vm.empShift !== undefined && (
                      <p className="text-slate-600">Turno registrado: <span className="font-mono">Turno {vm.empShift}</span></p>
                    )}
                    {vm.baseMonthlyGross !== undefined && (
                      <p className="text-slate-600">Salario base mensual (ficha): <span className="font-mono">{formatNumber(vm.baseMonthlyGross)} €</span></p>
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
                      {/* DEVENGOS */}
                      <tr className="bg-slate-50/70 font-semibold text-slate-800">
                        <td className="p-2.5 font-sans">
                          1. Devengos (percepciones salariales)
                          {vm.isProportional && (
                            <span className="block text-[10px] text-blue-700 font-medium">
                              {hireDayNum !== undefined && vm.workedDays !== undefined && vm.totalDays !== undefined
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
                        <td className="p-2.5 pl-6 font-sans text-slate-700">Salario base devengado del periodo</td>
                        <td className="p-2.5 text-right text-slate-900 font-bold">{formatNumber(vm.gross)} €</td>
                        <td className="p-2.5 text-right"></td>
                      </tr>

                      {/* TOTAL DEVENGADO */}
                      <tr className="bg-blue-50/50 font-bold border-t border-b border-blue-200">
                        <td className="p-2.5 font-sans text-blue-900 uppercase text-[10px]">A. Total devengado (sueldo bruto)</td>
                        <td className="p-2.5 text-right text-blue-900">{formatNumber(vm.gross)} €</td>
                        <td className="p-2.5 text-right"></td>
                      </tr>

                      {/* DEDUCCIONES */}
                      <tr className="bg-slate-50/70 font-semibold text-slate-800">
                        <td className="p-2.5 font-sans">2. Deducciones a cargo del trabajador</td>
                        <td className="p-2.5 text-right"></td>
                        <td className="p-2.5 text-right"></td>
                      </tr>
                      <tr>
                        <td className="p-2.5 pl-6 font-sans text-slate-800 font-semibold">
                          Aportaciones Seguridad Social del trabajador (tipo aplicado 6,48 %)
                        </td>
                        <td className="p-2.5 text-right"></td>
                        <td className="p-2.5 text-right text-slate-900 font-bold">{formatNumber(vm.ssEmp)} €</td>
                      </tr>
                      <tr>
                        <td className="p-2.5 pl-6 font-sans text-slate-700">Retención a cuenta del IRPF (17,00%)</td>
                        <td className="p-2.5 text-right"></td>
                        <td className="p-2.5 text-right text-slate-900 font-bold">{formatNumber(vm.irpf)} €</td>
                      </tr>

                      {/* TOTAL DEDUCCIONES */}
                      <tr className="bg-amber-50/50 font-bold border-t border-b border-amber-200">
                        <td className="p-2.5 font-sans text-amber-900 uppercase text-[10px]">B. Total deducciones (SS + IRPF)</td>
                        <td className="p-2.5 text-right"></td>
                        <td className="p-2.5 text-right text-amber-900">{formatNumber(vm.totalDeductions)} €</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* LIQUIDO A PERCIBIR BOX */}
                <div className="bg-emerald-50 border-2 border-emerald-300 rounded-xl p-4 flex justify-between items-center font-mono">
                  <div>
                    <span className="text-xs font-sans font-bold text-emerald-950 uppercase block">Líquido total a percibir (sueldo neto):</span>
                    <span className="text-[11px] text-emerald-800 font-sans block">
                      {vm.isStrictHistorical
                        ? paidAtStr
                          ? `Abonado por transferencia bancaria el ${paidAtStr}${vm.transferId ? ` • Ref.: ${vm.transferId}` : ''}`
                          : `Fecha de pago no registrada${vm.transferId ? ` • Ref.: ${vm.transferId}` : ''}`
                        : 'Previsión de abono por transferencia bancaria (día 26 del mes correspondiente)'}
                    </span>
                  </div>
                  <span className="text-2xl font-black px-4 py-1.5 rounded-lg border text-emerald-900 bg-white border-emerald-400 shadow-xs">
                    {formatNumber(vm.net)} €
                  </span>
                </div>

                {/* DETERMINACIÓN DE BASES Y APORTACIÓN EMPRESA */}
                <div className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3">
                  <h4 className="font-bold text-slate-800 text-[11px] uppercase tracking-wider border-b border-slate-200 pb-1.5">
                    Determinación de bases de cotización y aportación a cargo de la empresa
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-400 font-sans block">Base cotización contingencias</span>
                      <span className="font-bold text-slate-900">{formatNumber(vm.gross)} €</span>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-400 font-sans block">Aportación empresa SS (75,00%)</span>
                      <span className="font-bold text-indigo-900">{formatNumber(vm.ssComp)} €</span>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-400 font-sans block">Coste total empresa</span>
                      <span className="font-bold text-slate-900">{formatNumber(vm.totalCost)} €</span>
                    </div>
                  </div>
                </div>

                {/* FOOTER & RETROSPECTIVE ARCHIVE NOTE */}
                <div className="pt-5 border-t border-slate-200 text-center space-y-1.5 text-[10px] text-slate-500">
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
          })()}

          {/* DOCUMENT TYPE 7: OFFICIAL LIQUIDATION AND FINIQUITO DOCUMENT */}
          {data.type === 'finiquito_document' && (() => {
            const emp = data.hiredEmployee;
            const fin = data.finiquitoData || emp?.finiquitoData;
            const empName = data.employeeName || emp?.employeeName || 'Trabajador/a';
            const compName = data.studentName || 'Empresa';
            const compCif = data.studentNifCif || 'B-99887766';
            
            const hireDateStr = emp?.hireDate ? new Date(emp.hireDate).toLocaleDateString('es-ES') : (fin?.hireDate ? new Date(fin.hireDate).toLocaleDateString('es-ES') : '-');
            const dismissalDateStr = fin?.dismissalDate ? new Date(fin.dismissalDate).toLocaleDateString('es-ES') : new Date().toLocaleDateString('es-ES');
            
            const grossMonthly = fin?.grossSalaryMonthly || emp?.grossSalaryMonthly || 0;
            const totalFiniquito = fin?.totalFiniquito || 0;
            const salProp = fin?.salaryProportional;
            const vac = fin?.vacation;

            return (
              <div className="space-y-6 text-slate-800">
                {/* HEADER */}
                <div className="flex flex-col sm:flex-row justify-between items-start gap-4 border-b border-slate-200 pb-5">
                  <div>
                    <span className="text-[10px] font-mono tracking-widest text-rose-700 font-bold uppercase block mb-1">
                      DOCUMENTO OFICIAL DE LIQUIDACIÓN Y EXTINCIÓN LABORAL
                    </span>
                    <h2 className="text-xl font-black text-slate-950 uppercase tracking-tight">
                      RECIBO DE SALDO Y FINIQUITO
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Conforme al Real Decreto Legislativo 2/2015 (Estatuto de los Trabajadores) • 12 mensualidades anuales
                    </p>
                  </div>
                  <div className="text-right sm:text-right font-mono self-end sm:self-auto shrink-0 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
                    <div className="text-[10px] text-slate-400 font-sans uppercase font-bold">Ref. Documental</div>
                    <div className="font-bold text-slate-900">FIN-{emp?.id ? String(emp.id).slice(-6) : '2026'}-{dismissalDateStr.replace(/\//g, '')}</div>
                    <div className="text-[10px] text-slate-500 font-sans mt-0.5">Fecha baja: <strong>{dismissalDateStr}</strong></div>
                  </div>
                </div>

                {/* IDENTIFICACIÓN EMPRESA Y TRABAJADOR */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                      Datos de la Empresa Pagadora
                    </span>
                    <div className="font-bold text-slate-950 text-sm">{compName}</div>
                    <div><span className="text-slate-500">NIF / CIF:</span> <strong className="font-mono">{compCif}</strong></div>
                    <div><span className="text-slate-500">Régimen:</span> <span>General de la Seguridad Social</span></div>
                  </div>

                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                      Datos del Trabajador
                    </span>
                    <div className="font-bold text-slate-950 text-sm">{empName}</div>
                    <div><span className="text-slate-500">Puesto / Categoría:</span> <strong className="capitalize">{emp?.role === 'camionero' ? 'Camionero' : emp?.role === 'carretillero' ? 'Carretillero' : emp?.role === 'mozo_almacen' ? 'Mozo de almacén' : 'Operario industrial'}</strong></div>
                    <div><span className="text-slate-500">Fecha de alta:</span> <strong className="font-mono">{hireDateStr}</strong></div>
                    <div><span className="text-slate-500">Salario pactado (mes):</span> <strong className="font-mono">{formatNumber(grossMonthly)} €</strong> (12 pagas/año)</div>
                  </div>
                </div>

                {/* DESGLOSE DE CONCEPTOS DE FINIQUITO */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-slate-900 text-white px-4 py-2.5 font-bold text-xs uppercase tracking-wider flex justify-between items-center">
                    <span>Desglose de partidas y liquidación de haberes</span>
                    <span className="text-[11px] font-mono text-emerald-300">Moneda: EUR (€)</span>
                  </div>

                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200 text-[11px]">
                        <th className="p-3">Concepto Liquidado</th>
                        <th className="p-3">Período / Base computada</th>
                        <th className="p-3 text-right">Días computados</th>
                        <th className="p-3 text-right">Salario / día</th>
                        <th className="p-3 text-right">Total Partida</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {/* Concepto 1: Salario proporcional pendiente */}
                      <tr className="hover:bg-slate-50">
                        <td className="p-3 font-medium">
                          <div className="font-bold text-slate-900">Salario proporcional pendiente</div>
                          <span className="text-[10px] text-slate-500">
                            {salProp?.alreadyPaidInPayroll
                              ? 'Nómina mensual ya liquidada con anterioridad en este período'
                              : 'Días trabajados en el mes de baja devengados y no liquidados'}
                          </span>
                        </td>
                        <td className="p-3 font-mono text-slate-600">
                          {salProp ? `${salProp.startDate} al ${salProp.endDate}` : '-'}
                        </td>
                        <td className="p-3 font-mono text-right text-slate-700">
                          {salProp?.alreadyPaidInPayroll ? '0 días' : `${salProp?.daysWorked || 0} / ${salProp?.daysInMonth || 30} d.`}
                        </td>
                        <td className="p-3 font-mono text-right text-slate-700">
                          {formatNumber(salProp?.dailyWage || 0)} €
                        </td>
                        <td className="p-3 font-mono font-bold text-right text-slate-900">
                          {formatNumber(salProp?.amount || 0)} €
                        </td>
                      </tr>

                      {/* Concepto 2: Vacaciones devengadas y no disfrutadas */}
                      <tr className="hover:bg-slate-50">
                        <td className="p-3 font-medium">
                          <div className="font-bold text-slate-900">Vacaciones no disfrutadas</div>
                          <span className="text-[10px] text-slate-500">
                            30 días/año • {vac?.daysAccrued || 0} devengados - {vac?.daysTaken || 0} disfrutados
                          </span>
                        </td>
                        <td className="p-3 font-mono text-slate-600">
                          {vac ? `${vac.accrualStartDate} al ${vac.accrualEndDate}` : '-'}
                        </td>
                        <td className="p-3 font-mono text-right text-slate-700">
                          {vac?.daysPending || 0} d. pendientes
                        </td>
                        <td className="p-3 font-mono text-right text-slate-700">
                          {formatNumber(vac?.dailyWage || 0)} €
                        </td>
                        <td className="p-3 font-mono font-bold text-right text-slate-900">
                          {formatNumber(vac?.amount || 0)} €
                        </td>
                      </tr>

                      {/* Concepto 3: Otros conceptos devengados */}
                      <tr className="hover:bg-slate-50 text-slate-500">
                        <td className="p-3">
                          <div className="font-bold text-slate-700">Otros conceptos salariales</div>
                          <span className="text-[10px]">{fin?.otherConcepts?.description || 'Sin otros conceptos devengados'}</span>
                        </td>
                        <td className="p-3 font-mono">-</td>
                        <td className="p-3 font-mono text-right">-</td>
                        <td className="p-3 font-mono text-right">-</td>
                        <td className="p-3 font-mono font-bold text-right text-slate-700">
                          {formatNumber(fin?.otherConcepts?.amount || 0)} €
                        </td>
                      </tr>

                      {/* Concepto 4: Indemnización por despido (diferenciada del finiquito) */}
                      <tr className="hover:bg-slate-50 text-slate-500">
                        <td className="p-3">
                          <div className="font-bold text-slate-700">Indemnización por extinción / despido</div>
                          <span className="text-[10px]">{fin?.severancePay?.description || 'Diferenciada del finiquito; sin regla de indemnización en la simulación'}</span>
                        </td>
                        <td className="p-3 font-mono">-</td>
                        <td className="p-3 font-mono text-right">-</td>
                        <td className="p-3 font-mono text-right">-</td>
                        <td className="p-3 font-mono font-bold text-right text-slate-700">
                          {formatNumber(fin?.severancePay?.amount || 0)} €
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* TOTAL FINIQUITO A ABONAR */}
                <div className="bg-emerald-50 border-2 border-emerald-300 rounded-xl p-4 flex justify-between items-center font-mono">
                  <div>
                    <span className="text-xs font-sans font-bold text-emerald-950 uppercase block">Total líquido de finiquito liquidado y abonado:</span>
                    <span className="text-[11px] text-emerald-800 font-sans">
                      Transferencia bancaria con concepto: «{fin?.bankConcept || `Finiquito por despido — ${empName}`}»
                    </span>
                  </div>
                  <span className="text-2xl font-black px-4 py-1.5 rounded-lg border text-emerald-900 bg-white border-emerald-400 shadow-xs">
                    {formatNumber(totalFiniquito)} €
                  </span>
                </div>

                {/* JUSTIFICANTE BANCARIO */}
                <div className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-2 text-xs">
                  <h4 className="font-bold text-slate-800 text-[11px] uppercase tracking-wider border-b border-slate-200 pb-1.5">
                    Registro de pago y trazabilidad financiera
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono">
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-400 font-sans block">ID Transferencia / Movimiento</span>
                      <span className="font-bold text-slate-900 break-all">{fin?.transferId || 'TX-FINIQUITO'}</span>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-400 font-sans block">Fecha y hora de cargo</span>
                      <span className="font-bold text-slate-900">{fin?.paidAt ? new Date(fin.paidAt).toLocaleString('es-ES') : dismissalDateStr}</span>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <span className="text-[10px] text-slate-400 font-sans block">Estado en tesorería</span>
                      <span className="font-bold text-emerald-700">CARGADO EN CUENTA</span>
                    </div>
                  </div>
                </div>

                {/* DECLARACIÓN DE FINIQUITO Y FIRMAS */}
                <div className="border border-slate-200 rounded-xl p-4 bg-white text-[11px] text-slate-600 space-y-3 leading-relaxed">
                  <p>
                    El trabajador/a declara haber percibido en su cuenta corriente la totalidad de las cantidades consignadas en este documento en concepto de liquidación, saldo y finiquito por la extinción de su contrato de trabajo, quedando totalmente saldada y finiquitada cualquier deuda de carácter salarial o indemnizatorio dimanante de la relación laboral que unía a ambas partes.
                  </p>
                  <div className="grid grid-cols-2 gap-8 pt-4 border-t border-slate-100 text-center text-xs">
                    <div className="space-y-1">
                      <div className="font-bold text-slate-800">Por la Empresa</div>
                      <div className="font-mono text-[10px] text-slate-400">Firmado digitalmente</div>
                      <div className="font-semibold text-slate-700">{compName}</div>
                    </div>
                    <div className="space-y-1">
                      <div className="font-bold text-slate-800">El Trabajador / Trabajadora</div>
                      <div className="font-mono text-[10px] text-slate-400">Firma electrónica verificada</div>
                      <div className="font-semibold text-slate-700">{empName}</div>
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200 text-center text-[10px] text-slate-400">
                  Documento de liquidación y finiquito emitido conforme a las normas contables y laborales del simulador empresarial.
                </div>
              </div>
            );
          })()}

        </div>
      </div>
    </div>,
    document.body
  );
}
