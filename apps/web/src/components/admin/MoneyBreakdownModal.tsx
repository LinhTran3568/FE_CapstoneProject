import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Calculator, Info, X } from 'lucide-react';

export interface BreakdownLine {
  label: string;
  value: string;
  /** Optional prefix operator such as +, −, =, × */
  operator?: string;
  /** Optional subtle explanation under the label */
  hint?: string;
  /** Color swatch dot matching Dashboard / Transactions money buckets */
  dotColor?: string;
  /** Emphasize this row (e.g. final total) */
  emphasis?: 'normal' | 'total' | 'muted';
  /** Draw a dashed separator line above this row */
  dividerBefore?: boolean;
}

export interface BreakdownMetaItem {
  label: string;
  value: string;
}

export interface BreakdownAction {
  label: string;
  onClick: () => void;
  variant?: 'primary' | 'secondary';
}

export interface MoneyBreakdownData {
  eyebrow: string;
  title: string;
  subtitle?: string;
  amountLabel?: string;
  amountValue: string;
  amountMuted?: boolean;
  notice?: {
    tone: 'neutral' | 'amber' | 'emerald' | 'rose';
    text: string;
  };
  lines: BreakdownLine[];
  meta?: BreakdownMetaItem[];
  actions?: BreakdownAction[];
}

const NOTICE_CLASS: Record<'neutral' | 'amber' | 'emerald' | 'rose', string> = {
  neutral: 'bg-slate-50 border-[#E5EAF0] text-[#475467]',
  amber: 'bg-amber-50 border-amber-200 text-amber-800',
  emerald: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  rose: 'bg-rose-50 border-rose-200 text-rose-800',
};

/**
 * Clean centered modal showing how a displayed price / money cell is calculated.
 * Closes on Esc, backdrop click, or close button.
 */
export const MoneyBreakdownModal: React.FC<{
  data: MoneyBreakdownData | null;
  onClose: () => void;
}> = ({ data, onClose }) => {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!data) return;
    closeRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [data]);

  if (!data) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-[#101722]/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[460px] overflow-hidden rounded-2xl border border-[#E5EAF0] bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E5EAF0] bg-[#FAFBFD] px-5 py-4">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-[#667085]">
              <Calculator className="h-3 w-3 text-[#F45135]" aria-hidden="true" />
              <span>{data.eyebrow}</span>
            </p>
            <h2 id={titleId} className="mt-0.5 truncate text-[15px] font-bold text-[#101722]">
              {data.title}
            </h2>
            {data.subtitle && <p className="mt-0.5 truncate text-[11.5px] text-[#667085]">{data.subtitle}</p>}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close breakdown"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E5EAF0] bg-white text-[#667085] transition-colors hover:bg-slate-50 hover:text-[#101722] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Highlighted Amount */}
        <div className="border-b border-[#E5EAF0] px-5 py-3.5 flex items-baseline justify-between gap-3 bg-white">
          <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[#667085]">
            {data.amountLabel || 'Displayed amount'}
          </span>
          <span
            className={`font-mono text-2xl font-bold tabular-nums ${
              data.amountMuted ? 'text-[#98A2B3]' : 'text-[#101722]'
            }`}
          >
            {data.amountValue}
          </span>
        </div>

        {/* Body */}
        <div className="space-y-4 px-5 py-4 max-h-[65vh] overflow-y-auto">
          {data.notice && (
            <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11.5px] ${NOTICE_CLASS[data.notice.tone]}`}>
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{data.notice.text}</span>
            </div>
          )}

          {/* Breakdown lines */}
          <div className="rounded-xl border border-[#E5EAF0] bg-[#FAFBFD] px-3.5 py-2.5 space-y-1.5">
            {data.lines.map((line, index) => (
              <React.Fragment key={`${line.label}-${index}`}>
                {line.dividerBefore && <div className="my-1.5 border-t border-dashed border-[#D0D5DD]" />}
                <div
                  className={`flex items-start justify-between gap-3 py-0.5 text-xs ${
                    line.emphasis === 'total'
                      ? 'font-bold text-[#101722]'
                      : line.emphasis === 'muted'
                        ? 'text-[#98A2B3]'
                        : 'text-[#344054]'
                  }`}
                >
                  <div className="min-w-0 flex items-start gap-1.5">
                    {line.dotColor && (
                      <span
                        className="mt-1 inline-block h-2 w-2 shrink-0 rounded-[2px]"
                        style={{ backgroundColor: line.dotColor }}
                        aria-hidden="true"
                      />
                    )}
                    {line.operator && line.operator !== '+' && line.operator !== '=' && (
                      <span className="w-3 shrink-0 font-mono text-[#667085]" aria-hidden="true">
                        {line.operator}
                      </span>
                    )}
                    <div className="min-w-0">
                      <span className="block leading-snug">{line.label}</span>
                      {line.hint && <span className="block text-[10.5px] font-normal text-[#667085]">{line.hint}</span>}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 font-mono tabular-nums whitespace-nowrap ${
                      line.emphasis === 'total' ? 'text-[13px] font-bold text-[#101722]' : 'font-semibold'
                    }`}
                  >
                    {line.value}
                  </span>
                </div>
              </React.Fragment>
            ))}
          </div>

          {/* Optional metadata grid */}
          {data.meta && data.meta.length > 0 && (
            <dl className="grid grid-cols-2 gap-2.5 rounded-xl border border-[#E5EAF0] bg-white p-3 text-xs">
              {data.meta.map((item) => (
                <div key={item.label} className="min-w-0">
                  <dt className="text-[10px] font-mono uppercase tracking-wider text-[#667085]">{item.label}</dt>
                  <dd className="mt-0.5 truncate font-medium text-[#101722]" title={item.value}>
                    {item.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        {/* Footer actions */}
        {data.actions && data.actions.length > 0 && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E5EAF0] bg-[#FAFBFD] px-5 py-3">
            {data.actions.map((action) => (
              <button
                key={action.label}
                type="button"
                onClick={action.onClick}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  action.variant === 'primary'
                    ? 'bg-[#101722] text-white hover:bg-[#1f2937]'
                    : 'border border-[#E5EAF0] bg-white text-[#101722] hover:bg-slate-50'
                }`}
              >
                {action.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

/**
 * Interactive money button for table cells.
 * Stops row click propagation so clicking the price opens its exact calculation breakdown.
 */
export const MoneyCellButton: React.FC<{
  amount: string;
  sublabel?: string;
  muted?: boolean;
  strong?: boolean;
  title?: string;
  onClick: () => void;
}> = ({ amount, sublabel, muted, strong, title = 'Click to view price breakdown', onClick }) => (
  <button
    type="button"
    title={title}
    onClick={(e) => {
      e.stopPropagation();
      onClick();
    }}
    className={`group inline-flex flex-col items-end rounded-md px-2 py-1 -mx-2 -my-1 text-right transition-colors cursor-pointer hover:bg-[#FFF4F1] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#F45135] ${
      muted ? 'text-[#98A2B3] hover:text-[#667085]' : 'text-[#101722] hover:text-[#B4321C]'
    }`}
  >
    <span
      className={`font-mono tabular-nums whitespace-nowrap border-b border-dashed border-transparent group-hover:border-current ${
        strong ? 'font-bold' : 'font-semibold'
      }`}
    >
      {amount}
    </span>
    {sublabel && <span className="text-[10.5px] font-normal text-[#667085] whitespace-nowrap">{sublabel}</span>}
  </button>
);
