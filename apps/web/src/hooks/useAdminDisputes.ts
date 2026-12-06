import { useQuery } from '@tanstack/react-query';
import { disputesApi } from '@ticketshield/api-client';

/** Organizer reports can change in another session while an admin is reviewing a case. */
export const useAdminDisputes = (searchKeyword: string) => useQuery({
  queryKey: ['admin', 'disputes', searchKeyword],
  queryFn: () => disputesApi.getDisputes('ALL', searchKeyword),
  staleTime: 0,
  refetchInterval: false,
  refetchOnWindowFocus: 'always',
  refetchOnMount: 'always',
  refetchOnReconnect: 'always',
  retry: 1,
});
