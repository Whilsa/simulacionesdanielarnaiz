/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef } from 'react';
import { AlertTriangle, Clock, Info } from 'lucide-react';
import type { TeacherPopupStudentItem, TeacherPopupType } from '../types.js';

export interface TeacherPopupModalProps {
  isOpen: boolean;
  popup: TeacherPopupStudentItem;
  isConfirming: boolean;
  onConfirm: () => void;
}

const POPUP_VISUAL_STYLES: Record<
  TeacherPopupType,
  {
    label: string;
    labelClass: string;
    cardClass: string;
    buttonClass: string;
  }
> = {
  informativo: {
    label: 'Aviso informativo',
    labelClass: 'text-sky-700',
    cardClass: 'bg-white border-sky-200',
    buttonClass: 'bg-sky-700 hover:bg-sky-800 focus-visible:ring-sky-500 text-white'
  },
  importante: {
    label: 'Aviso importante',
    labelClass: 'text-amber-800',
    cardClass: 'bg-white border-amber-300',
    buttonClass: 'bg-amber-600 hover:bg-amber-700 focus-visible:ring-amber-500 text-white'
  },
  urgente: {
    label: 'Aviso urgente',
    labelClass: 'text-rose-700',
    cardClass: 'bg-white border-rose-300',
    buttonClass: 'bg-rose-600 hover:bg-rose-700 focus-visible:ring-rose-500 text-white'
  }
};

export default function TeacherPopupModal({
  isOpen,
  popup,
  isConfirming,
  onConfirm
}: TeacherPopupModalProps) {
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => {
      if (confirmButtonRef.current && !confirmButtonRef.current.disabled) {
        confirmButtonRef.current.focus();
      } else if (dialogRef.current) {
        dialogRef.current.focus();
      }
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const root = dialogRef.current;
      if (!root) return;
      const focusable: HTMLElement[] = Array.from(
        root.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ) as HTMLElement[];
      if (focusable.length === 0) {
        event.preventDefault();
        root.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey) {
        if (document.activeElement === first || !root.contains(document.activeElement)) {
          event.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !root.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };
  }, [isOpen, popup?.id, popup?.version]);

  if (!isOpen || !popup) return null;

  const visual = POPUP_VISUAL_STYLES[popup.tipo] || POPUP_VISUAL_STYLES.informativo;
  const buttonText = popup.textoBoton && popup.textoBoton.trim() ? popup.textoBoton.trim() : 'Entendido';

  return (
    <div
      id="teacher-popup-modal-backdrop"
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
    >
      <div
        ref={dialogRef}
        id="teacher-popup-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="teacher-popup-modal-title"
        aria-describedby="teacher-popup-modal-message"
        tabIndex={-1}
        className={`w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl border shadow-xl p-5 sm:p-6 space-y-5 text-slate-900 focus:outline-none ${visual.cardClass}`}
      >
        <div className="space-y-2">
          <div className={`inline-flex items-center gap-1.5 text-xs font-semibold ${visual.labelClass}`}>
            {popup.tipo === 'urgente' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : popup.tipo === 'importante' ? (
              <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{visual.label}</span>
          </div>

          <h3
            id="teacher-popup-modal-title"
            className="text-lg sm:text-xl font-bold text-slate-900 leading-snug break-words"
          >
            {popup.titulo}
          </h3>
        </div>

        <p
          id="teacher-popup-modal-message"
          className="text-sm sm:text-base text-slate-700 leading-relaxed whitespace-pre-line break-words"
        >
          {popup.mensaje}
        </p>

        <div className="flex justify-end pt-2 border-t border-slate-100">
          <button
            ref={confirmButtonRef}
            id="btn-confirm-teacher-popup"
            type="button"
            disabled={isConfirming}
            onClick={onConfirm}
            className={`w-full sm:w-auto px-5 py-2.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${visual.buttonClass}`}
          >
            {isConfirming ? 'Confirmando...' : buttonText}
          </button>
        </div>
      </div>
    </div>
  );
}
