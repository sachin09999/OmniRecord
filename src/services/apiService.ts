import type { ApiResponse, PlantData, Camera, RecordingItem, Neighbors, RecordingsApiResponse } from '../types/camera';
import { createProceduralPanorama, createProceduralFloorplan } from '../utils/panoramaGenerator';
import { getAppConfig, saveAppConfig, isTokenExpiringSoon } from './configService';

const DEFAULT_PLANT_ID = '6a38fb720ab1620742c32c96';
const DEFAULT_API_BASE = 'http://10.10.12.50:3000';

// 8 exact camera definitions matching the design mockup image 1:1
const MOCK_CAMERAS_RAW: Partial<Camera & { locationName: string }>[] = [
  {
    _id: '6a38fb8f0ab1620742c32d40',
    name: 'Reception_RTMP_30',
    locationName: 'Reception',
    relayUri: 'RTMP_30',
    x: 0.15435,
    y: 0.44584,
    path: 'RTMP_30',
    rotateSpeed: 1,
    rotateDirection: -1,
    basePosition: 180,
    type: '360',
    icons: [],
  },
  {
    _id: 'nvr-camera-001',
    name: 'Main_Entrance_NVR_1',
    locationName: 'Main Entrance',
    relayUri: 'NVR_1',
    x: 0.18,
    y: 0.55,
    path: 'NVR_1',
    rotateSpeed: 0,
    rotateDirection: 0,
    basePosition: 0,
    type: 'nvr',
    nvrChannelId: '1',
    icons: [],
  },
  {
    _id: 'nvr-camera-002',
    name: 'Lobby_NVR_2',
    locationName: 'Lobby Area',
    relayUri: 'NVR_2',
    x: 0.25,
    y: 0.60,
    path: 'NVR_2',
    rotateSpeed: 0,
    rotateDirection: 0,
    basePosition: 0,
    type: 'nvr',
    nvrChannelId: '2',
    icons: [],
  },
  {
    _id: 'nvr-camera-003',
    name: 'Back_Exit_NVR_3',
    locationName: 'Back Exit',
    relayUri: 'NVR_3',
    x: 0.80,
    y: 0.85,
    path: 'NVR_3',
    rotateSpeed: 0,
    rotateDirection: 0,
    basePosition: 0,
    type: 'nvr',
    nvrChannelId: '3',
    icons: [],
  },
  {
    _id: 'nvr-camera-004',
    name: 'Parking_Gate_NVR_4',
    locationName: 'Parking Gate',
    relayUri: 'NVR_4',
    x: 0.50,
    y: 0.10,
    path: 'NVR_4',
    rotateSpeed: 0,
    rotateDirection: 0,
    basePosition: 0,
    type: 'nvr',
    nvrChannelId: '4',
    icons: [],
  },
  {
    _id: '6a39054e2f873e8a9a5366f8',
    name: 'Workstation_Pod_A_RTMP_30',
    locationName: 'Workstation Pods A',
    relayUri: 'RTMP_30',
    x: 0.4148,
    y: 0.1020,
    path: 'RTMP_30',
    rotateSpeed: 1,
    rotateDirection: -1,
    basePosition: -180,
    type: '360',
    icons: [],
  },
  {
    _id: '6a391f495fbfdae53fda9b33',
    name: 'Executive_Boardroom_RTMP_30',
    locationName: 'Executive Boardroom',
    relayUri: 'RTMP_30',
    x: 0.4107,
    y: 0.7255,
    path: 'RTMP_30',
    rotateSpeed: 2,
    rotateDirection: -1,
    basePosition: 180,
    type: '360',
    icons: [],
  },
  {
    _id: '6a3923485fbfdae53fda9fbf',
    name: 'LED_Command_RTMP_30',
    locationName: 'LED Command Wall',
    relayUri: 'RTMP_30',
    x: 0.5733,
    y: 0.4146,
    path: 'RTMP_30',
    rotateSpeed: 2,
    rotateDirection: -1,
    basePosition: -88,
    type: '360',
    icons: [],
  },
  {
    _id: '6a3bae337e120cca57c40032',
    name: 'Pantry_RTMP_30',
    locationName: 'Pantry & Lounge',
    relayUri: 'RTMP_30',
    x: 0.2498,
    y: 0.3697,
    path: 'RTMP_30',
    rotateSpeed: 2,
    rotateDirection: -1,
    basePosition: 98,
    type: '360',
    icons: [],
  },
  {
    _id: '6a354cc97e120cca57eb21b9',
    name: 'Corridor_RTMP_30',
    locationName: 'Main Corridor',
    relayUri: 'RTMP_30',
    x: 0.4852,
    y: 0.3812,
    path: 'RTMP_30',
    rotateSpeed: 1,
    rotateDirection: -1,
    basePosition: 0,
    type: '360',
    icons: [],
  },
  {
    _id: '6a564cc97e120cca57eb21c0',
    name: 'Server_Room_RTMP_30',
    locationName: 'Server Room',
    relayUri: 'RTMP_30',
    x: 0.4146,
    y: 0.5447,
    path: 'RTMP_30',
    rotateSpeed: 1,
    rotateDirection: -1,
    basePosition: -89,
    type: '360',
    icons: [],
  },
  {
    _id: '6a564cc97e120cca57eb21c1',
    name: 'Parking_RTMP_30',
    locationName: 'Parking Area',
    relayUri: 'RTMP_30',
    x: 0.4136,
    y: 0.4348,
    path: 'RTMP_30',
    rotateSpeed: 1,
    rotateDirection: -1,
    basePosition: 0,
    type: '360',
    icons: [],
  },
];

