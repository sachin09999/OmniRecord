export interface AppConfig {
  // Cupola 360 API Settings
  cupolaApiBaseUrl: string;
  plantId: string;
  authToken: string;

  // Hikvision NVR Settings
  nvrIp: string;
  nvrHttpPort: string;
  nvrRtspPort: string;
  nvrUsername: string;
  nvrPassword: string;

  // go2rtc Gateway Settings
  go2rtcBaseUrl: string;
}

export const DEFAULT_CONFIG: AppConfig = {
  cupolaApiBaseUrl: 'http://10.10.12.50:3000',
  plantId: '6a38fb720ab1620742c32c96',
  authToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJfaWQiOiI2NGM4YjNhNTRlZDg0ZTM3NzM1ZDU0ZDYiLCJ1c2VybmFtZSI6ImFkbWluIiwiZW1haWwiOiJhZG1pbkBhc3BlZWQtZm9vLmNvbSIsInJvbGVzIjp7ImFkbWluIjp7Il9pZCI6IjY0YzhiM2E1MDE2ZGUyM2ZmMTI3YjM4YyIsImdyb3VwcyI6WyJyb290Il19LCJhY2NvdW50IjoiNjRjOGIzYTUwMTZkZTIzZmIxMjdiMzkyIn0sImdyb3VwcyI6W10sImlhdCI6MTc4OTQ1MTk5MCwiZXhwIjoxNzkwNzQ3OTkwfQ.rOpYqVkeBnbHSui47pLT6j87dQRPXD9wVSRKYOA1cvE',
  nvrIp: '10.10.12.2',
  nvrHttpPort: '80',
  nvrRtspPort: '554',
  nvrUsername: 'admin',
  nvrPassword: '16@SnV?cR1',
  go2rtcBaseUrl: 'http://127.0.0.1:1984',
};

const CONFIG_STORAGE_KEY = 'omnirecord_app_config_v1';

export const getAppConfig = (): AppConfig => {
  if (typeof window === 'undefined') return DEFAULT_CONFIG;
  try {
    const saved = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      return { ...DEFAULT_CONFIG, ...parsed };
    }
  } catch (err) {
    console.warn('[Config] Failed to load saved config from localStorage', err);
  }
  return DEFAULT_CONFIG;
};

export const saveAppConfig = (config: Partial<AppConfig>): AppConfig => {
  const current = getAppConfig();
  const updated = { ...current, ...config };
  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(updated));
    console.log('[Config] App configuration successfully updated and saved to localStorage:', updated);
  } catch (err) {
    console.error('[Config] Failed to save config to localStorage', err);
  }
  return updated;
};

export const resetAppConfig = (): AppConfig => {
  try {
    localStorage.removeItem(CONFIG_STORAGE_KEY);
    console.log('[Config] App configuration reset to factory defaults.');
  } catch (err) {
    console.error('[Config] Failed to reset config in localStorage', err);
  }
  return DEFAULT_CONFIG;
};

/**
 * Builds encoded password credentials string for go2rtc RTSP queries.
 * Example: `admin:16%40SnV%3FcR1`
 */
export const buildNvrRtspCredentials = (config: AppConfig = getAppConfig()): string => {
  const user = encodeURIComponent(config.nvrUsername);
  const pass = encodeURIComponent(config.nvrPassword);
  return `${user}:${pass}`;
};

/**
 * Decodes a JWT payload and returns its expiration timestamp in milliseconds,
 * or null if the token is not a valid JWT or has no numeric `exp` claim.
 */
export const getTokenExpirationMs = (token: string): number | null => {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(atob(padded));
    if (typeof payload?.exp === 'number') {
      return payload.exp * 1000;
    }
  } catch {
    return null;
  }
  return null;
};

/**
 * Returns true if the token is missing, expired, or will expire within `bufferSeconds`.
 */
export const isTokenExpiringSoon = (token: string, bufferSeconds: number = 300): boolean => {
  if (!token || !token.trim()) return true;
  const expMs = getTokenExpirationMs(token);
  if (expMs === null) return false;
  return Date.now() >= expMs - bufferSeconds * 1000;
};
