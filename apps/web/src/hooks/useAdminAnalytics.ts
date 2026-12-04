import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { adminApi } from '@ticketshield/api-client';
import { previousRangeDates, rangeToDates, type DashboardRange } from '../utils/adminOps';

/**
 * Thống kê sàn cho Dashboard. Khoảng ngày chỉ áp cho doanh thu và bảng sự kiện.
 * Mốc ngày tính một lần theo `range` để key không đổi mỗi lần render.
 */
export const useAdminAnalytics = (range: DashboardRange, rangeStartedAt: Date) =>
  useQuery({
    queryKey: ['admin', 'analytics', range, rangeStartedAt.toDateString()],
    queryFn: () => adminApi.getPlatformAnalytics(rangeToDates(range, rangeStartedAt)),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

/** Kỳ liền trước cùng số ngày, chỉ để so tiền vào. All thì không gọi. */
export const usePreviousPeriodAnalytics = (range: DashboardRange, rangeStartedAt: Date) => {
  const window = previousRangeDates(range, rangeStartedAt);
  return useQuery({
    queryKey: ['admin', 'analytics', 'previous', range, rangeStartedAt.toDateString()],
    queryFn: () => adminApi.getPlatformAnalytics(window ?? {}),
    enabled: window !== null,
    refetchOnWindowFocus: false,
  });
};

/** Các việc đang chờ trên Dashboard (BR-G07). Làm mới mỗi phút vì có giờ hẹn. */
export const useAdminAttention = () =>
  useQuery({
    queryKey: ['admin', 'attention'],
    queryFn: () => adminApi.getAttention(),
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });
