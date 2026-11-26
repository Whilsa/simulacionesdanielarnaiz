/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { 
  CalendarClock, AlertTriangle, CheckCircle2, ShieldAlert, Lock, Clock, 
  Building, FileText, Landmark, RefreshCw, ArrowUpRight, Info, PhoneCall, CreditCard, Download, Receipt, Zap, ShieldCheck
} from 'lucide-react';
import { User, UpcomingPaymentItem } from '../types.js';
import { formatNumber } from '../lib/formatters.js';
import DeferredPaymentsVerificationModal from './DeferredPaymentsVerificationModal.js';
import { authFetch } from '../lib/authHeaders.js';

interface UpcomingPaymentsSectionProps {
  currentUser: User;
  onRefreshTrigger?: () => void;
  onPaymentStatusLoaded?: (status: {
    isBlocked: boolean;
    totalOverdueAmount: number;
    totalUpcoming30DaysAmount: number;
    upcomingCount: number;
    overdueCount: number;
    insufficientProjectedBalance: boolean;
    projected30DaysTotal: number;
  }) => void;
  refreshSignal?: number;
  onLoadingChange?: (loading: boolean) => void;
  onErrorChange?: (error: string) => void;
}

interface PaymentStatusResponse {
  isBlocked: boolean;
  totalOverdueAmount: number;
  totalUpcoming30DaysAmount: number;
  overdueItems: UpcomingPaymentItem[];
  upcoming30DaysItems: UpcomingPaymentItem[];
  projected30DaysTotal: number;
  currentBalance: number;
  insufficientProjectedBalance: boolean;
}

