/**
 * Subdomain detection utility for TicketShield
 * Supports separating Organizer Portal (BTC) and Primary Storefront from Resale Marketplace.
 */

export const isOrganizerSubdomain = (): boolean => {
  if (typeof window === 'undefined') return false;
  const hostname = window.location.hostname.toLowerCase();
  return (
    hostname.startsWith('organizer.') ||
    hostname.startsWith('btc.')
  );
};

export const isStorefrontSubdomain = (): boolean => {
  if (typeof window === 'undefined') return false;
  const hostname = window.location.hostname.toLowerCase();
  return hostname.startsWith('store.') || hostname.startsWith('primary.');
};

/**
 * Returns the URL for Organizer Console based on current environment
 */
export const getOrganizerUrl = (): string => {
  if (typeof window === 'undefined') return '/organizer';
  const { protocol, host, hostname, port } = window.location;

  // Local development
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return `${protocol}//organizer.localhost${port ? `:${port}` : ''}/`;
  }

  // Production domain: organizer.ticketshield.id.vn
  if (hostname.endsWith('ticketshield.id.vn')) {
    return `${protocol}//organizer.ticketshield.id.vn/`;
  }

  // Fallback to route
  return '/organizer';
};

/**
 * Returns the URL for Main Marketplace based on current environment
 */
export const getMainMarketplaceUrl = (): string => {
  if (typeof window === 'undefined') return '/';
  const { protocol, host, hostname, port } = window.location;

  if (hostname.startsWith('organizer.') || hostname.startsWith('btc.')) {
    const mainHost = hostname.replace(/^(organizer|btc)\./, '');
    return `${protocol}//${mainHost}${port ? `:${port}` : ''}/`;
  }

  return '/';
};

/**
 * Returns the Primary Store URL on the main customer-facing domain.
 * Organizer routes are isolated, so /storefront must not be opened on the
 * organizer subdomain.
 */
export const getPrimaryStoreUrl = (): string => {
  const mainMarketplaceUrl = getMainMarketplaceUrl();
  return `${mainMarketplaceUrl.replace(/\/$/, '')}/storefront`;
};
