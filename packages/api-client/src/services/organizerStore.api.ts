import { getApiBaseUrl } from './client';
import type { MockTicketDto } from '@ticketshield/types';

export const DEFAULT_ORGANIZER_PORT = 5006; // TicketShield.AntiBot.Gateway
export const DEFAULT_MOCK_ORGANIZER_PORT = 5001; // MockOrganizer.API direct
export const ORGANIZER_API_PATH = '/api/organizer';

const dynamicSlugCache = new Map<string, string>();

let customOrganizerApiBase: string | null = null;
let customMockOrganizerApiBase: string | null = null;
let activePortOverride: number | null = null;

export const setOrganizerApiBaseUrl = (url: string): void => {
  customOrganizerApiBase = url;
};

export const setMockOrganizerApiBaseUrl = (url: string): void => {
  customMockOrganizerApiBase = url;
};

export const resetOrganizerPortOverride = (): void => {
  activePortOverride = null;
};

export const getOrganizerPortFromEnv = (): number => {
  try {
    const globalObj = typeof globalThis !== 'undefined' ? (globalThis as any) : {};
    const win = typeof window !== 'undefined' ? (window as any) : {};
    const env = globalObj?.process?.env || win?.__ENV__ || {};
    const portVal = env.EXPO_PUBLIC_ORGANIZER_PORT || env.VITE_ORGANIZER_PORT || env.ORGANIZER_PORT;
    if (portVal && !isNaN(Number(portVal))) {
      return Number(portVal);
    }
  } catch {}
  return DEFAULT_ORGANIZER_PORT;
};

export const getOrganizerPort = (): number => {
  if (activePortOverride) {
    return activePortOverride;
  }
  return getOrganizerPortFromEnv();
};

export const getMockOrganizerPort = (): number => {
  try {
    const globalObj = typeof globalThis !== 'undefined' ? (globalThis as any) : {};
    const win = typeof window !== 'undefined' ? (window as any) : {};
    const env = globalObj?.process?.env || win?.__ENV__ || {};
    const portVal =
      env.EXPO_PUBLIC_MOCK_ORGANIZER_PORT ||
      env.VITE_MOCK_ORGANIZER_PORT ||
      env.MOCK_ORGANIZER_PORT;
    if (portVal && !isNaN(Number(portVal))) {
      return Number(portVal);
    }
  } catch {}
  return DEFAULT_MOCK_ORGANIZER_PORT;
};

export const getOrganizerApiBase = (): string => {
  if (customOrganizerApiBase) {
    const clean = customOrganizerApiBase.replace(/\/$/, '');
    return clean.endsWith(ORGANIZER_API_PATH) ? clean : `${clean}${ORGANIZER_API_PATH}`;
  }

  try {
    const globalObj = typeof globalThis !== 'undefined' ? (globalThis as any) : {};
    const win = typeof window !== 'undefined' ? (window as any) : {};
    const env = globalObj?.process?.env || win?.__ENV__ || {};
    const envUrl =
      env.VITE_ORGANIZER_API_BASE_URL ||
      env.VITE_ORGANIZER_API_URL ||
      env.EXPO_PUBLIC_ORGANIZER_API_BASE_URL ||
      env.EXPO_PUBLIC_ORGANIZER_API_URL;
    if (envUrl) {
      const clean = String(envUrl).replace(/\/$/, '');
      return clean.endsWith(ORGANIZER_API_PATH) ? clean : `${clean}${ORGANIZER_API_PATH}`;
    }

    const coreApiBase = getApiBaseUrl();
    if (coreApiBase) {
      const parsed = new URL(coreApiBase);
      const port = getOrganizerPortFromEnv();
      return `${parsed.protocol}//${parsed.hostname}:${port}${ORGANIZER_API_PATH}`;
    }
  } catch {}

  const port = getOrganizerPortFromEnv();
  return `http://localhost:${port}${ORGANIZER_API_PATH}`;
};

