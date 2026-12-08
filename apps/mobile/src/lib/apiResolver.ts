import Constants from 'expo-constants';
import { Platform } from 'react-native';
import {
  setApiBaseUrl,
  setMockOrganizerApiBaseUrl,
  setOrganizerApiBaseUrl,
  setTokenAdapter,
} from '@ticketshield/api-client';
import { secureStorage, mobileSecureStoreAdapter } from './secureStore';

declare const process: any;

export interface GatewayInfo {
  url: string;
  host: string;
  port: number;
  source: 'custom_override' | 'lan_auto_detect' | 'emulator_alias' | 'env_config' | 'localhost_fallback';
  isLan: boolean;
}

const DEFAULT_BACKEND_PORT = 5000;
const API_PATH = '/api/v1';

function getGatewayHostAndPort(url: string): Pick<GatewayInfo, 'host' | 'port'> {
  try {
    const parsed = new URL(url);
    return {
      host: parsed.hostname,
      port: parsed.port
        ? Number(parsed.port)
        : parsed.protocol === 'https:'
          ? 443
          : 80,
    };
  } catch {
    return {
      host: url.replace(/^https?:\/\//, '').split(/[/:]/)[0],
      port: DEFAULT_BACKEND_PORT,
    };
  }
}

/**
 * Extracts host IP from Expo Constants / debugger runtime
 */
function extractMetroHostIp(): string | null {
  try {
    const constantsObj = (Constants as any)?.default || Constants;

    // 1. Expo SDK 49+ / 50 Expo Config hostUri (e.g. "192.168.1.88:8081")
    const hostUri = constantsObj?.expoConfig?.hostUri;
    if (hostUri && typeof hostUri === 'string') {
      const ip = hostUri.split(':')[0];
      if (ip && ip !== 'localhost' && ip !== '127.0.0.1') {
        return ip;
      }
    }

    // 2. Expo Go v2 configuration (SDK 49/50+)
    const expoGoDebuggerHost = constantsObj?.expoGoConfig?.debuggerHost;
    if (expoGoDebuggerHost && typeof expoGoDebuggerHost === 'string') {
      const ip = expoGoDebuggerHost.split(':')[0];
      if (ip && ip !== 'localhost' && ip !== '127.0.0.1') {
        return ip;
      }
    }

    // 3. Expo Go manifest2 fallback
    const manifest2DebuggerHost = constantsObj?.manifest2?.extra?.expoGo?.debuggerHost;
    if (manifest2DebuggerHost && typeof manifest2DebuggerHost === 'string') {
      const ip = manifest2DebuggerHost.split(':')[0];
      if (ip && ip !== 'localhost' && ip !== '127.0.0.1') {
        return ip;
      }
    }
  } catch (err) {
    console.warn('[ApiResolver] Could not inspect Expo host URI:', err);
  }

  return null;
}

/**
 * Resolves the active backend gateway URL
 */
export async function resolveApiGatewayUrl(): Promise<GatewayInfo> {
  const appEnvironment = String(process.env.EXPO_PUBLIC_APP_ENV || '')
    .trim()
    .toLowerCase();
  const envUrl = process.env.EXPO_PUBLIC_API_BASE_URL;

  // Production builds must always use their explicitly embedded HTTPS API.
  // Ignoring a previously saved development override prevents an installed
  // release APK from continuing to call localhost/10.0.2.2 after an upgrade.
  if (appEnvironment === 'production' && envUrl && envUrl.trim().length > 0) {
    const cleanUrl = envUrl.trim().replace(/\/+$/, '');
    const url = cleanUrl.endsWith(API_PATH) ? cleanUrl : `${cleanUrl}${API_PATH}`;
    return {
      url,
      ...getGatewayHostAndPort(url),
      source: 'env_config',
      isLan: false,
    };
  }

  // 1. Check user manual override stored in SecureStore for development builds.
  const customOverride = await secureStorage.getCustomGateway();
  if (customOverride && customOverride.trim().length > 0) {
    const cleanUrl = customOverride.trim().replace(/\/+$/, '');
    const targetUrl = cleanUrl.endsWith(API_PATH) ? cleanUrl : `${cleanUrl}${API_PATH}`;
    return {
      url: targetUrl,
      ...getGatewayHostAndPort(targetUrl),
      source: 'custom_override',
      isLan: false,
    };
  }

  // 2. Honor an explicit environment target before inferring a LAN server.
  // This makes staging/production configuration deterministic when Metro is
  // also reachable through a local network address.
  if (envUrl && envUrl.trim().length > 0) {
    const cleanUrl = envUrl.trim().replace(/\/+$/, '');
    const url = cleanUrl.endsWith(API_PATH) ? cleanUrl : `${cleanUrl}${API_PATH}`;
    return {
      url,
      ...getGatewayHostAndPort(url),
      source: 'env_config',
      isLan: false,
    };
  }

  // 3. Check if LAN IP is auto-detected via Expo Metro host
  const lanIp = extractMetroHostIp();
  if (lanIp) {
    return {
      url: `http://${lanIp}:${DEFAULT_BACKEND_PORT}${API_PATH}`,
      host: lanIp,
      port: DEFAULT_BACKEND_PORT,
      source: 'lan_auto_detect',
      isLan: true,
    };
  }

  // 4. Android Emulator specific localhost bridge (10.0.2.2)
  if (Platform.OS === 'android') {
    return {
      url: `http://10.0.2.2:${DEFAULT_BACKEND_PORT}${API_PATH}`,
      host: '10.0.2.2',
      port: DEFAULT_BACKEND_PORT,
      source: 'emulator_alias',
      isLan: false,
    };
  }

  // 5. Default fallback for iOS Simulator / Web
  return {
    url: `http://localhost:${DEFAULT_BACKEND_PORT}${API_PATH}`,
    host: 'localhost',
    port: DEFAULT_BACKEND_PORT,
    source: 'localhost_fallback',
    isLan: false,
  };
}

/**
 * Pings backend gateway to check connectivity & latency
 */
export async function checkGatewayHealth(
  targetUrl?: string
): Promise<{ ok: boolean; status?: number; latencyMs: number; error?: string }> {
  const urlToPing = targetUrl || (await resolveApiGatewayUrl()).url;
  // TicketShield Core Gateway exposes its health response at its root path.
  // `/health` belongs to the separate AntiBot gateway and returns 404 on :5000.
  const healthEndpoint = urlToPing.replace(/\/api\/v1\/?$/, '') + '/';
  const startTime = Date.now();

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    const res = await fetch(healthEndpoint, {
      method: 'GET',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    const latencyMs = Date.now() - startTime;

    return {
      ok: res.status >= 200 && res.status < 400,
      status: res.status,
      latencyMs,
    };
  } catch (err: any) {
    const latencyMs = Date.now() - startTime;
    return {
      ok: false,
      latencyMs,
      error: err?.message || 'Unable to connect to Gateway',
    };
  }
}

/**
 * Initializes API Gateway and SecureStore Token Adapter for the Mobile app
 */
let isInitialized = false;

export async function initApiGateway(): Promise<GatewayInfo> {
  // Always hook secure store token adapter
  setTokenAdapter(mobileSecureStoreAdapter);

  const gatewayInfo = await resolveApiGatewayUrl();
  setApiBaseUrl(gatewayInfo.url);

  const organizerUrl = process.env.EXPO_PUBLIC_ORGANIZER_API_BASE_URL;
  const mockOrganizerUrl = process.env.EXPO_PUBLIC_MOCK_ORGANIZER_API_BASE_URL || organizerUrl;
  if (organizerUrl && organizerUrl.trim().length > 0) {
    setOrganizerApiBaseUrl(organizerUrl.trim());
  }
  if (mockOrganizerUrl && mockOrganizerUrl.trim().length > 0) {
    setMockOrganizerApiBaseUrl(mockOrganizerUrl.trim());
  }

  if (!isInitialized) {
    console.log(`[TicketShield Mobile] Dynamic Gateway Resolved: ${gatewayInfo.url} (Source: ${gatewayInfo.source})`);
    isInitialized = true;
  }

  return gatewayInfo;
}
