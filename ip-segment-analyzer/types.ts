
export interface IpSegment {
  segmentId: string; // usually the first 3 octets, e.g., "192.168.1"
  name: string;      // Name of the segment found in comments
  ips: string[];
  count: number;
}

export interface HostRecord {
  hostName: string;
  ip: string;
  mac: string;
  segmentName: string;
  status: 'active' | 'commented';
  rawLine: string;
  historicalNames?: string[]; // Names found in commented lines for the same IP
}

export interface ParseResult {
  segments: IpSegment[];
  totalFree: number;
  totalSegments: number;
  allHosts: HostRecord[]; // New field for search functionality
}

export interface AuditRecord {
  ip: string;
  host: string;
  segmento: string;
  ultimo_ping_exitoso: string | null; // ISO Date string
  ultimo_dhcp_log: string | null;
  ultimo_arp_detectado: string | null;
  dias_sin_responder: number;
  estado: 'activo' | 'inactivo' | 'alta_probabilidad_abandono' | 'desconocido';
}

export interface SshCredentials {
  username: string;
  password: string;
  host?: string;
}