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
    const root = API_CONFIG.baseURL.replace(/\/api\/v1\/?$/, '');
    const hub = new HubConnectionBuilder()
      .withUrl(root + '/hubs/support', {
        accessTokenFactory: async () => (await getTokenAdapter().getToken()) ?? '',
      })
      .withAutomaticReconnect()
      .configureLogging(LogLevel.None)
      .build();
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const sync = () => { if (!disposed) void refresh(); };
    const schedule = () => {
      if (disposed || retry) return;
      retry = setTimeout(() => {
        retry = undefined;
        sync();
        connect();
      }, 15000);
    };
    function connect() {
      if (disposed || hub.state !== HubConnectionState.Disconnected) return;
      void hub.start().then(sync, schedule);
    }
    hub.on('SupportChanged', sync);
    hub.onreconnected(sync);
    hub.onclose(schedule);
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') { sync(); connect(); }
    });
    sync();
    connect();
    return () => {
      disposed = true;
      listener.remove();
      clearTimeout(retry);
      void hub.stop();
    };
  }, [authenticated, refresh]));
}
