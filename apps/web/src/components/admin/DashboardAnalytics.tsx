// Clean, minimal Admin Dashboard analytics components:
// 4 essential KPI cards + 2 essential charts (Revenue trend, By event) + clean Events table.
// Clicking any money KPI card or table price cell opens MoneyBreakdownModal with full reconciliation.
import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Clock,
  Loader2,
  TrendingUp,
} from 'lucide-react';
import type {
  AdminAttentionItemDto,
  AdminPlatformAnalyticsDto,
  EventTransactionAnalyticsDto,
} from '@ticketshield/api-client';
import { Pagination, RetryButton, errorText } from './AdminOpsUi';
import {
  MoneyBreakdownModal,
  MoneyCellButton,
  type BreakdownLine,
  type MoneyBreakdownData,
} from './MoneyBreakdownModal';
import { RevenueTrendChart } from './RevenueTrendChart';
import {
  buildRevenueTrend,
  formatMoney,
  orderDateNote,
  percentChange,
  topEvents,
  type DashboardRange,
  type EventMetric,
} from '../../utils/adminOps';
import { formatEventDateTime } from '../../utils/formatters';
import { attentionLine, inflowParts, type InflowPart } from '../../utils/moneyStage';

const BAR_COLOR = '#2a78d6';

const PART_COLOR: Record<InflowPart['key'], string> = {
  held: '#257de0',
  paidOut: '#f47230',
  refunded: '#00b894',
  revenue: '#f2a600',
};

const PART_HINT: Record<InflowPart['key'], string> = {
  held: 'Locked in escrow awaiting payout, dispute, or organizer check',
  paidOut: 'Net ticket payouts transferred to sellers',
  refunded: 'Returned to buyers from disputes or cancellations',
  revenue: 'Recognized platform fees (buyer + seller fees) on closed orders',
};

interface AnalyticsState {
  data: AdminPlatformAnalyticsDto | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  error: unknown;
  refetch: () => void;
}

export const DashboardRangePicker: React.FC<{ value: DashboardRange; onChange: (range: DashboardRange) => void }> = ({
  value,
  onChange,
}) => (
  <div role="group" aria-label="Analytics period" className="inline-flex rounded-lg border border-[#E5EAF0] bg-white p-0.5 shadow-2xs">
    {(['Today', '7d', '30d', 'All'] as DashboardRange[]).map((r) => (
      <button
        key={r}
        type="button"
        aria-pressed={value === r}
        onClick={() => onChange(r)}
        className={`px-2.5 py-1 rounded-md text-xs font-semibold font-mono cursor-pointer transition-colors ${
          value === r ? 'bg-[#101722] text-white' : 'text-[#667085] hover:text-[#101722]'
        }`}
      >
        {r}
      </button>
    ))}
  </div>
);

/**
 * 4 Clean Executive KPI Cards:
 * 1. Money in (with GMV sub-metric)
 * 2. Platform revenue
 * 3. Paid to sellers
 * 4. Held in escrow (with Refunded sub-metric)
 * Clicking any card opens the full reconciliation breakdown modal.
 */
