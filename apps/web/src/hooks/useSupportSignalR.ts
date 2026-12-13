import { useEffect, useRef } from 'react';
import { HubConnectionBuilder, HttpTransportType, LogLevel } from '@microsoft/signalr';
import { API_CONFIG, TOKEN_STORAGE_KEY } from '@ticketshield/api-client';

export interface SupportSignalREvent {
  requestId?: string;
  kind?: string;
  occurredAt?: string;
}

export interface SupportSignalRBatchItem {
  requestId: string;
  requiresFullRefresh: boolean;
  kinds: string[];
}

export interface SupportSignalRBatch {
  items: SupportSignalRBatchItem[];
  hasWildcard: boolean;
}

export interface UseSupportSignalROptions {
  enabled?: boolean;
  onBatch: (batch: SupportSignalRBatch) => void;
  onCatchUp?: () => void;
}

const isIncrementalKind = (kind?: string): boolean =>
  kind === 'message' || kind === 'internal_note';

/**
 * Authenticated realtime socket for Support (/hubs/support).
 * - Coalesces events per requestId over a 150 ms window so bursts only trigger one list fetch
 *   and never drop an open ticket's update when another ticket updates in the same window.
 * - Prioritizes full refresh (status/action change) over incremental message fetch per requestId.
 * - Catches up automatically after reconnect and when the browser tab becomes visible again.
 */
export const useSupportSignalR = ({
  enabled = true,
  onBatch,
  onCatchUp,
}: UseSupportSignalROptions) => {
  const onBatchRef = useRef(onBatch);
  onBatchRef.current = onBatch;

  const onCatchUpRef = useRef(onCatchUp);
  onCatchUpRef.current = onCatchUp;

  useEffect(() => {
    if (!enabled) return undefined;

    const root = API_CONFIG.baseURL.replace(/\/api\/v1\/?$/, '');
    const connection = new HubConnectionBuilder()
      .withUrl(`${root}/hubs/support`, {
        accessTokenFactory: () =>
          typeof window !== 'undefined' ? (localStorage.getItem(TOKEN_STORAGE_KEY) ?? '') : '',
        transport: HttpTransportType.WebSockets | HttpTransportType.LongPolling,
      })
      .withAutomaticReconnect([0, 2_000, 10_000, 30_000])
      .configureLogging(LogLevel.None)
      .build();

    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    const pendingByRequest = new Map<string, { requiresFullRefresh: boolean; kinds: Set<string> }>();
    let hasWildcard = false;

    const flushBatch = () => {
      flushTimer = undefined;
      if (disposed) return;
      if (pendingByRequest.size === 0 && !hasWildcard) return;

      const items: SupportSignalRBatchItem[] = Array.from(pendingByRequest.entries()).map(
        ([requestId, entry]) => ({
          requestId,
          requiresFullRefresh: entry.requiresFullRefresh,
          kinds: Array.from(entry.kinds),
        })
      );
      const wildcard = hasWildcard;
      pendingByRequest.clear();
      hasWildcard = false;

      onBatchRef.current({ items, hasWildcard: wildcard });
    };

    const enqueueEvent = (evt: SupportSignalREvent) => {
      if (disposed) return;
      const reqId = evt?.requestId?.trim().toLowerCase();
      const requiresFull = !isIncrementalKind(evt?.kind);
      const kindLabel = evt?.kind || 'updated';

      if (reqId) {
        const existing = pendingByRequest.get(reqId);
        if (existing) {
          existing.requiresFullRefresh = existing.requiresFullRefresh || requiresFull;
          existing.kinds.add(kindLabel);
        } else {
          pendingByRequest.set(reqId, {
            requiresFullRefresh: requiresFull,
            kinds: new Set([kindLabel]),
          });
        }
      } else {
        hasWildcard = true;
      }

      if (!flushTimer) {
        flushTimer = setTimeout(flushBatch, 150);
      }
    };

    const handleCatchUp = () => {
      if (disposed) return;
      onCatchUpRef.current?.();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleCatchUp();
      }
    };

    const scheduleStart = () => {
      if (disposed) return;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        void start();
      }, 10_000);
    };

    const start = async () => {
      try {
        await connection.start();
        if (disposed) {
          await connection.stop();
          return;
        }
        handleCatchUp();
      } catch {
        scheduleStart();
      }
    };

    connection.on('SupportChanged', enqueueEvent);
    connection.onreconnected(handleCatchUp);
    connection.onclose(scheduleStart);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    void start();

    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      clearTimeout(flushTimer);
      pendingByRequest.clear();
      connection.off('SupportChanged', enqueueEvent);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      void connection.stop().catch(() => {});
    };
  }, [enabled]);
};
