import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, Loader2 } from 'lucide-react';
import { adminApi, type AdminTransactionDto } from '@ticketshield/api-client';
import {
  ClearFiltersButton,
  DateRangeInputs,
  ErrorBanner,
  FilterSelect,
  Pagination,
  Pill,
  RetryButton,
  SearchBox,
  TableMessage,
  TableShell,
  errorText,
  escrowTone,
} from '../components/admin/AdminOpsUi';
import {
  MoneyBreakdownModal,
  MoneyCellButton,
  type BreakdownLine,
  type MoneyBreakdownData,
} from '../components/admin/MoneyBreakdownModal';
import { TransactionDetailDrawer } from '../components/admin/TransactionDetailDrawer';
import { useAdminTransactions } from '../hooks/useAdminTransactions';
import { useNow } from '../hooks/useNow';
import { useUrlFilters } from '../hooks/useUrlFilters';
import {
  formatMoney,
  maskAccountNumber,
  moneyNeverArrived,
  moneySplit,
  orderDateNote,
  orderMoneyView,
  readTransactionFilters,
  toTransactionParams,
  writeTransactionFilters,
} from '../utils/adminOps';
import { formatEventDateTime } from '../utils/formatters';
import {
  MONEY_STAGE_KEYS,
  MONEY_STAGE_TAB,
  nextStep,
  transactionsCsv,
  type MoneyStageKey,
} from '../utils/moneyStage';
import { ESCROW_STATUS_LABEL, PAYOUT_STATUS_LABEL, labelOf } from '../utils/moneyStatus';
import { AdminIncomingMoneyPage } from './AdminIncomingMoneyPage';

const COLUMNS = 6;

const CORE_STAGES: readonly MoneyStageKey[] = ['Held', 'PaidOut', 'Refund'];

/**
 * Admin Transactions — clean, focused layout:
 * 1. 4 essential KPI cards (Money in, Platform revenue, Paid to sellers, Held in escrow).
 * 2. Essential stage filter pills + 1 compact filter bar.
 * 3. Clean 6-column table where clicking any Amount or Fee cell opens its full price calculation modal.
 */
