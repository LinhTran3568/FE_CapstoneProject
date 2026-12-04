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
 * Dashboard admin (thiết kế lại 4/12). Trả lời hai câu, theo thứ tự:
 * 1. Có gì đang chờ không? Khối "Waiting now": mỗi khoản tiền đang chờ kèm việc hệ thống sẽ tự làm và lúc nào (BR-G07).
 * 2. Sàn chạy thế nào? Tiền vào chia 4 phần cộng lại đúng bằng tiền vào, rồi doanh thu theo ngày, theo sự kiện,
 *    kho vé, người dùng và bảng sự kiện.
 * Cấu hình (phí, hạn giữ tiền, trần giá) nằm ở trang Config; điều hướng nằm ở thanh menu.
 */
export const AdminDashboardPage: React.FC = () => {
  const [range, setRange] = useState<DashboardRange>('All');
  const [rangeAnchor, setRangeAnchor] = useState<Date>(() => new Date());
  const analytics = useAdminAnalytics(range, rangeAnchor);
  const previous = usePreviousPeriodAnalytics(range, rangeAnchor);
  // BE đếm người mua, người bán theo khoảng ngày, nên khối kho vé và người dùng luôn đọc bản All.
  // Khi đang chọn All thì 2 query trùng key, React Query chỉ gọi 1 lần.
  const allTimeAnalytics = useAdminAnalytics('All', rangeAnchor);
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
    if (range !== 'All') {
      void allTimeAnalytics.refetch();
      void previous.refetch();
    }
  };

  const updatedAt = analytics.dataUpdatedAt ? new Date(analytics.dataUpdatedAt) : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5EAF0] pb-4">
        <h1 className="text-xl font-bold text-[#101722] tracking-tight">Dashboard</h1>
        <div className="flex items-center gap-3 flex-wrap">
          <DashboardRangePicker value={range} onChange={changeRange} />
          {updatedAt && (
            <span className="text-[11px] font-mono text-[#667085] hidden md:inline">
              Updated {updatedAt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          )}
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="px-3 py-1.5 rounded-lg bg-white border border-[#E5EAF0] text-[#101722] hover:bg-slate-50 text-xs font-medium flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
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
        allTimeData={allTimeAnalytics.data}
        allTimeFailed={allTimeAnalytics.isError && !allTimeAnalytics.data}
        onRetryAllTime={() => void allTimeAnalytics.refetch()}
        range={range}
        capByEvent={caps.data ? capByEvent : undefined}
      />
    </div>
  );
};