export function resolveApiUrl(baseUrl: string, path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;

  // Local reverse-proxied routes must always stay on current web server origin
  if (cleanPath.startsWith('/api/')) {
    return cleanPath;
  }

  if (typeof window !== 'undefined') {
    const isLocalDev = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    const isStandardProxyPath = cleanPath.startsWith('/1/') || cleanPath.startsWith('/2/') || cleanPath.startsWith('/static/');
    const isCrossOrigin10 = baseUrl.includes('10.10.12.50:3000') && !window.location.host.includes('10.10.12.50:3000');

    if (isCrossOrigin10 || (isLocalDev && isStandardProxyPath) || baseUrl === '' || baseUrl === '/') {
      return cleanPath;
    }
  }

  const cleanBase = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  return `${cleanBase}${cleanPath}`;
}

export const DEFAULT_JWT_TOKEN = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJfaWQiOiI2NGM4YjNhNTRlZDg0ZTM3NzM1ZDU0ZDYiLCJ1c2VybmFtZSI6ImFkbWluIiwiZW1haWwiOiJhZG1pbkBhc3BlZWQtZm9vLmNvbSIsInJvbGVzIjp7ImFkbWluIjp7Il9pZCI6IjY0YzhiM2E1MDE2ZGUyM2ZiMTI3YjM4YyIsImdyb3VwcyI6WyJyb290Il19LCJhY2NvdW50IjoiNjRjOGIzYTUwMTZkZTIzZmIxMjdiMzkyIn0sImdyb3VwcyI6W10sImlhdCI6MTc4OTQ1MTk5MCwiZXhwIjoxNzkwNzQ3OTkwfQ.rOpYqVkeBnbHSui47pLT6j87dQRPXD9wVSRKYOA1cvE';
export const TOKEN_REFRESH_EVENT = 'omnirecord:token-refreshed';

let cachedAuthToken: string = getAppConfig().authToken || DEFAULT_JWT_TOKEN;
let inFlightRefreshPromise: Promise<string | null> | null = null;

function applyFreshToken(token: string): void {
  cachedAuthToken = token;
  saveAppConfig({ authToken: token });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<string>(TOKEN_REFRESH_EVENT, { detail: token }));
  }
}

export async function loginToCupola(
  apiBaseUrl: string = DEFAULT_API_BASE,
  username: string = 'admin',
  password: string = 'qwer1234'
): Promise<string | null> {
  const targetUrl = resolveApiUrl(apiBaseUrl, '/1/login');
  try {
    const res = await fetch(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
      credentials: 'same-origin',
    });
    if (res.ok) {
      const data = await res.json();
      if (data.success && data.data?.token) {
        applyFreshToken(data.data.token);
        console.log('[OmniRecord Auth] Successfully authenticated with Cupola 360 backend!');
        return data.data.token;
      }
    }
  } catch (err) {
    console.warn('[OmniRecord Auth] Login request failed:', err);
  }
  return null;
}

/**
 * Deduplicated single-flight token refresh. Concurrent callers share one /1/login request.
 */
