import * as signalR from '@microsoft/signalr';
import { API_CONFIG } from '@ticketshield/api-client';
import { secureStorage } from './secureStore';

export type RealtimeEventName =
  | 'PaymentApproved'
  | 'OrderSettled'
  | 'PayoutCompleted'
  | 'MarketplaceListingChanged'
  | 'HoldExpired';

type RealtimeHandler = (payload?: any) => void;

const ALL_EVENTS: RealtimeEventName[] = [
  'PaymentApproved',
  'OrderSettled',
  'PayoutCompleted',
  'MarketplaceListingChanged',
  'HoldExpired',
];

const listeners = new Map<RealtimeEventName, Set<RealtimeHandler>>();
const activeListings = new Set<string>();
let joinMarketplaceCount = 0;

let connection: signalR.HubConnection | null = null;
let startPromise: Promise<void> | null = null;
let currentHubUrl: string | null = null;

function getHubUrl(): string {
  return `${API_CONFIG.baseURL.replace(/\/api\/v1\/?$/, '')}/hubs/payment`;
}

function dispatch(event: RealtimeEventName, payload: any): void {
  const handlers = listeners.get(event);
  if (!handlers || handlers.size === 0) return;
  handlers.forEach((handler) => {
    try {
      handler(payload);
    } catch {
      // Never let one subscriber break others
    }
  });
}

async function syncJoinedGroups(conn: signalR.HubConnection): Promise<void> {
  if (conn.state !== signalR.HubConnectionState.Connected) return;
  const tasks: Promise<unknown>[] = [];
  if (joinMarketplaceCount > 0) {
    tasks.push(conn.invoke('JoinMarketplace').catch(() => {}));
  }
  activeListings.forEach((listingId) => {
    tasks.push(conn.invoke('JoinListing', listingId).catch(() => {}));
  });
  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
}

function buildConnection(hubUrl: string): signalR.HubConnection {
  const conn = new signalR.HubConnectionBuilder()
    .withUrl(hubUrl, {
      // Hermes/whatwg-fetch cannot represent Android's network status 0 during Long Polling.
      transport: signalR.HttpTransportType.WebSockets,
      accessTokenFactory: async () => (await secureStorage.getAccessToken()) ?? '',
    })
    .withAutomaticReconnect([0, 1500, 3000, 5000, 10000])
    .configureLogging(signalR.LogLevel.Warning)
    .build();

  for (const eventName of ALL_EVENTS) {
    conn.on(eventName, (payload?: any) => dispatch(eventName, payload));
  }

  conn.onreconnected(() => {
    void syncJoinedGroups(conn);
  });

  return conn;
}

/**
 * Ensures a single shared WebSocket connection to /hubs/payment is running.
 * Multiple screens (Marketplace, Tickets, Orders, Ticket Detail) share this one socket.
 */
export async function ensureRealtimeConnected(): Promise<void> {
  const hubUrl = getHubUrl();
  if (!hubUrl || hubUrl === '/hubs/payment') return;

  if (connection && currentHubUrl !== hubUrl) {
    await disconnectRealtime();
  }

  if (!connection) {
    currentHubUrl = hubUrl;
    connection = buildConnection(hubUrl);
  }

  if (connection.state === signalR.HubConnectionState.Connected) {
    return;
  }

  if (startPromise) {
    return startPromise;
  }

  const conn = connection;
  startPromise = conn
    .start()
    .then(async () => {
      if (connection !== conn) {
        await conn.stop().catch(() => {});
        return;
      }
      await syncJoinedGroups(conn);
    })
    .catch(() => {
      // Transient offline / negotiation failure; next subscribe or reconnect will retry.
    })
    .finally(() => {
      startPromise = null;
    });

  return startPromise;
}

export function subscribeRealtime(
  event: RealtimeEventName,
  handler: RealtimeHandler
): () => void {
  let set = listeners.get(event);
  if (!set) {
    set = new Set();
    listeners.set(event, set);
  }
  set.add(handler);
  void ensureRealtimeConnected();

  return () => {
    set?.delete(handler);
  };
}

export function subscribeMarketplaceGroup(): () => void {
  joinMarketplaceCount += 1;
  if (connection?.state === signalR.HubConnectionState.Connected && joinMarketplaceCount === 1) {
    void connection.invoke('JoinMarketplace').catch(() => {});
  } else {
    void ensureRealtimeConnected();
  }

  return () => {
    joinMarketplaceCount = Math.max(0, joinMarketplaceCount - 1);
    if (joinMarketplaceCount === 0 && connection?.state === signalR.HubConnectionState.Connected) {
      void connection.invoke('LeaveMarketplace').catch(() => {});
    }
  };
}

export function joinListingGroups(listingIds: string[]): void {
  const toJoin: string[] = [];
  for (const raw of listingIds) {
    const id = raw?.trim();
    if (!id || activeListings.has(id)) continue;
    activeListings.add(id);
    toJoin.push(id);
  }

  if (toJoin.length === 0) return;

  if (connection?.state === signalR.HubConnectionState.Connected) {
    void Promise.all(toJoin.map((id) => connection!.invoke('JoinListing', id).catch(() => {})));
  } else {
    void ensureRealtimeConnected();
  }
}

export async function disconnectRealtime(): Promise<void> {
  const conn = connection;
  connection = null;
  startPromise = null;
  currentHubUrl = null;
  activeListings.clear();
  joinMarketplaceCount = 0;

  if (conn && conn.state !== signalR.HubConnectionState.Disconnected) {
    await conn.stop().catch(() => {});
  }
}
