import { useCallback } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { HubConnectionBuilder, HubConnectionState, LogLevel } from '@microsoft/signalr';
import { API_CONFIG, getTokenAdapter } from '@ticketshield/api-client';
import { useAuthStore } from './stores/authStore';

export function useSupportUpdates(refresh: () => Promise<unknown>) {
  const authenticated = useAuthStore(s => s.isAuthenticated);
  useFocusEffect(useCallback(() => {
    if (!authenticated) return;
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const sync = () => { if (!disposed) void refresh().catch(() => {}); };

    let hub: ReturnType<HubConnectionBuilder['build']> | null = null;
    try {
      const root = API_CONFIG.baseURL.replace(/\/api\/v1\/?$/, '');
      hub = new HubConnectionBuilder()
        .withUrl(root + '/hubs/support', {
          accessTokenFactory: async () => (await getTokenAdapter().getToken()) ?? '',
        })
        .withAutomaticReconnect()
        .configureLogging(LogLevel.None)
        .build();
    } catch {
      hub = null;
    }

    const schedule = () => {
      if (disposed || retry) return;
      retry = setTimeout(() => {
        retry = undefined;
        sync();
        connect();
      }, 15000);
    };
    function connect() {
      if (disposed) return;
      if (!hub) { schedule(); return; }
      if (hub.state !== HubConnectionState.Disconnected) return;
      try {
        void hub.start().then(sync, schedule);
      } catch {
        schedule();
      }
    }
    if (hub) {
      hub.on('SupportChanged', sync);
      hub.onreconnected(sync);
      hub.onclose(schedule);
    }
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') { sync(); connect(); }
    });
    sync();
    connect();
    return () => {
      disposed = true;
      listener.remove();
      clearTimeout(retry);
      if (hub) {
        try { void hub.stop().catch(() => {}); } catch { /* ignore */ }
      }
    };
  }, [authenticated, refresh]));
}