async function fetchWithOrganizerFallback(
  path: string,
  options?: RequestInit
): Promise<Response> {
  const base = getOrganizerApiBase();
  const gatewayPort = getOrganizerPortFromEnv();
  const readOnly = !options?.method || options.method.toUpperCase() === 'GET';
  const address = base + path;
  if (!readOnly || !/^https?:\/\//i.test(base)) return fetch(address, options);
  const url = new URL(address);
  const fallbackPort = getMockOrganizerPort();
  if (url.port !== String(gatewayPort) || gatewayPort === fallbackPort) return fetch(address, options);

  const firstPort = activePortOverride ?? gatewayPort;
  url.port = String(firstPort);
  try {
    return await fetch(url.toString(), options);
  } catch {
    const nextPort = firstPort === gatewayPort ? fallbackPort : gatewayPort;
    url.port = String(nextPort);
    const response = await fetch(url.toString(), options);
    if (response.ok) activePortOverride = nextPort === gatewayPort ? null : nextPort;
    return response;
  }
}

export const getMockOrganizerBaseUrl = (): string => {
  if (customMockOrganizerApiBase) {
    return customMockOrganizerApiBase
      .replace(/\/$/, '')
      .replace(/\/api\/organizer$/, '');
  }

  try {
    const globalObj = typeof globalThis !== 'undefined' ? (globalThis as any) : {};
    const win = typeof window !== 'undefined' ? (window as any) : {};
    const env = globalObj?.process?.env || win?.__ENV__ || {};
    const envUrl =
      env.VITE_MOCK_ORGANIZER_API_BASE_URL ||
      env.EXPO_PUBLIC_MOCK_ORGANIZER_API_BASE_URL ||
      env.MOCK_ORGANIZER_API_BASE_URL;

    if (envUrl) {
      return String(envUrl)
        .replace(/\/$/, '')
        .replace(/\/api\/organizer$/, '');
    }

    // MockOrganizer is a separate service from the AntiBot gateway. Do not
    // derive this URL from getOrganizerApiBase(), whose default is :5006.
    const coreApiBase = getApiBaseUrl();
    if (coreApiBase) {
      const parsed = new URL(coreApiBase);
      // Production HTTPS gateways (e.g. https://api.ticketshield.id.vn) do not expose :5001;
      // route to the organizer subdomain instead of hanging on a blocked port.
      if (parsed.protocol === 'https:' && !parsed.port && parsed.hostname.startsWith('api.')) {
        return `https://organizer.${parsed.hostname.slice(4)}`;
      }
      return `${parsed.protocol}//${parsed.hostname}:${getMockOrganizerPort()}`;
    }
  } catch {}

  return `http://localhost:${getMockOrganizerPort()}`;
};

/** Direct HTTP API exposed by MockOrganizer (:5001 by default). */
export const getMockOrganizerApiBase = (): string =>
  `${getMockOrganizerBaseUrl()}${ORGANIZER_API_PATH}`;

export interface OrganizerBackendTier {
  id: string;
  eventId: string;
  tierName: string;
  price: number;
  totalQuantity: number;
  availableQuantity: number;
  createdAt?: string;
}

export interface ClientTelemetry {
  is_webdriver: 0 | 1;
  virtual_gpu_detected?: 0 | 1;
  prototype_tampered?: 0 | 1;
  canvas_hash?: string;
  canvas_tampered?: 0 | 1;
  webgl_renderer?: string;
  webgl_vendor?: string;
  action_interval_std_dev?: number;
  device_fingerprint: string;
  nonce: string;
  client_timestamp: number;
  client_user_agent?: string;
}

export interface SessionTokenResponse {
  sessionToken: string;
  tierId: string;
  nonce?: string;
  issuedAtUtc: string;
  expiresInSeconds: number;
}

export interface OrganizerCheckoutRequest {
  additionalItems?: { tierId: string; quantity: number; sessionToken: string }[];
  tierId: string;
  quantity: number;
  buyerEmail: string;
  buyerName: string;
  buyerPhone: string;
  telemetry?: ClientTelemetry;
  sessionToken?: string;
  challengeToken?: string;
  challengeProvider?: string;
}

export interface OrganizerCheckoutResponse {
  orderId: string;
  tierId: string;
  eventId: string;
  tierName: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  status: string;
  remainingAvailable: number;
  tickets: Array<{
    ticketCode: string;
    seatZone?: string;
    originalPrice?: number;
    ownerEmail: string;
    ownerName: string;
    ownerPhone: string;
    status: string;
  }>;
  antiBot?: {
    decision: string;
    riskScore: number;
    isFailOpen: boolean;
    guardDurationMs: number;
  };
  telemetry?: {
    timeToCheckoutSeconds: number;
    concurrentHoldCount: number;
    burstRate10s: number;
    deviceAccountOverlap: number;
    executionDurationMs: number;
    redisDurationMs: number;
    isSessionValid: boolean;
  };
}

export interface OrganizerGenerateTicketRequest {
  eventId: string;
  seatZone: string;
  tierName: string;
  originalPrice: number;
  ownerEmail: string;
  ownerName: string;
  ownerPhone: string;
  organizerId?: string;
}

export interface AntiBotPolicyConfig {
  allowThreshold: number;
  blockThreshold: number;
  guardTimeoutMs: number;
  challengeMode?: 'turnstile' | 'recaptcha' | 'sequential';
  maxClockSkewSeconds?: number;
  updatedAtUtc?: string;
  lastUpdatedAtUtc?: string;
  updatedBy?: string;
}

export interface UpdateAntiBotPolicyRequest {
  eventId?: string;
  allowThreshold?: number;
  blockThreshold?: number;
  guardTimeoutMs?: number;
  challengeMode?: string;
  maxClockSkewSeconds?: number;
  updatedBy?: string;
}

export interface AntiBotAnalyticsSummary {
  totalRequests: number;
  totalAllow: number;
  totalChallenge: number;
  totalBlock: number;
  failOpenCount: number;
  meanLatencyMs: number;
  botRatePercent: number;
  p95LatencyMs: number;
  eventId?: string;
  tierId?: string;

  // Web portal metrics & policy
  currentPolicy?: AntiBotPolicyConfig;
  totalEvaluations?: number;
  averageLatencyMs?: number;
  allowCount?: number;
  allowPercentage?: number;
  challengeCount?: number;
  challengePercentage?: number;
  blockCount?: number;
  blockPercentage?: number;
  recentLogs?: any[];
}

export interface EventMediaConfig {
  eventId: string;
  posterUrl: string;
  bannerUrl: string;
  stageLayoutUrl: string;
  updatedAt?: string;
}

export interface UpdateEventMediaPayload {
  posterUrl?: string;
  bannerUrl?: string;
  stageLayoutUrl?: string;
}

export type CheckoutChallengeProvider = 'turnstile' | 'recaptcha' | 'sequential';

export class OrganizerCheckoutError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retryAfterSeconds?: number,
    public readonly challengeProvider?: CheckoutChallengeProvider,
    public readonly isHardCutoff = false,
  ) {
    super(message);
  }
}

