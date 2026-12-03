import type { ResaleFeeConfigDto } from '@ticketshield/types';

/**
 * D1 / item 25: the backend rounds fees with .NET decimal Math.Round, which rounds a half to the even
 * neighbour (500.5 -> 500, 501.5 -> 502). JavaScript's Math.round always rounds a half up, so the web
 * preview could be 1 VND off the amount the QR asks for.
 */
export const roundHalfEven = (value: number): number => {
  const lower = Math.floor(value);
  const fraction = value - lower;
  if (Math.abs(fraction - 0.5) < 1e-9) return lower % 2 === 0 ? lower : lower + 1;
  return Math.round(value);
};

/** Mirrors DynamicResaleFeeCalculator: max(price x rate, minimum), then rounded half to even. */
export const calculateBuyerFee = (price: number, config?: ResaleFeeConfigDto | null) => {
  if (!config) {
    return {
      buyerFee: 0,
      percentageFee: 0,
      isMinimumApplied: false,
      totalBuyerPaid: price,
      buyerPercentageFormatted: '0%',
    };
  }
  const rawPercentageFee = price * config.buyerFeePercentage;
  const isMinimumApplied = config.minimumBuyerFee > 0 && rawPercentageFee < config.minimumBuyerFee;
  const buyerFee = roundHalfEven(Math.max(rawPercentageFee, config.minimumBuyerFee));
  return {
    buyerFee,
    percentageFee: roundHalfEven(rawPercentageFee),
    isMinimumApplied,
    totalBuyerPaid: roundHalfEven(price + buyerFee),
    buyerPercentageFormatted: `${Number((config.buyerFeePercentage * 100).toFixed(2))}%`,
  };
};

export const calculateSellerFee = (price: number, config?: ResaleFeeConfigDto | null) => {
  if (!config) {
    return {
      sellerFee: 0,
      percentageFee: 0,
      isMinimumApplied: false,
      netSellerPayout: price,
      sellerPercentageFormatted: '0%',
    };
  }
  const rawPercentageFee = price * config.sellerFeePercentage;
  const isMinimumApplied = config.minimumSellerFee > 0 && rawPercentageFee < config.minimumSellerFee;
  const sellerFee = roundHalfEven(Math.max(rawPercentageFee, config.minimumSellerFee));
  return {
    sellerFee,
    percentageFee: roundHalfEven(rawPercentageFee),
    isMinimumApplied,
    netSellerPayout: Math.max(0, roundHalfEven(price - sellerFee)),
    sellerPercentageFormatted: `${Number((config.sellerFeePercentage * 100).toFixed(2))}%`,
  };
};

/**
 * BR-L07 (item 21): a price must be strictly greater than the minimum seller fee, otherwise the seller
 * would receive nothing. Returns the message to show under the price field, or null when the price is fine.
 */
export const minimumSellerFeeError = (price: number, config?: ResaleFeeConfigDto | null): string | null => {
  const minimum = config?.minimumSellerFee ?? 0;
  if (minimum > 0 && price > 0 && price <= minimum) {
    return `The price must be greater than the minimum seller fee (${minimum.toLocaleString('vi-VN')} VND), otherwise you would receive nothing.`;
  }
  return null;
};