export async function refreshAuthToken(
  apiBaseUrl: string = getAppConfig().cupolaApiBaseUrl
): Promise<string | null> {
  if (inFlightRefreshPromise) {
    return inFlightRefreshPromise;
  }

  inFlightRefreshPromise = (async () => {
    console.log('[OmniRecord Auth] Refreshing Cupola 360 auth token (/1/login)...');
    return loginToCupola(apiBaseUrl, 'admin', 'qwer1234');
  })();

  try {
    return await inFlightRefreshPromise;
  } finally {
    inFlightRefreshPromise = null;
  }
}

async function resolveValidToken(apiBaseUrl: string, providedToken: string = ''): Promise<string> {
  if (providedToken && !isTokenExpiringSoon(providedToken, 60)) {
    return providedToken;
  }
  if (cachedAuthToken && !isTokenExpiringSoon(cachedAuthToken, 60)) {
    return cachedAuthToken;
  }
  const freshToken = await refreshAuthToken(apiBaseUrl);
  return freshToken || providedToken || cachedAuthToken;
}

async function fetchWithAuth(
  url: string,
  options: RequestInit,
  apiBaseUrl: string,
  providedToken: string = '',
  timeoutMs: number = 4000
): Promise<{ res: Response; token: string }> {
  let activeToken = await resolveValidToken(apiBaseUrl, providedToken);

  const buildInit = (tok: string, signal?: AbortSignal): RequestInit => {
    const headers: Record<string, string> = {
      ...(options.headers as Record<string, string> | undefined),
    };
    if (tok) {
      headers['Authorization'] = `Bearer ${tok}`;
      headers['x-access-token'] = tok;
    }
    return {
      ...options,
      headers,
      credentials: 'same-origin',
      signal,
    };
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, buildInit(activeToken, controller.signal));
  } finally {
    clearTimeout(timeoutId);
  }

  if (res.status === 401) {
    console.log('[OmniRecord Auth] 401 returned. Auto-refreshing token (/1/login)...');
    const freshToken = await refreshAuthToken(apiBaseUrl);
    if (freshToken) {
      activeToken = freshToken;
      const retryController = new AbortController();
      const retryTimeoutId = setTimeout(() => retryController.abort(), timeoutMs);
      try {
        res = await fetch(url, buildInit(activeToken, retryController.signal));
      } finally {
        clearTimeout(retryTimeoutId);
      }
    }
  }

  return { res, token: activeToken };
}

export async function fetchPlantData(
  apiBaseUrl: string = DEFAULT_API_BASE,
  plantId: string = DEFAULT_PLANT_ID,
  authToken: string = ''
): Promise<PlantData> {
  const targetUrl = resolveApiUrl(apiBaseUrl, `/2/account/plant/${plantId}/?videoToken=true`);

  try {
    const { res, token: activeToken } = await fetchWithAuth(
      targetUrl,
      { method: 'GET', headers: { 'Content-Type': 'application/json' } },
      apiBaseUrl,
      authToken,
      2500
    );

    if (res.ok) {
      const data: ApiResponse = await res.json();
      if (data.data) {
        let validCameraPaths = new Set<string>();
        let cameraThumbMap = new Map<string, string>();

        try {
          // Calculate time range (last 24 hours) for the recordings query
          const prevDay = new Date();
          prevDay.setUTCDate(prevDay.getUTCDate() - 1);
          const startTime = `${prevDay.toISOString().split('T')[0]}T20:00:00.000Z`;
          const endTime = `${new Date().toISOString().split('T')[0]}T19:59:59.999Z`;

          const recUrl = resolveApiUrl(apiBaseUrl, `/1/account/recordings?plantId=${plantId}&startTime=${encodeURIComponent(startTime)}&endTime=${encodeURIComponent(endTime)}&videoToken=true`);
          const { res: recRes, token: recToken } = await fetchWithAuth(
            recUrl,
            { method: 'GET', headers: { 'Content-Type': 'application/json' } },
            apiBaseUrl,
            activeToken,
            4000
          );

          if (recRes.ok) {
            const recData = await recRes.json();
            if (recData.data && Array.isArray(recData.data)) {
              recData.data.forEach((r: any) => {
                if (r.cameraPath) validCameraPaths.add(r.cameraPath);
                if (r.path) validCameraPaths.add(r.path);
                if (r.name) validCameraPaths.add(r.name);

                if (r._id) {
                  const key = r.cameraPath || r.path || r.name;
                  if (key && !cameraThumbMap.has(key)) {
                    cameraThumbMap.set(key, resolveRecordingThumbnailUrl(apiBaseUrl, r, recToken));
                  }
                }
              });
            }
          }
        } catch (e: any) {
          console.warn('[OmniRecord] Failed to fetch recordings to filter cameras', e);
        }
        return await augmentPlantData(data.data, apiBaseUrl, validCameraPaths, cameraThumbMap);
      }
    }
  } catch (err) {
    console.warn(`[OmniRecord] Live plant API detail request unreachable (${targetUrl}). Checking plants catalog...`);
  }

  // Fallback: Check public catalog endpoint /2/account/plants/
  try {
    const catalogUrl = resolveApiUrl(apiBaseUrl, '/2/account/plants/');
    const { res } = await fetchWithAuth(
      catalogUrl,
      { method: 'GET', headers: { 'Content-Type': 'application/json' } },
      apiBaseUrl,
      authToken,
      2500
    );

    if (res.ok) {
      const catalogData = await res.json();
      if (catalogData.success && Array.isArray(catalogData.data)) {
        const found = catalogData.data.find((p: any) => p._id === plantId || p.name === 'UAE-OFFICE') || catalogData.data[0];
        if (found) {
          const mock = getMockPlantData(found._id || plantId, apiBaseUrl);
          if (found.renderFile) {
            mock.renderFile = resolveApiUrl(apiBaseUrl, found.renderFile);
          }
          if (found.name) {
            mock.name = found.name;
          }
          return mock;
        }
      }
    }
  } catch (err) {
    console.warn('[OmniRecord] Catalog API unreachable. Serving mockup dataset.');
  }

  return getMockPlantData(plantId, apiBaseUrl);
}

