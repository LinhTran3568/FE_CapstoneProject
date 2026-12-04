import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { adminApi } from '@ticketshield/api-client';
import { RefreshCw } from 'lucide-react';
import {
  DashboardAnalyticsPanels,
  DashboardMoneyFlow,
  DashboardRangePicker,
  NeedsAttention,
} from '../components/admin/DashboardAnalytics';
import { useAdminAnalytics, useAdminAttention, usePreviousPeriodAnalytics } from '../hooks/useAdminAnalytics';
import { useNow } from '../hooks/useNow';
import type { DashboardRange } from '../utils/adminOps';

/**
 * Admin Dashboard — clean executive overview:
 * 1. Compact attention banner (only shown when something actually needs attention).
 * 2. 4 essential KPI cards (Money in, Platform revenue, Paid to sellers, Held in escrow) — clickable for full formula.
 * 3. 2 essential charts side-by-side (Revenue trend + Revenue/GMV by event).
 * 4. Clean Events table with clickable GMV & Revenue breakdown cells.
 */
export const AdminDashboardPage: React.FC = () => {
  const [range, setRange] = useState<DashboardRange>('All');
  const [rangeAnchor, setRangeAnchor] = useState<Date>(() => new Date());
  const analytics = useAdminAnalytics(range, rangeAnchor);
  const previous = usePreviousPeriodAnalytics(range, rangeAnchor);
  const attention = useAdminAttention();
  const caps = useQuery({
    queryKey: ['admin', 'event-markups'],
    queryFn: () => adminApi.getAllEventMarkups(),
    refetchOnWindowFocus: false,
  });
  const now = useNow(60_000);

  const capByEvent = useMemo(
    () =>
      Object.fromEntries((caps.data ?? []).map((e) => [e.eventId, Number(e.maxResaleMarkupPercentage) || 0])) as Record<string, number>,
    [caps.data]
  );

  const changeRange = (next: DashboardRange) => {
    setRange(next);
    setRangeAnchor(new Date());
  };

  const refreshing = analytics.isFetching || attention.isFetching;
  const refresh = () => {
    void analytics.refetch();
    void attention.refetch();
    void caps.refetch();
    if (range !== 'All') void previous.refetch();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5EAF0] pb-4">
        <h1 className="text-xl font-bold text-[#101722] tracking-tight">Dashboard</h1>
        <div className="flex items-center gap-2.5 flex-wrap">
          <DashboardRangePicker value={range} onChange={changeRange} />
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="px-3 py-1.5 rounded-lg bg-white border border-[#E5EAF0] text-[#101722] hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#667085] ${refreshing ? 'animate-spin text-[#F45135]' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <NeedsAttention
        items={attention.data?.items}
        isPending={attention.isPending}
        isError={attention.isError}
        onRetry={() => void attention.refetch()}
        now={now}
      />

      <DashboardMoneyFlow
        range={range}
        previousInflow={range === 'All' ? undefined : previous.data?.revenue.totalInflow}
        analytics={{
          data: analytics.data,
          isPending: analytics.isPending,
          isError: analytics.isError,
          isFetching: analytics.isFetching,
          error: analytics.error,
          refetch: () => void analytics.refetch(),
        }}
      />

      <DashboardAnalyticsPanels
        data={analytics.data}
        range={range}
        capByEvent={caps.data ? capByEvent : undefined}
      />
    </div>
  );
};
