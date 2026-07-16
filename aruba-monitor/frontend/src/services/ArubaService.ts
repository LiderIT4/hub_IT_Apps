import axios from 'axios';

const API_BASE = '/aruba/api/wan';

export interface WanInterface {
  name: string;
  status: 'Active' | 'Inactive' | string;
  publicIp: string;
  speed: string;
  admin: boolean;
  oper: boolean;
  label: string;
  inBps?: number;
  outBps?: number;
}

export interface WanSite {
  id: string;
  name: string;
  status: 'Operativo' | 'Con enlaces caídos' | 'Caído';
  isp: string;
  activeWanCount: number;
  totalWanCount: number;
  interfaces?: WanInterface[];
  lastUpdate: string;
}

export const fetchWanStatus = async (): Promise<WanSite[]> => {
  const response = await axios.get(`${API_BASE}/status`);
  return response.data;
};

export interface UiSettings {
  hiddenInterfaces: Record<string, string[]>;
  customNames: Record<string, Record<string, string>>;
  monitoredInterfaces?: Record<string, string[]>;
}

export const fetchSettings = async (): Promise<UiSettings> => {
  const response = await axios.get(`${API_BASE}/settings`);
  return response.data;
};

export const saveSettings = async (settings: UiSettings): Promise<void> => {
  await axios.post(`${API_BASE}/settings`, settings);
};

export const subscribeToWanUpdates = (onMessage: (data: WanSite[]) => void) => {
  const eventSource = new EventSource(`${API_BASE}/stream`);
  
  eventSource.onmessage = (event) => {
    const data = JSON.parse(event.data);
    onMessage(data);
  };

  eventSource.onerror = (err) => {
    console.error('SSE Error:', err);
    eventSource.close();
  };

  return () => eventSource.close();
};

export const getThemeFromUrl = () => {
  const params = new URLSearchParams(window.location.search);
  return params.get('theme') || 'light';
};