export const HIKVISION_DEFAULT_CAMERAS: Camera[] = [
  { _id: 'nvr-camera-1', name: 'Server_Room', locationName: '[D1] Server Room', relayUri: 'NVR_1', path: 'NVR_1', type: 'nvr', nvrChannelId: '1', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.15, y: 0.20, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'Server Room', thumbnailUrl: '/api/frame.jpeg?src=nvr_1', panoramaUrl: '/api/frame.jpeg?src=nvr_1', icons: [] } as unknown as Camera,
  { _id: 'nvr-camera-2', name: 'Office_Passage', locationName: '[D2] Office Passage', relayUri: 'NVR_2', path: 'NVR_2', type: 'nvr', nvrChannelId: '2', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.25, y: 0.20, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'Office Passage', thumbnailUrl: '/api/frame.jpeg?src=nvr_2', panoramaUrl: '/api/frame.jpeg?src=nvr_2', icons: [] } as unknown as Camera,
  { _id: 'nvr-camera-3', name: 'corridor', locationName: '[D3] corridor', relayUri: 'NVR_3', path: 'NVR_3', type: 'nvr', nvrChannelId: '3', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.35, y: 0.20, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'corridor', thumbnailUrl: '/api/frame.jpeg?src=nvr_3', panoramaUrl: '/api/frame.jpeg?src=nvr_3', icons: [] } as unknown as Camera,
  { _id: 'nvr-camera-4', name: 'Floor_3_Hallway', locationName: '[D4] Floor 3 Hallway', relayUri: 'NVR_4', path: 'NVR_4', type: 'nvr', nvrChannelId: '4', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.45, y: 0.20, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'Floor 3 Hallway', thumbnailUrl: '/api/frame.jpeg?src=nvr_4', panoramaUrl: '/api/frame.jpeg?src=nvr_4', icons: [] } as unknown as Camera,
  { _id: 'nvr-camera-5', name: 'Office_Lobby', locationName: '[D5] Office Lobby', relayUri: 'NVR_5', path: 'NVR_5', type: 'nvr', nvrChannelId: '5', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.55, y: 0.20, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'Office Lobby', thumbnailUrl: '/api/frame.jpeg?src=nvr_5', panoramaUrl: '/api/frame.jpeg?src=nvr_5', icons: [] } as unknown as Camera,
  { _id: 'nvr-camera-6', name: 'Reception', locationName: '[D6] Reception', relayUri: 'NVR_6', path: 'NVR_6', type: 'nvr', nvrChannelId: '6', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.65, y: 0.20, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'Reception', thumbnailUrl: '/api/frame.jpeg?src=nvr_6', panoramaUrl: '/api/frame.jpeg?src=nvr_6', icons: [] } as unknown as Camera,
  { _id: 'nvr-camera-7', name: 'Waiting_Area', locationName: '[D7] Waiting Area', relayUri: 'NVR_7', path: 'NVR_7', type: 'nvr', nvrChannelId: '7', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.15, y: 0.50, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'Waiting Area', thumbnailUrl: '/api/frame.jpeg?src=nvr_7', panoramaUrl: '/api/frame.jpeg?src=nvr_7', icons: [] } as unknown as Camera,
  { _id: 'nvr-camera-8', name: 'Common_Area', locationName: '[D8] Common Area', relayUri: 'NVR_8', path: 'NVR_8', type: 'nvr', nvrChannelId: '8', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.25, y: 0.50, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'Common Area', thumbnailUrl: '/api/frame.jpeg?src=nvr_8', panoramaUrl: '/api/frame.jpeg?src=nvr_8', icons: [] } as unknown as Camera,
  { _id: 'nvr-camera-9', name: 'Inner_Corridor', locationName: '[D9] Inner Corridor', relayUri: 'NVR_9', path: 'NVR_9', type: 'nvr', nvrChannelId: '9', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.35, y: 0.50, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'Inner Corridor', thumbnailUrl: '/api/frame.jpeg?src=nvr_9', panoramaUrl: '/api/frame.jpeg?src=nvr_9', icons: [] } as unknown as Camera,
  { _id: 'nvr-camera-10', name: 'Command_Center_1', locationName: '[D10] Command Center 1', relayUri: 'NVR_10', path: 'NVR_10', type: 'nvr', nvrChannelId: '10', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.45, y: 0.50, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'Command Center 1', thumbnailUrl: '/api/frame.jpeg?src=nvr_10', panoramaUrl: '/api/frame.jpeg?src=nvr_10', icons: [] } as unknown as Camera,
  { _id: 'nvr-camera-11', name: 'Command_Center_2', locationName: '[D11] Command Center 2', relayUri: 'NVR_11', path: 'NVR_11', type: 'nvr', nvrChannelId: '11', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.55, y: 0.50, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'Command Center 2', thumbnailUrl: '/api/frame.jpeg?src=nvr_11', panoramaUrl: '/api/frame.jpeg?src=nvr_11', icons: [] } as unknown as Camera,
  { _id: 'nvr-camera-12', name: 'Command_Center_3', locationName: '[D12] Command Center 3', relayUri: 'NVR_12', path: 'NVR_12', type: 'nvr', nvrChannelId: '12', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.65, y: 0.50, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'Command Center 3', thumbnailUrl: '/api/frame.jpeg?src=nvr_12', panoramaUrl: '/api/frame.jpeg?src=nvr_12', icons: [] } as unknown as Camera,
  { _id: 'nvr-camera-13', name: 'PTZ', locationName: '[D13] PTZ', relayUri: 'NVR_13', path: 'NVR_13', type: 'nvr', nvrChannelId: '13', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.15, y: 0.80, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'PTZ', thumbnailUrl: '/api/frame.jpeg?src=nvr_13', panoramaUrl: '/api/frame.jpeg?src=nvr_13', icons: [] } as unknown as Camera,
  { _id: 'nvr-camera-14', name: 'IPCamera_14', locationName: '[D14] IPCamera 14', relayUri: 'NVR_14', path: 'NVR_14', type: 'nvr', nvrChannelId: '14', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.25, y: 0.80, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'IPCamera 14', thumbnailUrl: '/api/frame.jpeg?src=nvr_14', panoramaUrl: '/api/frame.jpeg?src=nvr_14', icons: [] } as unknown as Camera,
  { _id: 'nvr-camera-15', name: 'IPCamera_15', locationName: '[D15] IPCamera 15', relayUri: 'NVR_15', path: 'NVR_15', type: 'nvr', nvrChannelId: '15', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.35, y: 0.80, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'IPCamera 15', thumbnailUrl: '/api/frame.jpeg?src=nvr_15', panoramaUrl: '/api/frame.jpeg?src=nvr_15', icons: [] } as unknown as Camera,
  { _id: 'nvr-camera-16', name: 'IPCamera_16', locationName: '[D16] IPCamera 16', relayUri: 'NVR_16', path: 'NVR_16', type: 'nvr', nvrChannelId: '16', isOnline: true, recording: true, ip: '10.10.12.2', port: '80', vfov: 0, chipid: null, x: 0.45, y: 0.80, rotateSpeed: 0, rotateDirection: 0, basePosition: 0, uri: 'IPCamera 16', thumbnailUrl: '/api/frame.jpeg?src=nvr_16', panoramaUrl: '/api/frame.jpeg?src=nvr_16', icons: [] } as unknown as Camera,
];