export default function UpcomingPaymentsSection({ 
  currentUser, 
  onRefreshTrigger,
  onPaymentStatusLoaded,
  refreshSignal,
  onLoadingChange,
  onErrorChange
}: UpcomingPaymentsSectionProps) {
  const [data, setData] = useState<PaymentStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showVerificationModal, setShowVerificationModal] = useState(false);

  const fetchUpcomingPayments = async () => {
    setLoading(true);
    onLoadingChange?.(true);
    setError('');
    onErrorChange?.('');
    try {
      const res = await authFetch(`/api/student/upcoming-payments?studentId=${currentUser.id}`, {}, currentUser.sessionToken);
      if (!res.ok) throw new Error('Error al consultar los pagos previstos');
      const json = await res.json();
      if (json.success) {
        setData(json);
        onPaymentStatusLoaded?.({
          isBlocked: Boolean(json.isBlocked),
          totalOverdueAmount: Number(json.totalOverdueAmount || 0),
          totalUpcoming30DaysAmount: Number(json.totalUpcoming30DaysAmount || 0),
          upcomingCount: json.upcoming30DaysItems ? json.upcoming30DaysItems.length : 0,
          overdueCount: json.overdueItems ? json.overdueItems.length : 0,
          insufficientProjectedBalance: Boolean(json.insufficientProjectedBalance),
          projected30DaysTotal: Number(json.projected30DaysTotal || 0)
        });
      }
    } catch (err: any) {
      console.error(err);
      const msg = err.message || 'Error de conexión';
      setError(msg);
      onErrorChange?.(msg);
    } finally {
      setLoading(false);
      onLoadingChange?.(false);
    }
  };

  useEffect(() => {
    fetchUpcomingPayments();
  }, [currentUser.id]);

  useEffect(() => {
    if (refreshSignal && refreshSignal > 0) {
      fetchUpcomingPayments();
    }
  }, [refreshSignal]);

  const getPaymentIcon = (type: string) => {
    switch (type) {
      case 'cuota_alquiler':
      case 'cuota_compra':
        return <Building className="w-4 h-4 text-amber-700" />;
      case 'pagare':
      case 'letra_cambio':
        return <FileText className="w-4 h-4 text-blue-700" />;
      case 'cuota_prestamo':
        return <Landmark className="w-4 h-4 text-emerald-700" />;
      case 'cuota_telecom':
        return <PhoneCall className="w-4 h-4 text-sky-700" />;
      case 'cuota_electricidad':
        return <Zap className="w-4 h-4 text-amber-600" />;
      default:
        return <CalendarClock className="w-4 h-4 text-slate-700" />;
    }
  };

  const normalizeTitle = (text?: string) => {
    if (!text) return '';
    return text
      .replace(/Nave Industrial/g, 'Nave industrial')
      .replace(/préstamo Hipotecario/g, 'Préstamo hipotecario')
      .replace(/Préstamo Hipotecario/g, 'Préstamo hipotecario')
      .replace(/Fibra y Teléfono/g, 'Fibra y teléfono')
      .replace(/Seg\. Social Empleado/g, 'Seg. Social empleado')
      .replace(/Seg\. Social Empresa/g, 'Seg. Social empresa')
      .replace(/Línea de Fabricación de Metal \/ Hierro \(Varilla y Punta\)/g, 'Línea de fabricación de metal / hierro (varilla y punta)')
      .replace(/Línea de Inyección de Plástico y Ensamblaje Final/g, 'Línea de inyección de plástico y ensamblaje final')
      .replace(/Línea Estándar \(1 Torno CNC de 2 ejes\)/g, 'Línea estándar (1 torno CNC de 2 ejes)')
      .replace(/Línea de Alta Capacidad \(2 Tornos CNC de 2 ejes\)/g, 'Línea de alta capacidad (2 tornos CNC de 2 ejes)')
      .replace(/Línea Inyectora y Marcado Láser/g, 'Línea inyectora y marcado láser')
      .replace(/Máquina Industrial/g, 'Máquina industrial');
  };

  const getTypeName = (type: string) => {
    switch (type) {
      case 'cuota_alquiler': return 'Cuota de alquiler';
      case 'cuota_compra': return 'Cuota aplazada de compra';
      case 'pagare': return 'Pagaré comercial';
      case 'letra_cambio': return 'Letra de cambio';
      case 'cuota_prestamo': return 'Préstamo hipotecario';
      case 'cuota_telecom': return 'Fibra y teléfono';
      case 'cuota_electricidad': return 'Gasto previsto de electricidad (IberLuz)';
      case 'cuota_nomina': return 'Nóminas del personal';
      case 'impuesto_ss_emp': return 'Seg. Social empleado (6,48%)';
      case 'impuesto_ss_comp': return 'Seg. Social empresa (75%)';
      case 'impuesto_irpf':
      case 'liquidacion_impuesto':
      case 'liquidacion_irpf': return 'Retención IRPF de nóminas (17%)';
      case 'liquidacion_ss': return 'Seguridad Social (TGSS)';
      default: return 'Cargo domiciliado';
    }
  };

  if (loading && !data) {
    return (
      <div className="bg-white rounded-2xl border border-slate-100 p-6 shadow-sm flex items-center justify-center space-x-2 text-xs text-slate-400">
        <RefreshCw className="w-4 h-4 animate-spin text-amber-600" />
        <span>Cargando calendario de pagos a 30 días...</span>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6 space-y-6">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 bg-amber-100/80 rounded-xl flex items-center justify-center text-amber-900 font-bold">
            <CalendarClock className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-display font-bold text-slate-900 text-base flex items-center gap-2">
              <span>Vencimientos de los próximos 30 días</span>
              <span className="text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200/80 px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                Pagos automáticos domiciliados
              </span>
            </h3>
            <p className="text-xs text-slate-500">
              Cargos que se procesarán automáticamente en tu cuenta bancaria a su vencimiento
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2 self-start sm:self-auto">
          <button
            onClick={() => setShowVerificationModal(true)}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition flex items-center space-x-2 cursor-pointer shadow-xs"
            title="Abrir auditoría y verificación integral de pagos aplazados"
          >
            <ShieldCheck className="w-4 h-4 text-amber-400" />
            <span>Sistema de Verificación</span>
          </button>

          <button
            onClick={() => {
              fetchUpcomingPayments();
            }}
            className="p-2 hover:bg-slate-100 rounded-xl text-slate-500 hover:text-slate-800 transition cursor-pointer flex items-center space-x-1 text-xs"
            title="Actualizar estado de pagos"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Actualizar</span>
          </button>
        </div>
      </div>

      {/* ALERT 1: OVERDUE DEBT / BLOCKED OUTFLOWS */}
      {data.isBlocked && (
        <div className="bg-rose-50 border-2 border-rose-300 rounded-2xl p-5 shadow-sm space-y-4 animate-in fade-in duration-200">
          <div className="flex items-start space-x-3">
            <div className="p-2 bg-rose-600 text-white rounded-xl shadow-sm">
              <Lock className="w-5 h-5" />
            </div>
            <div className="flex-1">
              <h4 className="font-bold text-rose-900 text-sm flex items-center justify-between">
                <span>⚠️ Salidas de dinero manuales bloqueadas (mora por impago)</span>
                <span className="text-xs font-mono font-bold bg-rose-200 text-rose-900 px-2.5 py-0.5 rounded-full">
                  5% int. demora
                </span>
              </h4>
              <p className="text-xs text-rose-800 mt-1 leading-relaxed">
                Tu cuenta bancaria <strong>no admite números rojos</strong>. Al no disponer de saldo suficiente a la fecha de vencimiento, las operaciones de salida manuales (transferencias, compras e inversiones) han sido <strong>bloqueadas</strong>. Se ha aplicado un <strong>5 % de interés de demora</strong> sobre las cantidades impagadas.
              </p>
            </div>
          </div>

          {/* Overdue Items Table */}
          <div className="overflow-x-auto bg-white rounded-xl border border-rose-200/80 shadow-inner">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-rose-100/50 text-rose-900 font-bold border-b border-rose-200/80">
                  <th className="p-2.5">Concepto / referencia</th>
                  <th className="p-2.5">Vencimiento</th>
                  <th className="p-2.5 text-right">Principal</th>
                  <th className="p-2.5 text-right">Int. demora (5%)</th>
                  <th className="p-2.5 text-right">Total pendiente</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rose-100 text-slate-800 font-mono">
                {data.overdueItems.map((item) => (
                  <tr key={item.id} className="hover:bg-rose-50/50">
                    <td className="p-2.5 font-sans font-medium text-slate-900 flex items-center space-x-1.5">
                      {getPaymentIcon(item.type)}
                      <div>
                        <span className="font-bold block">{normalizeTitle(item.title)}</span>
                        <span className="text-[10px] text-slate-500 font-normal">{normalizeTitle(item.concept)}</span>
                      </div>
                    </td>
                    <td className="p-2.5 text-rose-700 font-bold font-sans">
                      {new Date(item.dueDate).toLocaleDateString('es-ES')}
                    </td>
                    <td className="p-2.5 text-right">{formatNumber(item.principalAmount)} €</td>
                    <td className="p-2.5 text-right text-rose-600 font-bold">+{formatNumber(item.penaltyInterest)} €</td>
                    <td className="p-2.5 text-right font-bold text-rose-900">{formatNumber(item.totalAmount)} €</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-rose-100/80 p-3 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-rose-950 font-semibold text-xs">
            <div className="flex items-center space-x-2">
              <Info className="w-4 h-4 text-rose-700 shrink-0" />
              <span>Importe total acumulado necesario para desbloquear la cuenta:</span>
            </div>
            <span className="font-mono font-bold text-sm bg-rose-200 px-3 py-1 rounded-lg border border-rose-300">
              {formatNumber(data.totalOverdueAmount)} €
            </span>
          </div>
          <p className="text-[11px] text-rose-800 text-center italic">
            💡 En cuanto tu saldo bancario alcance los {formatNumber(data.totalOverdueAmount)} €, el cobro se ejecutará automáticamente y tu cuenta volverá a estar libre de restricciones.
          </p>
        </div>
      )}

      {/* COVERAGE STATUS BANNER (When NOT blocked) */}
      {!data.isBlocked && (
        <>
          {data.insufficientProjectedBalance ? (
            <div className="bg-amber-50 border border-amber-200/80 p-4 rounded-xl flex items-start space-x-3 text-amber-900 text-xs">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">⚠️ Atención: Alerta de cobertura de saldo a 30 días</p>
                <p className="mt-0.5 leading-relaxed text-amber-800">
                  Tu saldo disponible actual (<strong>{formatNumber(data.currentBalance)} €</strong>) es inferior al importe total de pagos previstos en los próximos 30 días (<strong>{formatNumber(data.projected30DaysTotal)} €</strong>). Te faltan <strong>{formatNumber(data.projected30DaysTotal - data.currentBalance)} €</strong>. Ingresa fondos antes de las fechas de vencimiento para evitar entrar en mora.
                </p>
              </div>
            </div>
          ) : (
            <div className="bg-emerald-50 border border-emerald-200/80 p-3.5 rounded-xl flex items-center justify-between text-emerald-900 text-xs font-medium">
              <div className="flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Cobertura suficiente para los compromisos automáticos a 30 días.</span>
              </div>
              <span className="font-mono font-bold bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-lg">
                Previsto: {formatNumber(data.totalUpcoming30DaysAmount)} €
              </span>
            </div>
          )}
        </>
      )}

      {/* UPCOMING 30 DAYS LIST */}
      <div className="space-y-3">
        <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center justify-between">
          <span>Próximos vencimientos programados</span>
          <span className="text-slate-500 font-mono font-normal">
            ({data.upcoming30DaysItems.length} cargos en 30 días)
          </span>
        </h4>

        {data.upcoming30DaysItems.length === 0 ? (
          <div className="bg-slate-50 border border-slate-100 rounded-xl p-6 text-center text-slate-500 text-xs">
            No tienes pagos domiciliados ni cuotas con vencimiento programado en los siguientes 30 días reales.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.upcoming30DaysItems.map((item) => (
              <div 
                key={item.id}
                className="bg-slate-50/80 border border-slate-200/70 hover:border-amber-300 rounded-xl p-3.5 transition-all space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center space-x-2">
                    <div className="p-1.5 bg-white rounded-lg border border-slate-200 shadow-2xs">
                      {getPaymentIcon(item.type)}
                    </div>
                    <div>
                      <span className="font-bold text-slate-900 text-xs block leading-tight">{normalizeTitle(item.title)}</span>
                      <span className="text-[10px] text-slate-500 block">{normalizeTitle(item.concept) || getTypeName(item.type)}</span>
                    </div>
                  </div>

                  <span className="text-xs font-mono font-bold text-slate-900 bg-white px-2 py-1 rounded-lg border border-slate-200/80">
                    {formatNumber(item.principalAmount)} €
                  </span>
                </div>

                <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-200/50">
                  <span className="text-slate-600 font-medium flex items-center space-x-1">
                    <Clock className="w-3 h-3 text-slate-400" />
                    <span>Vence el {new Date(item.dueDate).toLocaleDateString('es-ES')}</span>
                  </span>

                  <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                    item.daysRemaining <= 5 
                      ? 'bg-amber-100 text-amber-800' 
                      : 'bg-slate-200/80 text-slate-700'
                  }`}>
                    {item.daysRemaining === 0 ? '¡Vence hoy!' : `En ${item.daysRemaining} días`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {showVerificationModal && (
        <DeferredPaymentsVerificationModal
          currentUser={currentUser}
          onClose={() => setShowVerificationModal(false)}
          onRefreshParent={() => {
            fetchUpcomingPayments();
          }}
        />
      )}

    </div>
  );
}