export const AdminTransactionsPage: React.FC = () => {
  const [search, setSearch] = useSearchParams();
  const view = search.get('view') === 'incoming' ? 'incoming' : 'orders';
  const switchView = (next: 'orders' | 'incoming') => setSearch(next === 'incoming' ? { view: 'incoming' } : {});

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5EAF0] pb-4">
        <h1 className="text-xl font-bold text-[#101722] tracking-tight">Transactions</h1>
        <div role="tablist" aria-label="Transactions view" className="inline-flex rounded-lg border border-[#E5EAF0] bg-white p-0.5 shadow-2xs">
          {(
            [
              ['orders', 'Orders'],
              ['incoming', 'Incoming money'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={view === value}
              onClick={() => switchView(value)}
              className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                view === value ? 'bg-[#101722] text-white' : 'text-[#667085] hover:text-[#101722]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {view === 'incoming' ? <AdminIncomingMoneyPage embedded /> : <OrdersView />}
    </div>
  );
};

type SummaryBucketKey = 'inflow' | 'held' | 'paidOut' | 'refunded' | 'revenue';

const OrdersView: React.FC = () => {
  const { filters, update, reset } = useUrlFilters(readTransactionFilters, writeTransactionFilters);
  const params = useMemo(() => toTransactionParams(filters), [filters]);
  const { data, isPending, isError, error, refetch, isFetching } = useAdminTransactions(params);
  const events = useQuery({
    queryKey: ['admin', 'event-markups'],
    queryFn: () => adminApi.getAllEventMarkups(),
    refetchOnWindowFocus: false,
  });
  const now = useNow(60_000);
  const [selected, setSelected] = useState<AdminTransactionDto | null>(null);
  const [breakdown, setBreakdown] = useState<MoneyBreakdownData | null>(null);
  const [exporting, setExporting] = useState(false);

  const summary = data?.summary;
  const page = data?.transactions;
  // Hide unpaid/cancelled/expired orders that never received money.
  const rows = useMemo(
    () => (page?.items ?? []).filter((tx) => !moneyNeverArrived(tx.status)),
    [page?.items]
  );
  const counts = data?.stageCounts;
  const failedFirstLoad = isError && !data;
  const hasFilters = !!(
    filters.keyword ||
    filters.eventId ||
    filters.status ||
    filters.payoutStatus ||
    filters.holdOnly ||
    filters.from ||
    filters.to
  );
  const totalAll = counts
    ? Object.entries(counts).reduce((sum, [key, n]) => (key === 'NotPaid' ? sum : sum + n), 0)
    : undefined;
  const paidTotalCount = page
    ? filters.stage === ''
      ? Math.max(rows.length, page.totalCount - (counts?.NotPaid ?? 0))
      : page.totalCount
    : 0;

  const eventOptions = useMemo(
    () => [
      { value: '', label: 'All events' },
      ...[...(events.data ?? [])]
        .sort((a, b) => a.eventName.localeCompare(b.eventName))
        .map((e) => ({ value: e.eventId, label: e.eventName })),
    ],
    [events.data]
  );

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all: AdminTransactionDto[] = [];
      for (let p = 1; p <= 20; p++) {
        const res = await adminApi.getTransactions({ ...params, page: p, size: 100 });
        all.push(...res.transactions.items.filter((tx) => !moneyNeverArrived(tx.status)));
        if (p >= res.transactions.totalPages) break;
      }
      const blob = new Blob(['\uFEFF' + transactionsCsv(all, new Date())], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `transactions-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  // Only show paid stages (exclude NotPaid orders that never received money)
  const visibleStages = MONEY_STAGE_KEYS.filter(
    (key) => key !== 'NotPaid' && (CORE_STAGES.includes(key) || (counts?.[key] ?? 0) > 0 || filters.stage === key)
  );
  const tabs: Array<{ value: string; label: string; count?: number }> = [
    { value: '', label: 'All', count: totalAll },
    ...visibleStages.map((key) => ({ value: key, label: MONEY_STAGE_TAB[key], count: counts?.[key] })),
  ];

  const openSummaryBreakdown = (bucket: SummaryBucketKey) => {
    if (!summary) return;
    const inflow = summary.totalInflowAmount ?? 0;
    const held = summary.totalEscrowLockedAmount ?? 0;
    const paidOut = summary.totalPayoutCompletedAmount ?? 0;
    const refunded = summary.totalRefundedAmount ?? 0;
    const revenue = summary.totalNetRevenue ?? 0;
    const pct = (val: number) => (inflow > 0 ? `${Math.round((val / inflow) * 100)}%` : '0%');

    const titleMap: Record<SummaryBucketKey, { title: string; amount: number; note: string; stage?: string; stageLabel?: string }> = {
      inflow: {
        title: 'Money in',
        amount: inflow,
        note: 'Total payments received from buyers matching the current filter. Unpaid / expired / cancelled orders contribute 0 ₫.',
      },
      held: {
        title: 'Held in escrow',
        amount: held,
        note: 'Money held by TicketShield awaiting payout buffer, dispute resolution, or organizer check.',
        stage: 'Held',
        stageLabel: 'Filter to Held',
      },
      paidOut: {
        title: 'Paid to sellers',
        amount: paidOut,
        note: 'Net payout amounts successfully transferred to sellers.',
        stage: 'PaidOut',
        stageLabel: 'Filter to Paid to seller',
      },
      refunded: {
        title: 'Refunded',
        amount: refunded,
        note: 'Amounts returned to buyers from disputes or cancellations.',
        stage: 'Refund',
        stageLabel: 'Filter to Refunds',
      },
      revenue: {
        title: 'Platform revenue',
        amount: revenue,
        note: 'Recognized net revenue (buyer fee + seller fee) on closed orders.',
        stage: 'PaidOut',
        stageLabel: 'Filter to Paid to seller',
      },
    };

    const target = titleMap[bucket];
    const lines: BreakdownLine[] = [
      { label: 'Held', hint: `${pct(held)} of Money in`, value: formatMoney(held), dotColor: '#257de0', emphasis: bucket === 'held' ? 'total' : 'normal' },
      { label: 'Paid to sellers', hint: `${pct(paidOut)} of Money in`, value: formatMoney(paidOut), operator: '+', dotColor: '#f47230', emphasis: bucket === 'paidOut' ? 'total' : 'normal' },
      { label: 'Refunded', hint: `${pct(refunded)} of Money in`, value: formatMoney(refunded), operator: '+', dotColor: '#00b894', emphasis: bucket === 'refunded' ? 'total' : 'normal' },
      { label: 'Platform revenue', hint: `${pct(revenue)} of Money in`, value: formatMoney(revenue), operator: '+', dotColor: '#f2a600', emphasis: bucket === 'revenue' ? 'total' : 'normal' },
      { label: 'Total Money in', value: formatMoney(inflow), operator: '=', emphasis: 'total', dividerBefore: true },
    ];

    setBreakdown({
      eyebrow: 'Filtered totals',
      title: target.title,
      subtitle: `${orderDateNote()} · ${page ? `${paidTotalCount} orders` : 'current filter'}`,
      amountLabel: bucket === 'inflow' ? 'Total Money in' : `${target.title} (${pct(target.amount)})`,
      amountValue: formatMoney(target.amount),
      notice: { tone: 'neutral', text: target.note },
      lines,
      actions:
        target.stage && filters.stage !== target.stage
          ? [
              {
                label: target.stageLabel || 'Apply filter',
                variant: 'primary',
                onClick: () => {
                  setBreakdown(null);
                  update({ stage: target.stage });
                },
              },
            ]
          : undefined,
    });
  };

  const openOrderBreakdown = (tx: AdminTransactionDto, focus: 'amount' | 'fee') => {
    const split = moneySplit(tx);
    const money = orderMoneyView(tx);
    const unpaid = moneyNeverArrived(tx.status);
    const ticketCode = tx.newTicketCode || tx.originalTicketCode;
    const subtitle = `${tx.eventName || 'Unknown event'} · ${ticketCode}`;

    const openDrawerAction = {
      label: 'Open full transaction',
      variant: 'primary' as const,
      onClick: () => {
        setBreakdown(null);
        setSelected(tx);
      },
    };

    if (focus === 'amount') {
      setBreakdown({
        eyebrow: 'Order price calculation',
        title: 'Buyer paid & Seller payout',
        subtitle,
        amountLabel: unpaid ? 'Quoted total (unpaid)' : 'Buyer paid (VietQR)',
        amountValue: formatMoney(split.buyerPaid),
        amountMuted: unpaid,
        notice: unpaid
          ? { tone: 'amber', text: money.summary || 'No money received: the buyer did not complete payment.' }
          : { tone: 'neutral', text: money.summary || `Escrow status: ${labelOf(ESCROW_STATUS_LABEL, tx.status)}.` },
        lines: [
          { label: 'Ticket resale price', value: formatMoney(split.ticketPrice) },
          { label: 'Buyer fee', operator: '+', value: formatMoney(split.buyerFee) },
          { label: 'Buyer paid', operator: '=', value: formatMoney(split.buyerPaid), emphasis: 'total', dividerBefore: true },
          { label: 'Seller fee', operator: '−', value: formatMoney(split.sellerFee), dividerBefore: true },
          { label: 'Seller gets', operator: '=', value: formatMoney(split.sellerReceives), emphasis: 'total' },
        ],
        meta: [
          { label: 'Buyer', value: tx.buyerName || '—' },
          { label: 'Seller', value: tx.sellerName || '—' },
          { label: 'Payout status', value: tx.payoutStatus ? labelOf(PAYOUT_STATUS_LABEL, tx.payoutStatus) : 'Not created' },
          { label: 'Bank account', value: tx.recipientBankCode ? `${tx.recipientBankCode} · ${maskAccountNumber(tx.recipientAccountNumber)}` : '—' },
        ],
        actions: [openDrawerAction],
      });
      return;
    }

    setBreakdown({
      eyebrow: 'Platform fee & revenue split',
      title: 'Platform fee',
      subtitle,
      amountLabel: unpaid ? 'Scheduled fee (unpaid)' : 'Total platform fees',
      amountValue: formatMoney(split.platformKeeps),
      amountMuted: unpaid,
      notice: {
        tone: unpaid ? 'amber' : 'neutral',
        text: money.summary || 'Platform fee = Buyer fee + Seller fee. Recognized as revenue when the order closes.',
      },
      lines: [
        { label: 'Buyer fee', value: formatMoney(split.buyerFee) },
        { label: 'Seller fee', operator: '+', value: formatMoney(split.sellerFee) },
        { label: 'Total platform fee', operator: '=', value: formatMoney(split.platformKeeps), emphasis: 'total', dividerBefore: true },
        ...money.lines.map((line, idx) => ({
          label: line.label,
          value: formatMoney(line.amount),
          dividerBefore: idx === 0,
          emphasis: (line.key === 'revenue' || line.key === 'held' ? 'total' : 'normal') as 'total' | 'normal',
        })),
      ],
      meta: [
        { label: 'Status', value: labelOf(ESCROW_STATUS_LABEL, tx.status) },
        { label: 'Payment ref', value: tx.paymentReference || '—' },
      ],
      actions: [openDrawerAction],
    });
  };

  const inflowTotal = summary?.totalInflowAmount ?? 0;
  const shareText = (val?: number) =>
    summary && inflowTotal > 0 && val !== undefined ? `${Math.round((val / inflowTotal) * 100)}% of Money in` : '—';

  return (
    <>
      {/* 4 Clean Essential KPI Cards */}
      <section aria-label="Totals for these filters" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <TxKpiCard
          label="Money in"
          value={summary ? formatMoney(summary.totalInflowAmount) : '—'}
          accent="#101722"
          footer={page ? `${paidTotalCount} matching orders` : orderDateNote()}
          onClick={() => openSummaryBreakdown('inflow')}
        />
        <TxKpiCard
          label="Platform revenue"
          value={summary ? formatMoney(summary.totalNetRevenue) : '—'}
          accent="#f2a600"
          muted={summary?.totalNetRevenue === 0}
          footer={shareText(summary?.totalNetRevenue)}
          onClick={() => openSummaryBreakdown('revenue')}
        />
        <TxKpiCard
          label="Paid to sellers"
          value={summary ? formatMoney(summary.totalPayoutCompletedAmount) : '—'}
          accent="#f47230"
          muted={summary?.totalPayoutCompletedAmount === 0}
          footer={shareText(summary?.totalPayoutCompletedAmount)}
          onClick={() => openSummaryBreakdown('paidOut')}
        />
        <TxKpiCard
          label="Held in escrow"
          value={summary ? formatMoney(summary.totalEscrowLockedAmount) : '—'}
          accent="#257de0"
          muted={summary?.totalEscrowLockedAmount === 0}
          footer={`Refunded ${summary ? formatMoney(summary.totalRefundedAmount) : '—'}`}
          onClick={() =>
            openSummaryBreakdown(
              summary && summary.totalEscrowLockedAmount === 0 && summary.totalRefundedAmount > 0 ? 'refunded' : 'held'
            )
          }
        />
      </section>

      {/* Stage Filter Pills + Single Clean Filter Bar */}
      <div className="space-y-3">
        <div role="tablist" aria-label="Filter by stage" className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {tabs.map((tab) => {
              const active = filters.stage === tab.value;
              return (
                <button
                  key={tab.value || 'all'}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => update({ stage: tab.value })}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#101722] border-[#101722] text-white'
                      : 'bg-white border-[#E5EAF0] text-[#101722] hover:bg-slate-50'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count !== undefined && (
                    <span className={`font-mono text-[10.5px] tabular-nums ${active ? 'text-white/80' : 'text-[#667085]'}`}>
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void exportCsv()}
              disabled={exporting || !page || page.totalCount === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#E5EAF0] text-[#101722] hover:bg-slate-50 transition-colors shadow-2xs disabled:opacity-50 cursor-pointer"
            >
              {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5 text-[#667085]" />}
              <span>Export CSV</span>
            </button>
            <RetryButton onClick={() => void refetch()} busy={isFetching} label="Refresh" />
          </div>
        </div>

        <div className="bg-white border border-[#E5EAF0] rounded-xl p-3 shadow-2xs flex flex-col lg:flex-row lg:items-center gap-2.5">
          <SearchBox
            value={filters.keyword}
            onChange={(keyword) => update({ keyword })}
            placeholder="Search ticket, event, buyer, seller, or code"
          />
          <div className="flex flex-wrap items-center gap-2">
            <FilterSelect ariaLabel="Event" value={filters.eventId} onChange={(eventId) => update({ eventId })} options={eventOptions} />
            <DateRangeInputs from={filters.from} to={filters.to} onChange={(range) => update(range)} />
            {hasFilters && <ClearFiltersButton onClick={reset} />}
          </div>
        </div>
      </div>

      {isError && data && (
        <ErrorBanner message={errorText(error, 'Could not refresh transactions.')} onRetry={() => void refetch()} busy={isFetching} />
      )}

      {/* Clean 6-Column Table */}
      <TableShell
        head={
          <tr>
            <th className="py-3 px-4 min-w-[115px]">Date</th>
            <th className="py-3 px-3 min-w-[200px]">Order</th>
            <th className="py-3 px-3 min-w-[165px]">Buyer → Seller</th>
            <th className="py-3 px-3 text-right min-w-[130px]">Amount</th>
            <th className="py-3 px-3 text-right min-w-[105px]">Fee</th>
            <th className="py-3 px-4 min-w-[165px]">Status</th>
          </tr>
        }
      >
        {isPending ? (
          <TableMessage colSpan={COLUMNS} kind="loading" title="Loading transactions..." />
        ) : failedFirstLoad ? (
          <TableMessage
            colSpan={COLUMNS}
            kind="error"
            title="Unable to load transactions"
            detail={errorText(error)}
            action={<RetryButton onClick={() => void refetch()} busy={isFetching} />}
          />
        ) : rows.length === 0 ? (
          <TableMessage
            colSpan={COLUMNS}
            kind="empty"
            title={hasFilters || filters.stage ? 'No transactions match these filters' : 'No transactions yet'}
            action={hasFilters ? <ClearFiltersButton onClick={reset} /> : undefined}
          />
        ) : (
          rows.map((tx) => {
            const next = nextStep(tx, now);
            const unpaid = moneyNeverArrived(tx.status);
            const split = moneySplit(tx);

            return (
              <tr
                key={tx.escrowId}
                tabIndex={0}
                onClick={() => setSelected(tx)}
                onKeyDown={(e) => {
                  if (e.currentTarget === e.target && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    setSelected(tx);
                  }
                }}
                className="hover:bg-slate-50/70 focus:bg-slate-50 focus:outline-none cursor-pointer align-middle"
              >
                <td className="py-3 px-4 font-mono text-[11.5px] text-[#667085] whitespace-nowrap">
                  {formatEventDateTime(tx.createdAt)}
                </td>
                <td className="py-3 px-3">
                  <p className="font-semibold text-[#101722] truncate max-w-[240px]" title={tx.eventName || undefined}>
                    {tx.eventName || '—'}
                  </p>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <span className="font-mono text-[11px] text-[#667085] truncate max-w-[175px]" title={tx.newTicketCode || tx.originalTicketCode}>
                      {tx.newTicketCode || tx.originalTicketCode}
                    </span>
                    {tx.bundleId && <Pill tone="slate">COMBO</Pill>}
                  </div>
                </td>
                <td className="py-3 px-3">
                  <p className="text-[#101722] font-medium truncate max-w-[180px]" title={`Buyer: ${tx.buyerName || '—'}`}>
                    {tx.buyerName || '—'}
                  </p>
                  <p className="text-[11px] text-[#667085] truncate max-w-[180px]" title={`Seller: ${tx.sellerName || '—'}`}>
                    → {tx.sellerName || '—'}
                  </p>
                </td>
                <td className="py-3 px-3 text-right whitespace-nowrap">
                  <MoneyCellButton
                    amount={formatMoney(tx.totalBuyerPaid)}
                    sublabel={unpaid ? 'Unpaid' : `Seller ${formatMoney(tx.netSellerPayout)}`}
                    muted={unpaid}
                    strong={!unpaid}
                    title="Click to inspect Buyer paid & Seller payout formula"
                    onClick={() => openOrderBreakdown(tx, 'amount')}
                  />
                </td>
                <td className="py-3 px-3 text-right whitespace-nowrap">
                  <MoneyCellButton
                    amount={formatMoney(split.platformKeeps)}
                    muted={unpaid}
                    title="Click to inspect Buyer fee + Seller fee breakdown"
                    onClick={() => openOrderBreakdown(tx, 'fee')}
                  />
                </td>
                <td className="py-3 px-4">
                  <Pill tone={escrowTone(tx.status)}>{labelOf(ESCROW_STATUS_LABEL, tx.status)}</Pill>
                  {!next.done && (
                    <span className="mt-1 block text-[10.5px] text-[#667085]" title={next.at ? formatEventDateTime(next.at) : undefined}>
                      {next.text}
                      {next.when ? ` · ${next.when}` : ''}
                    </span>
                  )}
                </td>
              </tr>
            );
          })
        )}
      </TableShell>

      {page && (
        <Pagination
          page={page.pageNumber}
          totalPages={page.totalPages}
          totalCount={paidTotalCount}
          onPage={(next) => update({ page: next })}
        />
      )}

      {selected && <TransactionDetailDrawer key={selected.escrowId} tx={selected} now={now} onClose={() => setSelected(null)} />}
      <MoneyBreakdownModal data={breakdown} onClose={() => setBreakdown(null)} />
    </>
  );
};

const TxKpiCard: React.FC<{
  label: string;
  value: string;
  accent: string;
  muted?: boolean;
  footer: string;
  onClick: () => void;
}> = ({ label, value, accent, muted, footer, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    title={`Click to view ${label} breakdown`}
    className="group bg-white border border-[#E5EAF0] rounded-xl p-4 text-left shadow-2xs transition-all hover:border-[#101722]/30 hover:shadow-xs cursor-pointer min-w-0 flex flex-col justify-between gap-2"
  >
    <div className="flex items-center gap-2">
      <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: accent }} aria-hidden="true" />
      <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-[#667085] truncate">{label}</span>
    </div>
    <p className={`text-2xl font-bold font-mono tabular-nums tracking-tight truncate ${muted ? 'text-[#98A2B3]' : 'text-[#101722]'}`}>
      {value}
    </p>
    <p className="pt-2 border-t border-[#F0F2F5] text-[11px] text-[#667085] truncate">{footer}</p>
  </button>
);
