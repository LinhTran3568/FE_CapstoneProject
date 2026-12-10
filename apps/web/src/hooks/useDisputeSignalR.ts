import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { HubConnectionBuilder, HttpTransportType, LogLevel } from '@microsoft/signalr';
import { API_CONFIG, TOKEN_STORAGE_KEY } from '@ticketshield/api-client';

/** One staff-only socket per open console. Re-fetch dossiers only when the server reports a change. */
export const useDisputeSignalR = () => {
  const queryClient = useQueryClient();

  useEffect(() => {
    const root = API_CONFIG.baseURL.replace(/\/api\/v1\/?$/, '');
    const connection = new HubConnectionBuilder()
      .withUrl(`${root}/hubs/disputes`, {
        accessTokenFactory: () => sessionStorage.getItem(TOKEN_STORAGE_KEY) ?? '',
        transport: HttpTransportType.WebSockets | HttpTransportType.LongPolling,
      })
      .withAutomaticReconnect([0, 2_000, 10_000, 30_000])
      .configureLogging(LogLevel.None)
      .build();
    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;

    const refresh = () => {
      if (disposed) return;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        if (!disposed) void queryClient.invalidateQueries({ queryKey: ['admin', 'disputes'] });
      }, 150);
    };

    const scheduleStart = () => {
      if (disposed) return;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => { void start(); }, 10_000);
    };

    const start = async () => {
      try {
        await connection.start();
        if (disposed) { await connection.stop(); return; }
        // Recover updates missed during the initial handshake or a disconnected interval.
        refresh();
      } catch {
        scheduleStart();
      }
    };

    connection.on('DisputeChanged', refresh);
    connection.onreconnected(refresh);
    connection.onclose(scheduleStart);
    void start();

    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      clearTimeout(refreshTimer);
      connection.off('DisputeChanged', refresh);
      void connection.stop().catch(() => {});
    };
  }, [queryClient]);
};