async function fetchActualNvrCameras(apiBaseUrl: string): Promise<Camera[]> {
  const nvrCameras: Camera[] = [];
  try {
    // Try InputProxy first (used by most NVRs for IP cameras)
    let res = await fetch(resolveApiUrl(apiBaseUrl, '/api/nvr/ISAPI/ContentMgmt/InputProxy/channels'));
    if (!res.ok) {
      // Fallback to traditional inputs/channels
      res = await fetch(resolveApiUrl(apiBaseUrl, '/api/nvr/ISAPI/System/Video/inputs/channels'));
    }
    
    if (res.ok) {
      const xmlText = await res.text();
      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
      
      // Check for both InputProxyChannel and VideoInputChannel
      let channels = xmlDoc.getElementsByTagName('InputProxyChannel');
      if (channels.length === 0) {
        channels = xmlDoc.getElementsByTagName('VideoInputChannel');
      }
      
      for (let i = 0; i < channels.length; i++) {
        const chan = channels[i];
        const id = chan.getElementsByTagName('id')[0]?.textContent;
        const name = chan.getElementsByTagName('name')[0]?.textContent || `Camera ${id}`;
        
        if (id) {
          const snapUrl = `/api/frame.jpeg?src=nvr_${id}`;
          nvrCameras.push({
            _id: `nvr-camera-${id}`,
            name: name.replace(/\s+/g, '_'),
            locationName: name,
            relayUri: `NVR_${id}`,
            x: 0.5 + (Math.random() * 0.4 - 0.2),
            y: 0.5 + (Math.random() * 0.4 - 0.2),
            path: `NVR_${id}`,
            rotateSpeed: 0,
            rotateDirection: 0,
            basePosition: 0,
            type: 'nvr',
            nvrChannelId: id,
            icons: [],
            isOnline: true,
            recording: true,
            uri: name,
            thumbnailUrl: snapUrl,
            panoramaUrl: snapUrl,
            chipid: null,
            ip: getAppConfig().nvrIp || '10.10.12.2',
            port: getAppConfig().nvrHttpPort || '80',
            vfov: 0
          } as unknown as Camera);
        }
      }
    }
  } catch (err) {
    console.warn('[OmniRecord] Failed to fetch actual NVR cameras', err);
  }
  
  if (nvrCameras.length === 0) {
    return HIKVISION_DEFAULT_CAMERAS;
  }
  return nvrCameras;
}

