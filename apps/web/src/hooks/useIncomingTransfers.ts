import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi } from '@ticketshield/api-client';

export const incomingTransfersKey = ['admin', 'incoming-transfers'] as const;

/** BR-E07: the incoming-money ledger. No auto refresh: the admin presses Refresh. */
export const useIncomingTransfers = (status: string) =>
  useQuery({
    queryKey: [...incomingTransfersKey, status],
    queryFn: () => adminApi.getIncomingTransfers(status || undefined),
    refetchOnWindowFocus: false,
  });

/** Matches an unmatched transfer to an order, then refreshes the ledger and the money figures. */
export const useMatchIncomingTransfer = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, paymentReference }: { id: string; paymentReference: string }) =>
      adminApi.matchIncomingTransfer(id, paymentReference),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: incomingTransfersKey });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'transactions'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'analytics'] });
    },
  });
};