async function readCheckoutError(response: Response): Promise<OrganizerCheckoutError> {
  const body = await response.json().catch(() => null);
  const status = response.status;
  const code = typeof body?.code === 'string' ? body.code : '';
  const header = response.headers.get('Retry-After')?.trim();
  let seconds = Number(body?.retryAfterSeconds ?? body?.cooldownSeconds ?? body?.retryAfter);
  if (header) {
    seconds = /^\d+$/.test(header) ? Number(header) : Math.ceil((Date.parse(header) - Date.now()) / 1000);
  }
  const wait = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : undefined;
  let provider: CheckoutChallengeProvider | undefined;
  let message = 'Couldn’t complete your order. Please try again.';
  if (status === 403 && (body?.challengeRequired || body?.decision === 'Challenge')) {
    const mode = body.preferredProvider ?? body.challengeMode;
    provider = mode === 'turnstile' || mode === 'sequential' ? mode : 'recaptcha';
    message = 'Please complete verification.';
  } else if (code === 'CheckoutContextMissing') {
    message = 'Couldn’t start checkout. Please try again.';
  } else if (code === 'RefreshLimitExceeded') {
    message = 'Your checkout session has ended. Start again to continue.';
  } else if (code === 'ChallengeTokenInvalid' || code === 'ChallengeTokenReplayed') {
    message = 'Verification wasn’t accepted. Please try again.';
  } else if (code === 'ReplayBlocked' || code === 'REPLAY') {
    message = 'This request was already submitted. Check your tickets before trying again.';
  } else if (status === 409 && typeof body?.available === 'number') {
    message = 'There aren’t enough tickets left. Please update your selection.';
  } else if (status === 503) {
    message = 'The service is temporarily unavailable. Please try again.';
  } else if (status === 403 || status === 429) {
    message = 'Checkout is temporarily unavailable. Please try again later.';
  } else if (status === 404) {
    message = 'Tickets are currently unavailable. Please check your selection.';
  }
  return new OrganizerCheckoutError(status, code, message, wait, provider, body?.isHardCutoff === true);
}