async function augmentPlantData(
  rawPlant: PlantData,
  apiBaseUrl: string,
  _validCameraPaths?: Set<string>,
  cameraThumbMap?: Map<string, string>
): Promise<PlantData> {
  if (rawPlant.cameras && rawPlant.cameras.length > 0) {
    console.log('[OmniRecord] First camera data from API:', rawPlant.cameras[0]);
  }

  const mapCamera = (cam: any): Camera => {
    const is360 = cam.name.includes('RTMP') || (cam.relayUri && !cam.relayUri.startsWith('rtsp'));
    const imagePath = cam.originFile || cam.renderFile;
    const recThumb = cameraThumbMap ? (cameraThumbMap.get(cam.path) || cameraThumbMap.get(cam.name) || cameraThumbMap.get(cam.relayUri)) : undefined;
    const fullImageUrl = recThumb || (imagePath ? `${apiBaseUrl}${imagePath}` : createProceduralPanorama(cam.name, cam.relayUri));

    return {
      ...cam,
      chipid: cam.chipid || null,
      ip: cam.ip || '',
      port: cam.port || '80',
      uri: cam.uri || '',
      vfov: cam.vfov || 0,
      type: is360 ? '360' : 'rtsp',
      panoramaUrl: fullImageUrl,
      thumbnailUrl: fullImageUrl,
      isOnline: true,
    };
  };

  // Only keep 360 cameras from raw plant data; replace any mock RTSP cameras with real Hikvision NVR channels
  const cameras360 = rawPlant.cameras
    .filter((cam: any) => cam.name.includes('RTMP') || (cam.relayUri && !cam.relayUri.startsWith('rtsp')))
    .map(mapCamera);

  // Fetch or default the 12 Hikvision NVR channels
  let actualNvrCameras = await fetchActualNvrCameras(apiBaseUrl);

  const augmentedCameras = [...cameras360, ...actualNvrCameras];

  return {
    ...rawPlant,
    renderFile: createProceduralFloorplan(),
    cameras: augmentedCameras,
  };
}