export const DashboardMoneyFlow: React.FC<{
  analytics: AnalyticsState;
  range: DashboardRange;
  previousInflow?: number;
}> = ({ analytics, range, previousInflow }) => {
  const navigate = useNavigate();
  const [breakdown, setBreakdown] = useState<MoneyBreakdownData | null>(null);
  const { data, isPending, isError, isFetching, error, refetch } = analytics;

  if (isPending) {
    return (
      <div className="bg-white border border-[#E5EAF0] rounded-xl p-5 flex items-center gap-2 text-xs text-[#667085] font-mono shadow-2xs">
        <Loader2 className="w-4 h-4 animate-spin text-[#F45135]" /> Loading metrics...
      </div>
    );
  }
  if (isError && !data) {
    return (
      <div role="alert" className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-800">
        <span>Platform analytics unavailable: {errorText(error)}</span>
        <RetryButton onClick={refetch} busy={isFetching} />
      </div>
    );
  }
  if (!data) return null;

  const { revenue } = data;
  const inflow = revenue.totalInflow ?? 0;
  const parts = inflowParts(revenue);
  const byKey = Object.fromEntries(parts.map((p) => [p.key, p])) as Record<InflowPart['key'], InflowPart>;
  const change = previousInflow === undefined ? null : percentChange(inflow, previousInflow);

  const openBreakdown = (focus: 'inflow' | InflowPart['key']) => {
    const equationLines: BreakdownLine[] = parts.map((p, idx) => ({
      label: p.label,
      hint: `${inflow > 0 ? `${Math.round(p.share)}%` : '0%'} of Money in · ${PART_HINT[p.key]}`,
      value: formatMoney(p.amount),
      operator: idx === 0 ? undefined : '+',
      dotColor: PART_COLOR[p.key],
      emphasis: focus === p.key ? 'total' : 'normal',
    }));

    const focusedPart = focus === 'inflow' ? undefined : byKey[focus];
    const stageLink: Record<InflowPart['key'], string> = {
      held: '/admin/transactions?stage=Held',
      paidOut: '/admin/transactions?stage=PaidOut',
      refunded: '/admin/transactions?stage=Refund',
      revenue: '/admin/transactions?stage=PaidOut',
    };

    setBreakdown({
      eyebrow: 'Money reconciliation',
      title: focusedPart ? focusedPart.label : 'Money in',
      subtitle: orderDateNote(range),
      amountLabel: focusedPart ? `${focusedPart.label} (${inflow > 0 ? `${Math.round(focusedPart.share)}%` : '0%'})` : 'Total Money in',
      amountValue: formatMoney(focusedPart ? focusedPart.amount : inflow),
      notice: {
        tone: 'neutral',
        text: focusedPart
          ? PART_HINT[focusedPart.key]
          : 'Total buyer payments received. Always equals Held + Paid to sellers + Refunded + Platform revenue.',
      },
      lines: [
        ...equationLines,
        {
          label: 'Total Money in',
          operator: '=',
          value: formatMoney(inflow),
          emphasis: 'total',
          dividerBefore: true,
        },
        {
          label: 'GMV (ticket volume)',
          value: formatMoney(revenue.totalGmv),
          dividerBefore: true,
        },
        ...(revenue.totalUnmatchedMoney != null && revenue.totalUnmatchedMoney > 0
          ? [
              {
                label: 'Unmatched bank transfers (all time)',
                value: formatMoney(revenue.totalUnmatchedMoney),
              },
            ]
          : []),
      ],
      actions: [
        ...(revenue.totalUnmatchedMoney != null && revenue.totalUnmatchedMoney > 0
          ? [
              {
                label: 'Incoming money',
                variant: 'secondary' as const,
                onClick: () => {
                  setBreakdown(null);
                  navigate('/admin/transactions?view=incoming');
                },
              },
            ]
          : []),
        {
          label: focusedPart ? `View ${focusedPart.label.toLowerCase()} orders` : 'View transactions',
          variant: 'primary',
          onClick: () => {
            setBreakdown(null);
            navigate(focusedPart ? stageLink[focusedPart.key] : '/admin/transactions');
          },
        },
      ],
    });
  };

  return (
    <>
      <section aria-label="Key financial metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Money in */}
        <KpiCard
          label="Money in"
          value={formatMoney(inflow)}
          accent="#101722"
          primary
          footer={
            <div className="flex items-center justify-between gap-2 text-[11px] text-[#667085]">
              <span>
                GMV <span className="font-mono font-semibold text-[#344054]">{formatMoney(revenue.totalGmv)}</span>
              </span>
              {change !== null && (
                <span className={`inline-flex items-center font-mono font-semibold ${change >= 0 ? 'text-emerald-700' : 'text-[#B4321C]'}`}>
                  {change >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                  {Math.abs(change)}%
                </span>
              )}
            </div>
          }
          onClick={() => openBreakdown('inflow')}
        />

        {/* Card 2: Platform revenue */}
        <KpiCard
          label="Platform revenue"
          value={formatMoney(byKey.revenue.amount)}
          accent={PART_COLOR.revenue}
          muted={byKey.revenue.amount === 0}
          footer={
            <span className="text-[11px] text-[#667085]">
              {inflow > 0 ? `${Math.round(byKey.revenue.share)}% of Money in` : 'Net platform fees'}
            </span>
          }
          onClick={() => openBreakdown('revenue')}
        />

        {/* Card 3: Paid to sellers */}
        <KpiCard
          label="Paid to sellers"
          value={formatMoney(byKey.paidOut.amount)}
          accent={PART_COLOR.paidOut}
          muted={byKey.paidOut.amount === 0}
          footer={
            <span className="text-[11px] text-[#667085]">
              {inflow > 0 ? `${Math.round(byKey.paidOut.share)}% of Money in` : 'Transferred to sellers'}
            </span>
          }
          onClick={() => openBreakdown('paidOut')}
        />

        {/* Card 4: Held in escrow (+ Refunded if any) */}
        <KpiCard
          label="Held in escrow"
          value={formatMoney(byKey.held.amount)}
          accent={PART_COLOR.held}
          muted={byKey.held.amount === 0}
          footer={
            <span className="text-[11px] text-[#667085]">
              Refunded{' '}
              <span className="font-mono font-semibold text-[#344054]">{formatMoney(byKey.refunded.amount)}</span>
            </span>
          }
          onClick={() => openBreakdown(byKey.held.amount === 0 && byKey.refunded.amount > 0 ? 'refunded' : 'held')}
        />
      </section>

      <MoneyBreakdownModal data={breakdown} onClose={() => setBreakdown(null)} />
    </>
  );
};

const KpiCard: React.FC<{
  label: string;
  value: string;
  accent: string;
  primary?: boolean;
  muted?: boolean;
  footer: React.ReactNode;
  onClick: () => void;
}> = ({ label, value, accent, primary, muted, footer, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    title={`Click to view ${label} breakdown`}
    className="group bg-white border border-[#E5EAF0] rounded-xl p-4 text-left shadow-2xs transition-all hover:border-[#101722]/30 hover:shadow-xs cursor-pointer min-w-0 flex flex-col justify-between gap-2.5"
  >
    <div className="flex items-center gap-2">
      <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: accent }} aria-hidden="true" />
      <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[#667085] truncate">{label}</span>
    </div>
    <p
      className={`font-mono font-bold tabular-nums tracking-tight truncate ${
        primary ? 'text-2xl text-[#101722]' : muted ? 'text-2xl text-[#98A2B3]' : 'text-2xl text-[#101722]'
      }`}
    >
      {value}
    </p>
    <div className="pt-2 border-t border-[#F0F2F5]">{footer}</div>
  </button>
);

/**
 * Only renders when there are actual items waiting for action (zero noise when empty).
 */
export const NeedsAttention: React.FC<{
  items: AdminAttentionItemDto[] | undefined;
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
  now: Date;
}> = ({ items, isPending, isError, onRetry, now }) => {
  if (isPending) return null;
  if (isError && !items) {
    return (
      <div role="alert" className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 flex items-center justify-between gap-3 text-xs text-rose-800">
        <span>Could not check pending items.</span>
        <RetryButton onClick={onRetry} />
      </div>
    );
  }
  const lines = (items ?? []).map((item) => attentionLine(item, now));
  if (lines.length === 0) return null;

  return (
    <section aria-label="Needs attention" className="bg-amber-50/60 border border-amber-200 rounded-xl shadow-2xs overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-amber-200/70">
        <Clock className="w-3.5 h-3.5 text-amber-700" />
        <h2 className="text-[11px] font-bold text-amber-900 uppercase tracking-wider font-mono">Waiting now</h2>
      </div>
      <ul className="divide-y divide-amber-200/60">
        {lines.map((line) => (
          <li key={line.key}>
            <Link to={line.to} className="group flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-amber-50">
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-[#101722] group-hover:text-[#F45135] truncate">{line.title}</span>
                <span className="block text-[11px] text-[#667085] truncate">{line.detail}</span>
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-[#667085] group-hover:text-[#F45135] shrink-0" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
};

const Panel: React.FC<{
  title: string;
  icon: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}> = ({ title, icon, action, className = '', children }) => (
  <div className={`bg-white border border-[#E5EAF0] rounded-xl p-4 shadow-2xs space-y-3 min-w-0 ${className}`}>
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5EAF0] pb-2.5">
      <div className="flex items-center gap-2 min-w-0">
        {icon}
        <h2 className="text-xs font-bold text-[#101722] uppercase tracking-wider font-mono">{title}</h2>
      </div>
      {action}
    </div>
    {children}
  </div>
);

/**
 * 2 Essential Charts side-by-side (Revenue trend + Revenue/GMV by event) + Clean Events table.
 */
export const DashboardAnalyticsPanels: React.FC<{
  data: AdminPlatformAnalyticsDto | undefined;
  range: DashboardRange;
  capByEvent?: Record<string, number>;
}> = ({ data, range, capByEvent }) => {
  const navigate = useNavigate();
  const [metric, setMetric] = useState<EventMetric>('revenue');
  const [eventBreakdown, setEventBreakdown] = useState<MoneyBreakdownData | null>(null);
  const [eventsPage, setEventsPage] = useState(1);
  const [eventsPageSize, setEventsPageSize] = useState(5);

  const eventById = useMemo(
    () => new Map((data?.eventTransactions ?? []).map((e) => [e.eventId, e])),
    [data?.eventTransactions]
  );

  if (!data) return null;

  const top = topEvents(data.eventTransactions, metric);
  const max = top[0]?.value ?? 0;
  const events = [...data.eventTransactions].sort((a, b) => b.totalPlatformRevenue - a.totalPlatformRevenue);
  const totalEventPages = Math.max(1, Math.ceil(events.length / eventsPageSize));
  const safeEventsPage = Math.min(eventsPage, totalEventPages);
  const pagedEvents = events.slice((safeEventsPage - 1) * eventsPageSize, safeEventsPage * eventsPageSize);
  const totalEventGmv = events.reduce((sum, e) => sum + e.totalTransactionVolume, 0);
  const totalEventRevenue = events.reduce((sum, e) => sum + e.totalPlatformRevenue, 0);
  const trend = buildRevenueTrend(range, data.dailyRevenue, new Date());

  const openEventBreakdown = (ev: EventTransactionAnalyticsDto, focus: 'gmv' | 'revenue') => {
    const cap = capByEvent?.[ev.eventId];
    const capLabel = cap === undefined ? '—' : cap > 0 ? `+${cap}% above face value` : 'Face value (0%)';
    const avgGmv = ev.totalTicketsSold > 0 ? Math.round(ev.totalTransactionVolume / ev.totalTicketsSold) : 0;
    const avgRev = ev.totalTicketsSold > 0 ? Math.round(ev.totalPlatformRevenue / ev.totalTicketsSold) : 0;
    const takeRate =
      ev.totalTransactionVolume > 0 ? ((ev.totalPlatformRevenue / ev.totalTransactionVolume) * 100).toFixed(1) : '0.0';
    const gmvShare = totalEventGmv > 0 ? ((ev.totalTransactionVolume / totalEventGmv) * 100).toFixed(1) : '0.0';
    const revShare = totalEventRevenue > 0 ? ((ev.totalPlatformRevenue / totalEventRevenue) * 100).toFixed(1) : '0.0';

    setEventBreakdown({
      eyebrow: focus === 'gmv' ? 'Event GMV breakdown' : 'Event revenue breakdown',
      title: ev.eventName,
      subtitle: `${ev.venue || 'TBA'} · ${formatEventDateTime(ev.eventStartAt)}`,
      amountLabel: focus === 'gmv' ? 'Event GMV' : 'Event Platform Revenue',
      amountValue: formatMoney(focus === 'gmv' ? ev.totalTransactionVolume : ev.totalPlatformRevenue),
      notice:
        ev.totalTicketsSold === 0
          ? { tone: 'neutral', text: 'No tickets have been sold for this event in the selected period.' }
          : {
              tone: 'neutral',
              text:
                focus === 'gmv'
                  ? `${gmvShare}% of total platform GMV across ${ev.totalTicketsSold} sold ${ev.totalTicketsSold === 1 ? 'ticket' : 'tickets'}.`
                  : `${revShare}% of total platform revenue (${takeRate}% effective fee rate on event GMV).`,
            },
      lines: [
        {
          label: 'Event GMV (ticket volume)',
          hint: ev.totalTicketsSold > 0 ? `Avg ${formatMoney(avgGmv)} per sold ticket` : undefined,
          value: formatMoney(ev.totalTransactionVolume),
          emphasis: focus === 'gmv' ? 'total' : 'normal',
        },
        {
          label: 'Platform revenue (buyer + seller fees)',
          hint: ev.totalTicketsSold > 0 ? `Avg ${formatMoney(avgRev)} per sold ticket · ${takeRate}% of GMV` : undefined,
          value: formatMoney(ev.totalPlatformRevenue),
          emphasis: focus === 'revenue' ? 'total' : 'normal',
          dividerBefore: true,
        },
      ],
      meta: [
        { label: 'Sold / Listed', value: `${ev.totalTicketsSold} / ${ev.totalListings}` },
        { label: 'Available', value: String(ev.totalTicketsAvailable) },
        { label: 'Resale cap', value: capLabel },
        { label: 'Event date', value: formatEventDateTime(ev.eventStartAt) },
      ],
      actions: [
        {
          label: 'View listings',
          variant: 'secondary',
          onClick: () => {
            setEventBreakdown(null);
            navigate(`/admin/listings?eventId=${encodeURIComponent(ev.eventId)}`);
          },
        },
        {
          label: 'View transactions',
          variant: 'primary',
          onClick: () => {
            setEventBreakdown(null);
            navigate(`/admin/transactions?eventId=${encodeURIComponent(ev.eventId)}`);
          },
        },
      ],
    });
  };

  return (
    <>
      {/* 2 Essential Charts side-by-side */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 flex flex-col">
          <Panel title="Revenue trend" icon={<TrendingUp className="w-4 h-4 text-[#F45135]" />} className="flex-1 flex flex-col">
            <div className="flex-1 flex items-center">
              <div className="w-full">
                <RevenueTrendChart points={trend} />
              </div>
            </div>
          </Panel>
        </div>

        <div className="lg:col-span-4 flex flex-col">
          <Panel
            title={metric === 'revenue' ? 'Revenue by event' : 'GMV by event'}
            icon={<BarChart3 className="w-4 h-4 text-[#F45135]" />}
            className="flex-1 flex flex-col"
            action={
              <div role="group" aria-label="Chart metric" className="inline-flex rounded-lg border border-[#E5EAF0] bg-slate-50 p-0.5">
                {(
                  [
                    ['revenue', 'Revenue'],
                    ['gmv', 'GMV'],
                  ] as Array<[EventMetric, string]>
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={metric === value}
                    onClick={() => setMetric(value)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                      metric === value ? 'bg-white text-[#101722] shadow-2xs' : 'text-[#667085]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            }
          >
            {top.length === 0 ? (
              <p className="py-10 text-center text-xs text-[#667085]">No event transactions in this period.</p>
            ) : (
              <ul className="space-y-3" aria-label={metric === 'revenue' ? 'Platform revenue by event' : 'GMV by event'}>
                {top.map((e) => {
                  const fullEvent = eventById.get(e.eventId);
                  return (
                    <li key={e.eventId}>
                      <button
                        type="button"
                        onClick={() => {
                          if (fullEvent) openEventBreakdown(fullEvent, metric);
                          else navigate(`/admin/listings?eventId=${encodeURIComponent(e.eventId)}`);
                        }}
                        className="group w-full rounded-lg border border-transparent p-1.5 -mx-1.5 text-left transition-colors hover:border-[#E5EAF0] hover:bg-[#FAFBFD] cursor-pointer"
                      >
                        <div className="flex items-baseline justify-between gap-2 mb-1">
                          <div className="min-w-0">
                            <span className="block truncate text-xs font-semibold text-[#101722] group-hover:text-[#F45135]">
                              {e.eventName}
                            </span>
                            {fullEvent && (
                              <span className="block text-[10.5px] font-mono text-[#667085]">
                                {formatEventDateTime(fullEvent.eventStartAt)}
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-[#101722]">
                            {formatMoney(e.value)}
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                          <span
                            className="block h-full rounded-full"
                            style={{ width: `${max > 0 ? Math.max((e.value / max) * 100, 3) : 0}%`, backgroundColor: BAR_COLOR }}
                          />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      {/* Clean 5-column Events table with sticky scroll & pagination */}
      <Panel
        title="Events"
        icon={<BarChart3 className="w-4 h-4 text-[#F45135]" />}
        action={
          events.length > 5 ? (
            <select
              aria-label="Events per page"
              value={eventsPageSize}
              onChange={(e) => {
                setEventsPageSize(Number(e.target.value));
                setEventsPage(1);
              }}
              className="text-[11px] bg-slate-50 border border-[#E5EAF0] rounded-lg px-2 py-1 text-[#101722] focus:outline-none focus:ring-1 focus:ring-[#F45135] cursor-pointer"
            >
              {[5, 10, 20].map((size) => (
                <option key={size} value={size}>
                  {size} / page
                </option>
              ))}
            </select>
          ) : undefined
        }
      >
        {events.length === 0 ? (
          <p className="py-6 text-center text-xs text-[#667085]">No events yet.</p>
        ) : (
          <>
            <div className="overflow-x-auto max-h-[380px] overflow-y-auto -mx-4">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-[#F4F6F9] text-[#667085] border-y border-[#E5EAF0] text-[10px] font-mono font-bold uppercase tracking-wider">
                  <tr>
                    <th className="py-2.5 px-4 min-w-[220px]">Event</th>
                    <th className="py-2.5 px-3 text-right">Sold / Listed</th>
                    <th className="py-2.5 px-3 text-right">Cap</th>
                    <th className="py-2.5 px-4 text-right min-w-[130px]">GMV</th>
                    <th className="py-2.5 px-4 text-right min-w-[130px]">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5EAF0]">
                  {pagedEvents.map((e) => {
                    const cap = capByEvent?.[e.eventId];
                    return (
                      <tr
                        key={e.eventId}
                        tabIndex={0}
                        onClick={() => openEventBreakdown(e, 'revenue')}
                        onKeyDown={(ev) => {
                          if (ev.key === 'Enter' || ev.key === ' ') {
                            ev.preventDefault();
                            openEventBreakdown(e, 'revenue');
                          }
                        }}
                        className="hover:bg-slate-50/70 focus:bg-slate-50 focus:outline-none cursor-pointer"
                      >
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[#101722] truncate max-w-[300px]">{e.eventName}</p>
                          <p className="text-[11px] text-[#667085] truncate max-w-[300px]">
                            {formatEventDateTime(e.eventStartAt)} · {e.venue}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className="font-semibold text-[#101722]">{e.totalTicketsSold}</span>
                          <span className="text-[#667085]"> / {e.totalListings}</span>
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          {cap !== undefined ? (
                            <span
                              className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10.5px] font-mono font-semibold border ${
                                cap > 0
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-slate-50 text-slate-600 border-slate-200'
                              }`}
                            >
                              {cap > 0 ? `+${cap}%` : 'Face value'}
                            </span>
                          ) : (
                            <span className="font-mono text-[#667085]">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <MoneyCellButton
                            amount={formatMoney(e.totalTransactionVolume)}
                            muted={e.totalTransactionVolume === 0}
                            title="Click to inspect event GMV breakdown"
                            onClick={() => openEventBreakdown(e, 'gmv')}
                          />
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <MoneyCellButton
                            amount={formatMoney(e.totalPlatformRevenue)}
                            strong={e.totalPlatformRevenue > 0}
                            muted={e.totalPlatformRevenue === 0}
                            title="Click to inspect event revenue breakdown"
                            onClick={() => openEventBreakdown(e, 'revenue')}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {events.length > eventsPageSize && (
              <div className="pt-2 border-t border-[#E5EAF0]">
                <Pagination
                  page={safeEventsPage}
                  totalPages={totalEventPages}
                  totalCount={events.length}
                  onPage={setEventsPage}
                />
              </div>
            )}
          </>
        )}
      </Panel>

      <MoneyBreakdownModal data={eventBreakdown} onClose={() => setEventBreakdown(null)} />
    </>
  );
};