export const organizerStoreApi = {
  createSession: async (tierId: string): Promise<SessionTokenResponse> => {
    return organizerStoreApi.getCheckoutSession(tierId);
  },

  getEventsCatalog: async (): Promise<any[]> => {
    const res = await fetchWithOrganizerFallback('/events', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    return res.json();
  },

  getEventTiers: async (eventIdOrSlug: string, eventName?: string): Promise<OrganizerBackendTier[]> => {
    const key = eventIdOrSlug.toLowerCase().trim();

    const cachedSlug = dynamicSlugCache.get(key);
    const targetSlug = cachedSlug || eventIdOrSlug;

    try {
      const directRes = await fetchWithOrganizerFallback(`/events/${encodeURIComponent(targetSlug)}/tiers`, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (directRes.ok) {
        return await directRes.json();
      }
    } catch {}

    try {
      const catalog = await organizerStoreApi.getEventsCatalog();
      if (Array.isArray(catalog) && catalog.length > 0) {
        const targetName = (eventName || '').toLowerCase().trim();
        const matched = catalog.find((e: any) => {
          if (!e) return false;
          const extId = String(e.externalEventId || '').toLowerCase();
          const name = String(e.name || '').toLowerCase();
          if (extId === key) return true;
          if (targetName && (name.includes(targetName) || targetName.includes(name))) return true;
          return false;
        }) || catalog[0];

        if (matched?.externalEventId) {
          dynamicSlugCache.set(key, matched.externalEventId);
          const matchedRes = await fetchWithOrganizerFallback(`/events/${encodeURIComponent(matched.externalEventId)}/tiers`, {
            cache: 'no-store',
            headers: { Accept: 'application/json' },
          });
          if (matchedRes.ok) {
            return await matchedRes.json();
          }
        }
      }
    } catch (err) {
      console.log('[organizerStoreApi] Dynamic catalog resolution error:', err);
    }

    throw new Error(`Ticket tiers not found for event "${eventName || eventIdOrSlug}"`);
  },

  getCheckoutSession: async (tierId: string): Promise<SessionTokenResponse> => {
    const res = await fetch(getOrganizerApiBase() + `/orders/session?tierId=${encodeURIComponent(tierId)}`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw await readCheckoutError(res);
    return res.json();
  },

  refreshCheckoutSession: async (tierId: string, previousToken?: string): Promise<SessionTokenResponse> => {
    if (!previousToken) {
      return organizerStoreApi.getCheckoutSession(tierId);
    }
    const query = `tierId=${encodeURIComponent(tierId)}&previousToken=${encodeURIComponent(previousToken)}`;
    const res = await fetch(getOrganizerApiBase() + `/orders/session/refresh?${query}`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (res.status === 404) return organizerStoreApi.getCheckoutSession(tierId);
    if (!res.ok) throw await readCheckoutError(res);
    return res.json();
  },

  checkout: async (request: OrganizerCheckoutRequest): Promise<OrganizerCheckoutResponse> => {
    const path = request.additionalItems?.length ? '/orders/checkout/cart' : '/orders/checkout';
    // A lost response can follow a committed order. Send each checkout exactly once.
    const res = await fetch(getOrganizerApiBase() + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(request),
    });
    if (!res.ok) throw await readCheckoutError(res);
    return res.json();
  },

  getTickets: async (search?: string, status?: string): Promise<MockTicketDto[]> => {
    const params = new URLSearchParams();
    if (search) params.append('search', search);
    if (status) params.append('status', status);
    const res = await fetchWithOrganizerFallback(`/tickets?${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Unable to fetch tickets from organizer (HTTP ${res.status})`);
    }
    return res.json();
  },

  generateTicket: async (request: OrganizerGenerateTicketRequest): Promise<any> => {
    const res = await fetchWithOrganizerFallback(`/tickets/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(request),
    });
    if (!res.ok) {
      const errorJson = await res.json().catch(() => null);
      const msg = errorJson?.message || `HTTP ${res.status}`;
      throw new Error(`Unable to issue ticket in organizer system (${msg})`);
    }
    return res.json();
  },

  getAntiBotPolicy: async (eventId?: string): Promise<AntiBotPolicyConfig> => {
    const base = getMockOrganizerBaseUrl();
    const url = eventId ? `${base}/api/anti-bot/policy?eventId=${encodeURIComponent(eventId)}` : `${base}/api/anti-bot/policy`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Unable to load policy configuration (HTTP ${res.status})`);
    return res.json();
  },

  updateAntiBotPolicy: async (payload: UpdateAntiBotPolicyRequest): Promise<AntiBotPolicyConfig> => {
    const base = getMockOrganizerBaseUrl();
    const res = await fetch(`${base}/api/anti-bot/policy`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => null);
      throw new Error(errJson?.message || `Policy update failed (HTTP ${res.status})`);
    }
    return res.json();
  },

  resetAntiBotPolicy: async (eventId?: string): Promise<AntiBotPolicyConfig> => {
    const base = getMockOrganizerBaseUrl();
    const url = eventId ? `${base}/api/anti-bot/policy/reset?eventId=${encodeURIComponent(eventId)}` : `${base}/api/anti-bot/policy/reset`;
    const res = await fetch(url, { method: 'POST', headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Unable to reset policy configuration (HTTP ${res.status})`);
    return res.json();
  },

  getAntiBotAnalytics: async (eventId?: string): Promise<AntiBotAnalyticsSummary> => {
    const base = getMockOrganizerBaseUrl();
    const url = eventId ? `${base}/api/anti-bot/analytics?eventId=${encodeURIComponent(eventId)}` : `${base}/api/anti-bot/analytics`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Unable to load anti-bot analytics (HTTP ${res.status})`);
    return res.json();
  },

  resetAntiBotAnalytics: async (eventId?: string): Promise<void> => {
    const base = getMockOrganizerBaseUrl();
    const url = eventId ? `${base}/api/anti-bot/analytics/reset?eventId=${encodeURIComponent(eventId)}` : `${base}/api/anti-bot/analytics/reset`;
    await fetch(url, { method: 'POST' });
  },

  getAllEventMedia: async (): Promise<Record<string, EventMediaConfig>> => {
    const res = await fetchWithOrganizerFallback('/events/media', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`Unable to load event media list (HTTP ${res.status})`);
    return res.json();
  },

  getEventMedia: async (eventId: string): Promise<EventMediaConfig> => {
    const res = await fetchWithOrganizerFallback(`/events/${encodeURIComponent(eventId)}/media`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`Unable to load media for event ${eventId} (HTTP ${res.status})`);
    return res.json();
  },

  updateEventMedia: async (eventId: string, payload: UpdateEventMediaPayload): Promise<EventMediaConfig> => {
    const res = await fetchWithOrganizerFallback(`/events/${encodeURIComponent(eventId)}/media`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`Unable to update media for event ${eventId} (HTTP ${res.status})`);
    return res.json();
  },

  resetEventMedia: async (eventId: string): Promise<EventMediaConfig> => {
    const res = await fetchWithOrganizerFallback(`/events/${encodeURIComponent(eventId)}/media/reset`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`Unable to reset media for event ${eventId} (HTTP ${res.status})`);
    return res.json();
  },
};
