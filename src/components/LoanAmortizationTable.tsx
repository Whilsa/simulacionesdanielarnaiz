/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { X, Calendar, CheckCircle2, Clock, Calculator, Receipt, RefreshCw, AlertTriangle } from 'lucide-react';
import { BankLoan, AmortizationRow } from '../types.js';
import DocumentViewerModal, { DocumentViewerData } from './DocumentViewerModal.js';
import { formatNumber } from '../lib/formatters.js';
import { fetchLoanScheduleOnDemand, getCachedLoanSchedule } from '../lib/loanSchedule.js';

interface LoanAmortizationTableProps {
  loan: BankLoan;
  sessionToken?: string | null;
  onClose: () => void;
}

export default function LoanAmortizationTable({ loan, sessionToken, onClose }: LoanAmortizationTableProps) {
  const initialSchedule = useMemo(
    () => (Array.isArray(loan.schedule) ? loan.schedule : getCachedLoanSchedule(loan, sessionToken)),
    [loan, sessionToken]
  );

  const [loadedSchedule, setLoadedSchedule] = useState<AmortizationRow[] | null>(initialSchedule);
  const [isLoading, setIsLoading] = useState<boolean>(initialSchedule === null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [docModal, setDocModal] = useState<DocumentViewerData | null>(null);

  useEffect(() => {
    const ready = Array.isArray(loan.schedule)
      ? loan.schedule
      : getCachedLoanSchedule(loan, sessionToken);

    if (ready !== null) {
      setLoadedSchedule(ready);
      setIsLoading(false);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);

    fetchLoanScheduleOnDemand(loan, sessionToken)
      .then((rows) => {
        if (cancelled) return;
        setLoadedSchedule(rows);
        setIsLoading(false);
        setLoadError(null);
      })
      .catch((err: any) => {
        if (cancelled) return;
        setLoadedSchedule(null);
        setIsLoading(false);
        setLoadError(err?.message || 'Error al cargar el cuadro de amortización.');
      });

    return () => {
      cancelled = true;
    };
  }, [loan, sessionToken, retryTick]);

  const schedule: AmortizationRow[] = loadedSchedule || [];
  const isScheduleReady = loadedSchedule !== null && !isLoading && !loadError;
  const loanWithSchedule: BankLoan = useMemo(
    () => (loadedSchedule !== null ? { ...loan, schedule: loadedSchedule } : loan),
    [loan, loadedSchedule]
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        
        {/* Modal Header */}
        <div className="bg-gradient-to-r from-amber-700 to-amber-900 text-white p-6 flex items-start justify-between">
          <div className="space-y-1">
            <div className="flex items-center space-x-2">
              <Calculator className="w-5 h-5 text-amber-200" />
              <h2 className="text-xl font-bold font-display">Cuadro de amortización (método francés)</h2>
            </div>
            <p className="text-xs text-amber-100">
              Préstamo hipotecario #{loan.id} • Ref. {loan.studentName}
            </p>
          </div>
          <div className="flex items-center space-x-2">
            <button
              onClick={() => isScheduleReady && setDocModal({ type: 'loan_statement', loan: loanWithSchedule })}
              disabled={!isScheduleReady}
              className="px-3 py-1.5 bg-amber-950/60 hover:bg-amber-950 text-white rounded-xl text-xs font-bold border border-amber-500/40 transition flex items-center space-x-1.5 cursor-pointer shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Receipt className="w-3.5 h-3.5 text-amber-300" />
              <span>Ver póliza bancaria</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Loan Key Parameters Summary */}
        <div className="bg-amber-50/70 border-b border-amber-100/80 p-4 grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs">
          <div>
            <span className="text-slate-500 uppercase font-semibold text-[10px] tracking-wider block">Modalidad de amortización</span>
            <span className="font-bold text-amber-900 text-sm">
              {loan.amortizationFrequency === 'annual' ? 'Amortización anual' : 'Amortización mensual'}
            </span>
          </div>
          <div>
            <span className="text-slate-500 uppercase font-semibold text-[10px] tracking-wider block">Capital concedido / ofrecido</span>
            <span className="font-bold text-slate-900 text-sm font-mono">
              {formatNumber(loan.approvedAmount || loan.offeredAmount)} €
            </span>
          </div>
          <div>
            <span className="text-slate-500 uppercase font-semibold text-[10px] tracking-wider block">Tipo de interés anual (TIN)</span>
            <span className="font-bold text-emerald-700 text-sm font-mono">
              {formatNumber(loan.annualInterestRate, 2)} % <span className="text-[10px] text-slate-500 font-normal">(Euribor {formatNumber(loan.euriborRate)}% + 1%)</span>
            </span>
          </div>
          <div>
            <span className="text-slate-500 uppercase font-semibold text-[10px] tracking-wider block">Plazo de devolución</span>
            <span className="font-bold text-slate-900 text-sm">
              {loan.termMonths} meses ({formatNumber(loan.termMonths / 12, 1)} años)
            </span>
          </div>
          <div>
            <span className="text-slate-500 uppercase font-semibold text-[10px] tracking-wider block">
              {loan.amortizationFrequency === 'annual' ? 'Cuota anual constante' : 'Cuota mensual constante'}
            </span>
            <span className="font-bold text-amber-800 text-sm font-mono">
              {formatNumber(loan.installmentPayment || loan.monthlyPayment)} € / {loan.amortizationFrequency === 'annual' ? 'año' : 'mes'}
            </span>
          </div>
        </div>

        {/* Amortization Table */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center text-slate-500 text-xs space-y-2">
              <RefreshCw className="w-6 h-6 animate-spin text-amber-600" />
              <span>Cargando cuadro de amortización completo...</span>
            </div>
          ) : loadError ? (
            <div className="py-10 px-4 bg-rose-50 border border-rose-200 rounded-xl text-center space-y-3">
              <div className="flex items-center justify-center gap-2 text-rose-700 font-bold text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{loadError}</span>
              </div>
              <button
                type="button"
                onClick={() => setRetryTick((t) => t + 1)}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reintentar carga</span>
              </button>
            </div>
          ) : schedule.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              No hay cuotas registradas en el cuadro de amortización de este préstamo.
            </div>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-400 font-semibold uppercase tracking-wider text-[10px] bg-slate-50">
                  <th className="py-2.5 px-3 rounded-l-lg">{loan.amortizationFrequency === 'annual' ? 'Año / Cuota' : 'Cuota #'}</th>
                  <th className="py-2.5 px-3">Fecha de vencimiento</th>
                  <th className="py-2.5 px-3 text-right">Saldo inicial pendiente</th>
                  <th className="py-2.5 px-3 text-right">Importe de la cuota</th>
                  <th className="py-2.5 px-3 text-right">Intereses</th>
                  <th className="py-2.5 px-3 text-right">Amortización de capital</th>
                  <th className="py-2.5 px-3 text-right">Total amortizado</th>
                  <th className="py-2.5 px-3 text-right">Saldo final pendiente</th>
                  <th className="py-2.5 px-3 text-center">Estado</th>
                  <th className="py-2.5 px-3 text-right rounded-r-lg">Recibo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {schedule.map((row) => {
                  const dateObj = new Date(row.dueDate);
                  const formattedDate = dateObj.toLocaleDateString('es-ES', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric'
                  });
                  const initialPending = row.initialBalance ?? Number((row.pendingBalance + row.principal).toFixed(2));

                  return (
                    <tr 
                      key={row.period} 
                      className={`hover:bg-amber-50/40 transition-colors ${row.paid ? 'bg-emerald-50/30' : ''}`}
                    >
                      <td className="py-2.5 px-3 font-bold text-slate-700">
                        {loan.amortizationFrequency === 'annual' ? `Año ${row.period}` : `Cuota ${row.period}`}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 font-sans">
                        <span className="flex items-center space-x-1">
                          <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{formattedDate}</span>
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-medium text-slate-700">
                        {formatNumber(initialPending)} €
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-amber-900">
                        {formatNumber(row.payment)} €
                      </td>
                      <td className="py-2.5 px-3 text-right text-rose-600">
                        {formatNumber(row.interest)} €
                      </td>
                      <td className="py-2.5 px-3 text-right text-emerald-700 font-medium">
                        {formatNumber(row.principal)} €
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-600">
                        {formatNumber(row.totalAmortized)} €
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                        {formatNumber(row.pendingBalance)} €
                      </td>
                      <td className="py-2.5 px-3 text-center font-sans">
                        {row.paid ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            <CheckCircle2 className="w-3 h-3 mr-1" />
                            Pagado
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                            <Clock className="w-3 h-3 mr-1 text-slate-400" />
                            Pendiente
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-sans">
                        <button
                          onClick={() => setDocModal({ type: 'loan_statement', loan: loanWithSchedule, installmentPeriod: row.period })}
                          className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-900 rounded-lg text-[10px] font-bold border border-amber-200 transition inline-flex items-center gap-1 cursor-pointer"
                          title="Ver recibo oficial de la cuota"
                        >
                          <Receipt className="w-3 h-3 text-amber-700" />
                          <span>Recibo</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-slate-100 p-4 bg-slate-50 flex justify-between items-center text-xs text-slate-500">
          <p>
            * Amortización calculada mediante la fórmula de cuota fija {loan.amortizationFrequency === 'annual' ? 'anual' : 'mensual'} constante (Sistema Francés).
          </p>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold transition cursor-pointer"
          >
            Cerrar Tabla
          </button>
        </div>

      </div>

      {docModal && (
        <DocumentViewerModal
          data={docModal}
          onClose={() => setDocModal(null)}
        />
      )}
    </div>
  );
}
