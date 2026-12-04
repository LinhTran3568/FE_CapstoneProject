import { useQuery } from '@tanstack/react-query';
import { resaleListingsApi, ResaleFeeConfigDto } from '@ticketshield/api-client';
import { calculateBuyerFee, calculateSellerFee } from '../utils/resaleFees';

export { calculateBuyerFee, calculateSellerFee, roundHalfEven } from '../utils/resaleFees';

export const useResaleFeeConfig = () => {
  const query = useQuery<ResaleFeeConfigDto>({
    queryKey: ['resale-fee-config'],
    queryFn: async () => {
      return await resaleListingsApi.getFeePolicy();
    },
    staleTime: 30 * 1000, // 30s cache
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });

  const config = query.data;

  const buyerFeePercent = config ? Number((config.buyerFeePercentage * 100).toFixed(2)) : 0;
  const sellerFeePercent = config ? Number((config.sellerFeePercentage * 100).toFixed(2)) : 0;

  return {
    ...query,
    config,
    buyerFeePercent,
    sellerFeePercent,
    minBuyerFee: config?.minimumBuyerFee ?? 0,
    minSellerFee: config?.minimumSellerFee ?? 0,
    calcBuyerFee: (price: number) => calculateBuyerFee(price, config),
    calcSellerFee: (price: number) => calculateSellerFee(price, config),
  };
};
