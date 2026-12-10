import type { PurchasedTicketDto, ResaleFeeConfigDto, ResaleListingDetailDto } from '@ticketshield/types';
import { mockTicketsApi, resaleListingsApi } from '@ticketshield/api-client';

const TERMINAL_GATE_STATUSES = new Set([
  'USED',
  'REFUNDED',
  'CANCELLED',
  'EXPIRED',
  'TRANSFERRED',
  'REVOKED',
]);

let cachedPurchasedTickets: PurchasedTicketDto[] | null = null;
let cachedMyListings: any[] | null = null;
let cachedMarketplaceListings: ResaleListingDetailDto[] | null = null;
let cachedFeePolicy: ResaleFeeConfigDto | null = null;

// Normalized uppercase ticketCode -> latest known gate status (e.g. 'USED')
const cachedGateStatuses = new Map<string, string>();

let inFlightPurchased: Promise<PurchasedTicketDto[]> | null = null;
let inFlightListings: Promise<any[]> | null = null;
let inFlightFeePolicy: Promise<ResaleFeeConfigDto> | null = null;

export function getCachedPurchasedTickets(): PurchasedTicketDto[] | null {
  return cachedPurchasedTickets;
}

export function getCachedMyListings(): any[] | null {
  return cachedMyListings;
}

export function getCachedMarketplaceListings(): ResaleListingDetailDto[] | null {
  return cachedMarketplaceListings;
}

export function setCachedMarketplaceListings(items: ResaleListingDetailDto[]): void {
  cachedMarketplaceListings = items;
}

export function getCachedFeePolicy(): ResaleFeeConfigDto | null {
  return cachedFeePolicy;
}

export async function fetchFeePolicyDeduped(): Promise<ResaleFeeConfigDto> {
  if (inFlightFeePolicy) return inFlightFeePolicy;

  inFlightFeePolicy = resaleListingsApi
    .getFeePolicy()
    .then((config) => {
      cachedFeePolicy = config;
      return config;
    })
    .finally(() => {
      inFlightFeePolicy = null;
    });

  return inFlightFeePolicy;
}

export function getCachedGateStatuses(): Map<string, string> {
  return new Map(cachedGateStatuses);
}

export function mergeCachedGateStatuses(statuses: Map<string, string>): void {
  statuses.forEach((value, key) => {
    const normalized = key?.trim().toUpperCase();
    const upperVal = value?.trim().toUpperCase();
    if (normalized && upperVal) {
      cachedGateStatuses.set(normalized, upperVal);
    }
  });
}

export function markTicketUsedInCache(params: {
  ticketCode?: string | null;
  listingId?: string | null;
  escrowId?: string | null;
}): void {
  const code = params.ticketCode?.trim().toUpperCase();
  if (code) {
    cachedGateStatuses.set(code, 'USED');
  }

  if (!cachedPurchasedTickets) return;

  const targetListingId = params.listingId?.trim().toLowerCase();
  const targetEscrowId = params.escrowId?.trim().toLowerCase();

  cachedPurchasedTickets = cachedPurchasedTickets.map((ticket) => {
    const matchesOrder =
      (targetListingId && ticket.listingId?.trim().toLowerCase() === targetListingId) ||
      (targetEscrowId && ticket.escrowId?.trim().toLowerCase() === targetEscrowId) ||
      (code && ticket.ticketPassCode?.trim().toUpperCase() === code);

    if (!matchesOrder && !ticket.bundleItems?.length) return ticket;

    if (ticket.bundleItems?.length) {
      let changed = false;
      const nextBundle = ticket.bundleItems.map((item) => {
        const itemCode = item.ticketCode?.trim().toUpperCase();
        const itemMatches =
          (code && itemCode === code) ||
          (targetListingId && item.listingId?.trim().toLowerCase() === targetListingId) ||
          (!code && matchesOrder);
        if (itemMatches && item.status !== 'USED') {
          changed = true;
          if (itemCode) cachedGateStatuses.set(itemCode, 'USED');
          return { ...item, status: 'USED' };
        }
        return item;
      });
      if (!changed && !matchesOrder) return ticket;
      const allUsed = nextBundle.every((item) => item.status === 'USED');
      return {
        ...ticket,
        status: allUsed ? 'USED' : ticket.status,
        bundleItems: nextBundle,
      };
    }

    if (ticket.ticketPassCode) {
      cachedGateStatuses.set(ticket.ticketPassCode.trim().toUpperCase(), 'USED');
    }
    return {
      ...ticket,
      status: 'USED',
    };
  });
}

/**
 * Deduplicated fetch for purchased tickets shared across Tickets, Orders, and Detail screens.
 */
export async function fetchPurchasedTicketsDeduped(): Promise<PurchasedTicketDto[]> {
  if (inFlightPurchased) return inFlightPurchased;

  inFlightPurchased = resaleListingsApi
    .getMyPurchasedTickets()
    .then((raw) => {
      const safe: PurchasedTicketDto[] = Array.isArray(raw)
        ? raw
        : (raw as any)?.data || (raw as any)?.items || [];
      cachedPurchasedTickets = safe;
      return safe;
    })
    .finally(() => {
      inFlightPurchased = null;
    });

  return inFlightPurchased;
}

/**
 * Deduplicated fetch for seller listings shared across Tickets, Orders, and Detail screens.
 */
export async function fetchMyListingsDeduped(): Promise<any[]> {
  if (inFlightListings) return inFlightListings;

  inFlightListings = resaleListingsApi
    .getMyListings()
    .then((raw) => {
      const safe: any[] = Array.isArray(raw)
        ? raw
        : (raw as any)?.data || (raw as any)?.items || [];
      cachedMyListings = safe;
      return safe;
    })
    .finally(() => {
      inFlightListings = null;
    });

  return inFlightListings;
}

/**
 * Fetches live gate status ONLY for tickets that are not already in a terminal state,
 * avoiding wasteful N-request fan-out for already checked-in / cancelled / refunded tickets.
 */
export async function fetchActiveGateStatuses(
  items: Array<{ code?: string | null; status?: string | null }>
): Promise<Map<string, string>> {
  const codesToCheck: string[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const code = item.code?.trim();
    if (!code) continue;
    const upper = code.toUpperCase();
    if (seen.has(upper)) continue;
    seen.add(upper);

    const knownStatus = (item.status || cachedGateStatuses.get(upper) || '').trim().toUpperCase();
    if (TERMINAL_GATE_STATUSES.has(knownStatus)) continue;

    codesToCheck.push(code);
  }

  if (codesToCheck.length === 0) {
    return getCachedGateStatuses();
  }

  const live = await mockTicketsApi
    .getTicketStatuses(codesToCheck)
    .catch(() => new Map<string, string>());

  mergeCachedGateStatuses(live);
  return getCachedGateStatuses();
}

/**
 * Background warm-up right after login/startup so switching to Tickets or Orders is instant (0ms).
 */
export function prefetchUserPortfolio(): void {
  void Promise.all([
    fetchPurchasedTicketsDeduped().catch(() => []),
    fetchMyListingsDeduped().catch(() => []),
    fetchFeePolicyDeduped().catch(() => null),
  ]);
}

export function clearMobileDataCache(): void {
  cachedPurchasedTickets = null;
  cachedMyListings = null;
  cachedMarketplaceListings = null;
  cachedFeePolicy = null;
  cachedGateStatuses.clear();
  inFlightPurchased = null;
  inFlightListings = null;
  inFlightFeePolicy = null;
}