export function getMockPlantData(plantId: string = DEFAULT_PLANT_ID, _apiBaseUrl: string = DEFAULT_API_BASE): PlantData {
  const floorplanUrl = createProceduralFloorplan();

  const cameras: Camera[] = MOCK_CAMERAS_RAW.map((raw) => {
    const name = raw.name || 'Camera';
    const relayUri = raw.relayUri || 'RTMP_30';
    const is360 = raw.type === '360';
    const panoUrl = createProceduralPanorama(name, relayUri);

    return {
      _id: raw._id || Math.random().toString(36).substr(2, 9),
      name,
      chipid: null,
      ip: raw.ip || '10.10.12.50',
      port: '80',
      relayUri,
      x: raw.x || 0.5,
      y: raw.y || 0.5,
      vfov: 0,
      path: raw.path || relayUri,
      icons: raw.icons || [],
      rotateSpeed: raw.rotateSpeed || 1,
      rotateDirection: raw.rotateDirection || -1,
      basePosition: raw.basePosition || 0,
      type: raw.type || (is360 ? '360' : 'rtsp'),
      nvrChannelId: raw.nvrChannelId,
      panoramaUrl: panoUrl,
      thumbnailUrl: panoUrl,
      isOnline: true,
      recording: true,
      uri: raw.locationName || name.split('_')[0],
    };
  });

  return {
    _id: plantId,
    name: 'UAE-OFFICE',
    originFile: '',
    renderFile: floorplanUrl,
    originKey: '',
    renderKey: '',
    priority: 0,
    group: null,
    pinTime: null,
    updateTime: new Date().toISOString(),
    createTime: '2026-06-22T09:08:02.125Z',
    cameras,
  };
}

export function calculateTimeRange(dateStr: string): { startTime: string; endTime: string } {
  if (!dateStr) {
    const today = new Date();
    const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0, 0);
    const endOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);
    return {
      startTime: startOfDay.toISOString(),
      endTime: endOfDay.toISOString(),
    };
  }

  const parts = dateStr.split(/[\/\-]/);
  let year = new Date().getFullYear();
  let month = new Date().getMonth() + 1;
  let day = new Date().getDate();

  if (parts.length === 3) {
    if (parts[0].length === 4) {
      // YYYY-MM-DD or YYYY/MM/DD
      year = parseInt(parts[0], 10);
      month = parseInt(parts[1], 10);
      day = parseInt(parts[2], 10);
    } else if (parts[2].length === 4) {
      // MM/DD/YYYY
      month = parseInt(parts[0], 10);
      day = parseInt(parts[1], 10);
      year = parseInt(parts[2], 10);
    }
  }

  const startOfDay = new Date(year, month - 1, day, 0, 0, 0, 0);
  const endOfDay = new Date(year, month - 1, day, 23, 59, 59, 999);

  return {
    startTime: startOfDay.toISOString(),
    endTime: endOfDay.toISOString(),
  };
}

export interface FetchRecordingsResult {
  recordings: RecordingItem[];
  events: any[];
  neighbors: Neighbors;
  rawResponse?: RecordingsApiResponse;
}

export function extractCameraPath(camOrPath: string | Partial<Camera>): string {
  if (typeof camOrPath === 'string') {
    const match = camOrPath.match(/RTMP_\d+/i);
    if (match) return match[0].toUpperCase();
    return camOrPath;
  }

  // 1. Check if name contains RTMP_XX
  if (camOrPath.name) {
    const match = camOrPath.name.match(/RTMP_\d+/i);
    if (match) return match[0].toUpperCase();
  }

  // 2. Check if path contains RTMP_XX or starts with RTMP_
  if (camOrPath.path) {
    const match = camOrPath.path.match(/RTMP_\d+/i);
    if (match) return match[0].toUpperCase();
    if (camOrPath.path.startsWith('RTMP_')) return camOrPath.path;
  }

  // 3. Check relayUri
  if (camOrPath.relayUri) {
    const match = camOrPath.relayUri.match(/RTMP_\d+/i);
    if (match) return match[0].toUpperCase();
    if (camOrPath.relayUri.startsWith('RTMP_')) return camOrPath.relayUri;
  }

  return camOrPath.name || camOrPath.path || camOrPath.relayUri || 'RTMP_30';
}

