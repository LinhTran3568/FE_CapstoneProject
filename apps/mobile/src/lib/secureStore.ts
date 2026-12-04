import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { User } from '@ticketshield/types';
import { TokenStorageAdapter } from '@ticketshield/api-client';

export const SECURE_KEYS = {
  ACCESS_TOKEN: 'ticketshield_mobile_access_token',
  REFRESH_TOKEN: 'ticketshield_mobile_refresh_token',
  USER_DATA: 'ticketshield_mobile_user',
  GATEWAY_URL: 'ticketshield_custom_gateway_url',
} as const;

// In-memory cache avoids hitting Android Keystore decryption on every single API request.
// Keeps null values cached too so missing keys don't repeatedly query native storage.
const memoryCache = new Map<string, string | null>();

async function getSecureItem(key: string): Promise<string | null> {
  if (memoryCache.has(key)) {
    return memoryCache.get(key) ?? null;
  }
  try {
    let value: string | null = null;
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.localStorage) {
        value = window.localStorage.getItem(key);
      }
    } else {
      value = await SecureStore.getItemAsync(key);
    }
    memoryCache.set(key, value);
    return value;
  } catch (err) {
    console.warn(`[SecureStore] Error reading key "${key}":`, err);
    return memoryCache.get(key) ?? null;
  }
}

async function setSecureItem(key: string, value: string): Promise<void> {
  memoryCache.set(key, value);
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
      }
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch (err) {
    console.warn(`[SecureStore] Error setting key "${key}":`, err);
  }
}

async function deleteSecureItem(key: string): Promise<void> {
  memoryCache.set(key, null);
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
      }
      return;
    }
    await SecureStore.deleteItemAsync(key);
  } catch (err) {
    console.warn(`[SecureStore] Error deleting key "${key}":`, err);
  }
}

export const secureStorage = {
  getAccessToken: async (): Promise<string | null> => {
    return await getSecureItem(SECURE_KEYS.ACCESS_TOKEN);
  },

  getRefreshToken: async (): Promise<string | null> => {
    return await getSecureItem(SECURE_KEYS.REFRESH_TOKEN);
  },

  setTokens: async (accessToken?: string, refreshToken?: string): Promise<void> => {
    const writes: Promise<void>[] = [];
    if (accessToken) {
      writes.push(setSecureItem(SECURE_KEYS.ACCESS_TOKEN, accessToken));
    }
    if (refreshToken) {
      writes.push(setSecureItem(SECURE_KEYS.REFRESH_TOKEN, refreshToken));
    }
    if (writes.length > 0) await Promise.all(writes);
  },

  clearTokens: async (): Promise<void> => {
    await Promise.all([
      deleteSecureItem(SECURE_KEYS.ACCESS_TOKEN),
      deleteSecureItem(SECURE_KEYS.REFRESH_TOKEN),
    ]);
  },

  getUser: async (): Promise<User | null> => {
    const raw = await getSecureItem(SECURE_KEYS.USER_DATA);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as User;
    } catch {
      return null;
    }
  },

  setUser: async (user: User | null): Promise<void> => {
    if (!user) {
      await deleteSecureItem(SECURE_KEYS.USER_DATA);
    } else {
      await setSecureItem(SECURE_KEYS.USER_DATA, JSON.stringify(user));
    }
  },

  clearAllSessionData: async (): Promise<void> => {
    await Promise.all([
      deleteSecureItem(SECURE_KEYS.ACCESS_TOKEN),
      deleteSecureItem(SECURE_KEYS.REFRESH_TOKEN),
      deleteSecureItem(SECURE_KEYS.USER_DATA),
    ]);
  },

  getCustomGateway: async (): Promise<string | null> => {
    return await getSecureItem(SECURE_KEYS.GATEWAY_URL);
  },

  setCustomGateway: async (url: string | null): Promise<void> => {
    if (!url) {
      await deleteSecureItem(SECURE_KEYS.GATEWAY_URL);
    } else {
      await setSecureItem(SECURE_KEYS.GATEWAY_URL, url);
    }
  },
};

/**
 * Pluggable Token Storage Adapter for @ticketshield/api-client
 */
export const mobileSecureStoreAdapter: TokenStorageAdapter = {
  getToken: () => secureStorage.getAccessToken(),
  getRefreshToken: () => secureStorage.getRefreshToken(),
  setTokens: (access, refresh) => secureStorage.setTokens(access, refresh),
  clearTokens: () => secureStorage.clearTokens(),
};