export async function fetchCameraRecordings(
  apiBaseUrl: string = DEFAULT_API_BASE,
  cameraPathInput: string | Partial<Camera> = 'RTMP_30',
  dateStr: string = '2026-09-11',
  customStartTime?: string,
  customEndTime?: string,
  authToken: string = ''
): Promise<FetchRecordingsResult> {
  const { startTime, endTime } = customStartTime && customEndTime
    ? { startTime: customStartTime, endTime: customEndTime }
    : calculateTimeRange(dateStr);

  const cleanPath = extractCameraPath(cameraPathInput);
  const targetUrl = resolveApiUrl(
    apiBaseUrl,
    `/1/account/recordings?cameraPath=${encodeURIComponent(cleanPath)}&startTime=${encodeURIComponent(startTime)}&endTime=${encodeURIComponent(endTime)}&includeNeighbors=true&videoToken=true`
  );

  console.log(`[OmniRecord API] Fetching recordings: GET ${targetUrl}`);

  try {
    const { res, token: activeToken } = await fetchWithAuth(
      targetUrl,
      {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        referrerPolicy: 'no-referrer',
      },
      apiBaseUrl,
      authToken,
      4000
    );

    if (res.ok) {
      const resp: RecordingsApiResponse = await res.json();
      const rawData = resp.data || [];

      // Combine rawData and neighbors using Map to deduplicate by _id
      const itemsMap = new Map<string, RecordingItem>();

      rawData.forEach((item: RecordingItem) => {
        if (item && item._id) {
          itemsMap.set(item._id, item);
        }
      });

      if (resp.neighbors?.previous && resp.neighbors.previous._id) {
        itemsMap.set(resp.neighbors.previous._id, resp.neighbors.previous);
      }
      if (resp.neighbors?.next && resp.neighbors.next._id) {
        itemsMap.set(resp.neighbors.next._id, resp.neighbors.next);
      }

      const items = Array.from(itemsMap.values());

      // Populate official Cupola 360 recording thumbnail URL
      items.forEach((item) => {
        if (!item.thumbnailUrl) {
          item.thumbnailUrl = resolveRecordingThumbnailUrl(apiBaseUrl, item, activeToken);
        }
      });

      // Sort recordings chronologically descending (latest recording first)
      items.sort((a, b) => {
        const timeA = new Date(a.startTime || a.createTime || 0).getTime();
        const timeB = new Date(b.startTime || b.createTime || 0).getTime();
        return timeB - timeA;
      });

      return {
        recordings: items,
        events: resp.events || [],
        neighbors: resp.neighbors || { previous: null, next: null },
        rawResponse: resp,
      };
    }
  } catch (err) {
    console.warn(`[OmniRecord] Recordings API unreachable (${targetUrl}):`, err);
  }

  return {
    recordings: [],
    events: [],
    neighbors: { previous: null, next: null },
  };
}

export function resolveRecordingThumbnailUrl(
  apiBaseUrl: string,
  rec?: Partial<RecordingItem>,
  token: string = ''
): string {
  if (!rec) return '';
  if (rec.thumbnailUrl) {
    if (rec.thumbnailUrl.startsWith('http') || rec.thumbnailUrl.startsWith('data:')) return rec.thumbnailUrl;
    return resolveApiUrl(apiBaseUrl, rec.thumbnailUrl);
  }
  if (rec.thumbnailPath) {
    return resolveApiUrl(apiBaseUrl, rec.thumbnailPath);
  }
  if (rec._id) {
    const activeToken =
      token && !isTokenExpiringSoon(token, 0) ? token : cachedAuthToken || token;
    const cleanToken = activeToken ? `?token=${encodeURIComponent(activeToken)}` : '';
    const path = `/1/recording/${rec._id}/thumbnail${cleanToken}`;
    return resolveApiUrl(apiBaseUrl, path);
  }
  return '';
}

/**
 * Downloads a video stream/clip directly in-place as MP4 blob
 * without ever navigating the browser window or opening external tabs.
 */
export async function downloadVideoFile(url: string, filename: string): Promise<boolean> {
  const cleanFilename = filename.endsWith('.mp4') ? filename : `${filename}.mp4`;

  try {
    console.log(`[OmniRecord Download] Initiating native browser download for: ${url}`);
    
    // Create an invisible anchor tag to trigger native browser download.
    // This avoids fetching massive video files into browser RAM (which causes crashes and unplayable MP4s).
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    a.download = cleanFilename;
    document.body.appendChild(a);
    a.click();
    
    setTimeout(() => {
      if (document.body.contains(a)) document.body.removeChild(a);
    }, 500);

    return true;
  } catch (err) {
    console.error('[OmniRecord Download] Failed to initiate download:', err);
    return false;
  }
}
