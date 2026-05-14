import React, { useState, useEffect } from 'react';
import { IpSegment, ParseResult, HostRecord, AuditRecord } from '../types';
import { ChevronDown, ChevronUp, Copy, Network, Wifi, Server, Database, ChevronsDown, ChevronsUp, Search, X, Download, PlusCircle, Activity, ShieldAlert, CheckCircle2, AlertTriangle, RefreshCw, Eye, CheckSquare, Clock, RotateCw, Radio, HelpCircle } from 'lucide-react';
import { DhcpEntryGeneratorModal } from './DhcpEntryGeneratorModal';

interface ResultsDashboardProps {
  data: ParseResult;
  fileName: string;
  onReset: () => void;
  rawFileContent: string;
  onRefresh?: () => Promise<void>;
  serverScanProgress?: { current: number; total: number } | null;
  lastAuditUpdate?: AuditRecord | null;
}

// Helper component for Hostname display with Tooltip
const HostnameDisplay = ({ 
    dhcpName, 
    detectedName, 
    historicalNames 
}: { 
    dhcpName: string, 
    detectedName?: string | null,
    historicalNames?: string[] 
}) => {
  const hasDetectedDiff = detectedName && detectedName.trim() !== "" && detectedName !== dhcpName;
  const hasHistory = historicalNames && historicalNames.length > 0;
  const showTooltip = hasDetectedDiff || hasHistory;
  
  return (
    <div className="flex items-center gap-1.5">
      <span>{dhcpName || 'Desconocido'}</span>
      {showTooltip && (
        <div className="relative group flex items-center">
          <HelpCircle className="w-4 h-4 text-amber-500 cursor-help" />
          <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-3 py-2 bg-slate-800 text-white text-xs rounded shadow-lg whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50">
            
            {hasDetectedDiff && (
                <div className="mb-1">
                    Nombre detectado (ARP): <span className="font-bold text-amber-300">{detectedName}</span>
                </div>
            )}
            
            {hasHistory && (
                <div>
                    Nombres históricos (DHCP): <span className="font-bold text-slate-300">{historicalNames?.join(', ')}</span>
                </div>
            )}

            <div className="absolute top-full left-1/2 transform -translate-x-1/2 border-4 border-transparent border-t-slate-800"></div>
          </div>
        </div>
      )}
    </div>
  );
};

interface SegmentSectionProps {
  segment: IpSegment;
  isExpanded: boolean;
  onToggle: () => void;
  onIpClick: (ip: string) => void;
}

const SegmentSection: React.FC<SegmentSectionProps> = ({ segment, isExpanded, onToggle, onIpClick }) => {
  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden transition-all duration-300">
      <div 
        className={`px-6 py-4 flex items-center justify-between cursor-pointer transition-colors ${isExpanded ? 'bg-slate-50 dark:bg-slate-900/50' : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'}`}
        onClick={onToggle}
      >
        <div className="flex items-center">
            <div className={`p-2 rounded-lg mr-4 ${segment.count > 0 ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400' : 'bg-slate-100 dark:bg-slate-700 text-slate-400 dark:text-slate-500'}`}>
                <Wifi className="w-5 h-5" />
            </div>
            <div>
                <h4 className="text-sm font-bold text-slate-800 dark:text-white">{segment.name}</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">{segment.segmentId}.0/24</p>
            </div>
        </div>
        <div className="flex items-center">
            <div className="text-right mr-4">
                <span className="block text-xl font-bold text-slate-800 dark:text-white">{segment.count}</span>
                <span className="text-xs text-slate-400 dark:text-slate-500 font-medium uppercase tracking-wide">Libres</span>
            </div>
            {isExpanded ? <ChevronUp className="w-5 h-5 text-slate-400" /> : <ChevronDown className="w-5 h-5 text-slate-400" />}
        </div>
      </div>

      {isExpanded && (
        <div className="border-t border-slate-100 dark:border-slate-700 p-6 bg-white dark:bg-slate-800 animate-fade-in transition-colors">
           {segment.ips.length > 0 ? (
               <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                   {segment.ips.map(ip => (
                       <button
                           key={ip}
                           onClick={(e) => { e.stopPropagation(); onIpClick(ip); }}
                           className="group flex items-center justify-between px-3 py-2 bg-slate-50 dark:bg-slate-900/50 hover:bg-emerald-50 dark:hover:bg-emerald-900/30 text-slate-600 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 border border-slate-200 dark:border-slate-700 hover:border-emerald-200 dark:hover:border-emerald-500 rounded-md transition-all text-sm font-mono"
                           title="Clic para generar configuración"
                       >
                           <span>{ip.split('.').pop()}</span>
                           <PlusCircle className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                       </button>
                   ))}
               </div>
           ) : (
               <div className="text-center py-8 text-slate-400">
                   <AlertTriangle className="w-8 h-8 mx-auto mb-2 opacity-50" />
                   <p className="text-sm">No hay direcciones IP libres en este segmento.</p>
               </div>
           )}
           <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-700 flex justify-end">
               <p className="text-xs text-slate-400 dark:text-slate-500">Mostrando {segment.ips.length} direcciones disponibles para asignación.</p>
           </div>
        </div>
      )}
    </div>
  );
};

export const ResultsDashboard: React.FC<ResultsDashboardProps> = ({ 
    data, 
    fileName, 
    onReset, 
    rawFileContent, 
    onRefresh,
    serverScanProgress,
    lastAuditUpdate
}) => {
  // Lifted state to control expansion of all segments
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  
  // Search state
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<HostRecord[]>([]);

  // Modal State
  const [selectedIpForGeneration, setSelectedIpForGeneration] = useState<string | null>(null);

  // Audit State
  const [auditData, setAuditData] = useState<Record<string, AuditRecord>>({});
  const [isAuditing, setIsAuditing] = useState(false);
  const [auditProgress, setAuditProgress] = useState(0);
  const [lastScanTime, setLastScanTime] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  
  // UI State
  const [showCandidates, setShowCandidates] = useState(false);

  // Aruba State
  const [arubaToken, setArubaToken] = useState<string>("");
  const [arubaBaseUrl, setArubaBaseUrl] = useState<string>("https://apigw-prod2.central.arubanetworks.com");
  const [arubaData, setArubaData] = useState<Record<string, { loading: boolean; last_connection?: string | number; error?: string; type?: string }>>({});
  const [hasServerToken, setHasServerToken] = useState<boolean>(false);
  
  useEffect(() => {
    fetch('/api/aruba/has-token')
      .then(res => res.json())
      .then(data => {
        if (data.hasToken) {
          setHasServerToken(true);
          if (data.baseUrl) setArubaBaseUrl(data.baseUrl);
        }
      })
      .catch(console.error);
  }, []);

  const handleCheckAruba = async (mac: string) => {
    if (!hasServerToken && !arubaToken) {
      alert("Por favor, ingresa el Token de Aruba Central o configura el archivo aruba_token.json primero antes de consultar.");
      return;
    }
    setArubaData(prev => ({ ...prev, [mac]: { loading: true } }));
    try {
      const response = await fetch('/api/aruba/mac-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mac, baseUrl: arubaBaseUrl, token: arubaToken })
      });
      const result = await response.json();
      if (result.success) {
        setArubaData(prev => ({ ...prev, [mac]: { loading: false, last_connection: result.last_connection, type: result.type } }));
      } else {
        setArubaData(prev => ({ ...prev, [mac]: { loading: false, error: result.error || 'No conectada recientemente' } }));
      }
    } catch (error: any) {
      setArubaData(prev => ({ ...prev, [mac]: { loading: false, error: 'Error de red' } }));
    }
  };

  const formatArubaDate = (val?: string | number) => {
    if (!val) return 'Desconocida';
    if (typeof val === 'number') {
        const ms = val < 10000000000 ? val * 1000 : val;
        return new Date(ms).toLocaleString('es-CO');
    }
    return String(val);
  };

  // Initialize expandedIds when data loads (expand all by default)
  useEffect(() => {
    setExpandedIds(data.segments.map(s => s.segmentId));
    fetchAuditHistory();
  }, [data]);

  // Listen to external audit updates (from SSE via App.tsx)
  useEffect(() => {
    if (lastAuditUpdate) {
        setAuditData(prev => ({
            ...prev,
            [lastAuditUpdate.ip]: lastAuditUpdate
        }));
    }
  }, [lastAuditUpdate]);

  // If server finishes scanning, we might want to refresh the "last scan time"
  useEffect(() => {
    if (!serverScanProgress && lastScanTime === null) {
        fetchAuditHistory();
    }
    // Optimistic last scan time update
    if (serverScanProgress && serverScanProgress.current === serverScanProgress.total) {
         setLastScanTime(new Date().toISOString());
    }
  }, [serverScanProgress]);

  const fetchAuditHistory = async () => {
      try {
          const res = await fetch('/api/audit');
          if (res.ok) {
              const json = await res.json();
              const map: Record<string, AuditRecord> = {};
              json.data.forEach((rec: AuditRecord) => {
                  map[rec.ip] = rec;
              });
              setAuditData(map);
              
              // Set last scan time from response
              if (json.lastScanExecution) {
                setLastScanTime(json.lastScanExecution);
              }
          }
      } catch (err) {
          console.error("Failed to fetch audit history", err);
      }
  };

  const handleRunAudit = async () => {
      if (isAuditing || serverScanProgress) return;
      setIsAuditing(true);
      setAuditProgress(0);

      // Collect all occupied IPs (Fixed Addresses) to audit
      // We are auditing the "All Hosts" (active and commented) to see if they are alive
      const targetIps = data.allHosts.map(h => ({
          ip: h.ip,
          host: h.hostName,
          segmento: h.segmentName,
          mac: h.mac // Passing MAC to backend for persistence
      })).filter(h => h.ip !== 'N/A');

      const batchSize = 10;
      let processed = 0;

      // Process in batches to avoid timeout or overload, but update UI
      for (let i = 0; i < targetIps.length; i += batchSize) {
          const batch = targetIps.slice(i, i + batchSize);
          
          try {
             const res = await fetch('/api/audit/scan', {
                 method: 'POST',
                 headers: { 'Content-Type': 'application/json' },
                 body: JSON.stringify({ ips: batch })
             });
             
             if (res.ok) {
                 const result = await res.json();
                 // Update local state with new results
                 setAuditData(prev => {
                     const next = { ...prev };
                     result.results.forEach((r: AuditRecord) => {
                         next[r.ip] = r; // Merging partial result format matches AuditRecord
                     });
                     return next;
                 });
             }
          } catch (e) {
              console.error("Audit batch failed", e);
          }

          processed += batch.length;
          setAuditProgress(Math.round((processed / targetIps.length) * 100));
      }

      setIsAuditing(false);
      fetchAuditHistory(); // Clean refresh (updates lastScanTime)
  };

  const handleExternalRefresh = async () => {
    if (onRefresh && !isRefreshing) {
      setIsRefreshing(true);
      await onRefresh();
      setIsRefreshing(false);
    }
  };

  const handleMarkAsReviewed = async (ip: string) => {
    try {
        const res = await fetch('/api/audit/reset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ip })
        });
        if (res.ok) {
            // Optimistic update
            setAuditData(prev => ({
                ...prev,
                [ip]: { ...prev[ip], dias_sin_responder: 0, estado: 'activo', ultimo_ping_exitoso: new Date().toISOString() }
            }));
        }
    } catch (e) {
        console.error("Failed to mark as reviewed", e);
    }
  };

  // Logic for Audit Stats
  const calculateStats = () => {
      const allRecords = Object.values(auditData) as AuditRecord[];
      const total = allRecords.length;
      const candidates = allRecords.filter(r => r.estado === 'alta_probabilidad_abandono');
      const active = allRecords.filter(r => r.estado === 'activo');
      const observation = allRecords.filter(r => r.estado !== 'activo' && r.estado !== 'alta_probabilidad_abandono');

      return {
          total,
          activeCount: active.length,
          observationCount: observation.length,
          candidatesCount: candidates.length,
          candidatesList: candidates
      };
  };

  const auditStats = calculateStats();

  const formatScanDate = (isoString: string | null) => {
      if (!isoString) return "Escaneo aún no ejecutado";
      return new Date(isoString).toLocaleString('es-CO', {
          timeZone: 'America/Bogota',
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
      });
  };

  // Handle Search Logic
  useEffect(() => {
    if (!searchTerm.trim()) {
      setSearchResults([]);
      return;
    }

    const term = searchTerm.toLowerCase().trim();
    const results = data.allHosts.filter(host => {
       return (
         host.ip.includes(term) ||
         host.mac.toLowerCase().includes(term) ||
         host.hostName.toLowerCase().includes(term)
       );
    });
    setSearchResults(results);
  }, [searchTerm, data.allHosts]);

  const handleToggleAll = (expand: boolean) => {
    if (expand) {
      setExpandedIds(data.segments.map(s => s.segmentId));
    } else {
      setExpandedIds([]);
    }
  };

  const handleToggleSegment = (id: string) => {
    setExpandedIds(prev => 
      prev.includes(id) 
        ? prev.filter(x => x !== id) 
        : [...prev, id]
    );
  };

  const clearSearch = () => setSearchTerm('');

  const handleDownload = () => {
    const element = document.createElement("a");
    const file = new Blob([rawFileContent], {type: 'text/plain'});
    element.href = URL.createObjectURL(file);
    element.download = fileName.startsWith("copy_") ? fileName : `copy_${fileName}`;
    document.body.appendChild(element); // Required for this to work in FireFox
    element.click();
    document.body.removeChild(element);
    URL.revokeObjectURL(element.href);
  };

  const handleIpClick = (ip: string) => {
    setSelectedIpForGeneration(ip);
  };

  return (
    <div className="w-full max-w-7xl mx-auto animate-fade-in pb-12">
      
      {/* Modal for Generation */}
      <DhcpEntryGeneratorModal 
        isOpen={!!selectedIpForGeneration}
        ipAddress={selectedIpForGeneration || ''}
        onClose={() => setSelectedIpForGeneration(null)}
      />

      {/* --- AUDIT SUMMARY SECTION (Clean Interface) --- */}
      <div className="mb-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between mb-4 gap-4">
              <div>
                  <h2 className="text-xl font-bold text-slate-800 dark:text-white flex items-center transition-colors">
                      <Activity className="w-5 h-5 mr-2 text-brand-600 dark:text-sp-accent" />
                      Informe de Auditoría
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center ml-7 transition-colors">
                      <Clock className="w-3 h-3 mr-1" />
                      Último escaneo ejecutado: <span className="font-semibold ml-1 text-slate-700 dark:text-slate-300">{formatScanDate(lastScanTime)}</span>
                  </p>
              </div>
              
              <div className="flex gap-2">
                {onRefresh && (
                  <button
                    onClick={handleExternalRefresh}
                    disabled={isRefreshing || isAuditing || !!serverScanProgress}
                    className="py-1.5 px-3 rounded-lg text-sm font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 hover:text-brand-600 flex items-center justify-center transition-all shadow-sm disabled:opacity-60 disabled:cursor-not-allowed"
                    title="Recargar archivo DHCP y ejecutar validación en segundo plano"
                  >
                    <RotateCw className={`w-4 h-4 mr-2 ${isRefreshing ? 'animate-spin text-brand-500' : ''}`} />
                    {isRefreshing ? 'Actualizando...' : 'Actualizar estado de IP libres'}
                  </button>
                )}
                
                <button
                  onClick={handleRunAudit}
                  disabled={isAuditing || isRefreshing || !!serverScanProgress}
                  className={`py-1.5 px-4 rounded-lg text-sm font-bold text-white flex items-center justify-center transition-all shadow-sm
                    ${isAuditing || serverScanProgress
                        ? 'bg-slate-300 cursor-not-allowed' 
                        : 'bg-slate-900 hover:bg-slate-800'
                    }
                  `}
                >
                  {isAuditing ? (
                      <>
                          <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                          Manual {auditProgress}%
                      </>
                  ) : (
                      <>
                          <RefreshCw className="w-4 h-4 mr-2" />
                          Iniciar Escaneo Manual
                      </>
                  )}
                </button>
              </div>
          </div>

          {/* BACKGROUND SCAN BANNER */}
          {serverScanProgress && (
              <div className="mb-6 bg-brand-50 border border-brand-200 rounded-lg p-3 flex items-center justify-between animate-fade-in">
                  <div className="flex items-center">
                      <div className="relative mr-3">
                        <Radio className="w-5 h-5 text-brand-600 animate-pulse" />
                        <span className="absolute top-0 right-0 -mt-1 -mr-1 flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-brand-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-brand-500"></span>
                        </span>
                      </div>
                      <div>
                          <h4 className="text-sm font-bold text-brand-800">Escaneo de validación en curso...</h4>
                          <p className="text-xs text-brand-600">Verificando {serverScanProgress.total} direcciones en segundo plano ({serverScanProgress.current}/{serverScanProgress.total})</p>
                      </div>
                  </div>
                  <div className="w-24 bg-brand-200 rounded-full h-1.5">
                      <div 
                        className="bg-brand-500 h-1.5 rounded-full transition-all duration-300 ease-out" 
                        style={{ width: `${Math.round((serverScanProgress.current / serverScanProgress.total) * 100)}%` }}
                      ></div>
                  </div>
              </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {/* Card 1: Total Evaluadas */}
              <div className="bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col items-center justify-center text-center transition-colors">
                  <span className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1">Evaluadas</span>
                  <span className="text-2xl font-bold text-slate-800 dark:text-white">{auditStats.total}</span>
              </div>

              {/* Card 2: Activas */}
              <div className="bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col items-center justify-center text-center transition-colors">
                  <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider mb-1">Activas (Online)</span>
                  <div className="flex items-center">
                      <CheckCircle2 className="w-5 h-5 text-emerald-500 mr-2" />
                      <span className="text-2xl font-bold text-emerald-700 dark:text-emerald-300">{auditStats.activeCount}</span>
                  </div>
              </div>

              {/* Card 3: En Observación */}
              <div className="bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col items-center justify-center text-center transition-colors">
                  <span className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider mb-1">En Observación</span>
                  <div className="flex items-center">
                      <Eye className="w-5 h-5 text-amber-500 mr-2" />
                      <span className="text-2xl font-bold text-amber-700 dark:text-amber-300">{auditStats.observationCount}</span>
                  </div>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-1">Sin respuesta &lt; 14 días</span>
              </div>

              {/* Card 4: Candidatas a Liberar */}
              <div className={`p-4 rounded-xl border shadow-sm flex flex-col items-center justify-center text-center transition-colors
                  ${auditStats.candidatesCount > 0 ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800' : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700'}
              `}>
                  <span className={`text-xs font-bold uppercase tracking-wider mb-1 ${auditStats.candidatesCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-400 dark:text-slate-500'}`}>
                      Candidatas a Liberar
                  </span>
                  <div className="flex items-center">
                      <ShieldAlert className={`w-5 h-5 mr-2 ${auditStats.candidatesCount > 0 ? 'text-red-500' : 'text-slate-300 dark:text-slate-600'}`} />
                      <span className={`text-2xl font-bold ${auditStats.candidatesCount > 0 ? 'text-red-700 dark:text-red-300' : 'text-slate-300 dark:text-slate-600'}`}>
                          {auditStats.candidatesCount}
                      </span>
                  </div>
                  <span className={`text-[10px] mt-1 ${auditStats.candidatesCount > 0 ? 'text-red-400 dark:text-red-500' : 'text-slate-400 dark:text-slate-500'}`}>
                      Sin respuesta &ge; 14 días
                  </span>
              </div>
          </div>

          {/* --- CONDITIONAL CRITICAL TABLE --- */}
          {auditStats.candidatesCount > 0 && (
              <div className="mt-6 animate-fade-in-up">
                  {/* Aruba configuration */}
                  <div className="bg-white dark:bg-slate-800 border text-left border-brand-200 dark:border-slate-700 rounded-lg p-4 mb-4 shadow-sm animate-fade-in-up transition-colors">
                    <h4 className="text-sm font-bold text-slate-800 dark:text-white mb-2 flex items-center">
                      <Network className="w-4 h-4 mr-2 text-brand-500 dark:text-sp-accent" /> Configuración de API Aruba Central
                    </h4>
                    {hasServerToken ? (
                       <div className="p-3 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-800 dark:text-emerald-400 rounded border border-emerald-200 dark:border-emerald-800 text-sm flex items-center shadow-sm">
                         <CheckCircle2 className="w-4 h-4 mr-2 text-emerald-600 dark:text-emerald-500" />
                         Conectado a Aruba Central. Credenciales obtenidas automáticamente desde <code className="mx-1 bg-emerald-100 dark:bg-emerald-900 px-1 rounded font-bold">.env.local / aruba_token.json</code>.
                       </div>
                    ) : (
                      <>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">Ingresa tu Access Token para consultar la última conexión real (Wi-Fi o Cable) directamente en la controladora antes de liberar una IP.</p>
                        <div className="flex gap-4 items-end flex-wrap">
                          <div className="flex-1 min-w-[200px]">
                              <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">Base URL (Clúster)</label>
                              <input type="text" value={arubaBaseUrl} onChange={e => setArubaBaseUrl(e.target.value)} className="w-full text-sm p-2 border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white rounded focus:border-brand-500 focus:ring-1 focus:ring-brand-500 outline-none transition-colors" placeholder="https://apigw-...arubanetworks.com" />
                          </div>
                          <div className="flex-[2] min-w-[300px]">
                              <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">Access Token (Caduca periódicamente)</label>
                              <input type="password" value={arubaToken} onChange={e => setArubaToken(e.target.value)} className="w-full text-sm p-2 border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white rounded focus:border-brand-500 focus:ring-1 focus:ring-brand-500 outline-none transition-colors" placeholder="Pega aquí tu token generado en Aruba Central..." />
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="bg-red-50 border border-red-200 rounded-lg overflow-hidden">
                      <div 
                        className="px-4 py-3 bg-red-100 dark:bg-red-900/30 border-b border-red-200 dark:border-red-800 flex items-center justify-between cursor-pointer hover:bg-red-200 dark:hover:bg-red-900/50 transition-colors"
                        onClick={() => setShowCandidates(!showCandidates)}
                      >
                          <h3 className="text-red-800 dark:text-red-300 font-bold flex items-center">
                              <AlertTriangle className="w-5 h-5 mr-2" />
                              IPs candidatas para liberar ({auditStats.candidatesCount})
                          </h3>
                          <button
                            className="text-red-700 dark:text-red-400 hover:text-red-900 dark:hover:text-red-200 focus:outline-none text-xs font-bold uppercase tracking-wide flex items-center"
                          >
                              {showCandidates ? (
                                  <>Ocultar detalle <ChevronUp className="w-4 h-4 ml-1" /></>
                              ) : (
                                  <>Mostrar detalle <ChevronDown className="w-4 h-4 ml-1" /></>
                              )}
                          </button>
                      </div>
                      
                      {showCandidates && (
                        <div className="overflow-x-auto animate-fade-in transition-colors">
                          <table className="min-w-full divide-y divide-red-200 dark:divide-red-800">
                              <thead className="bg-red-50/50 dark:bg-red-900/20">
                                  <tr>
                                      <th className="px-6 py-3 text-left text-xs font-medium text-red-700 dark:text-red-400 uppercase tracking-wider">IP</th>
                                      <th className="px-6 py-3 text-left text-xs font-medium text-red-700 dark:text-red-400 uppercase tracking-wider">Hostname</th>
                                      <th className="px-6 py-3 text-left text-xs font-medium text-red-700 dark:text-red-400 uppercase tracking-wider">MAC</th>
                                      <th className="px-6 py-3 text-left text-xs font-medium text-red-700 dark:text-red-400 uppercase tracking-wider">Local (Ping/DHCP)</th>
                                      <th className="px-6 py-3 text-left text-xs font-medium text-brand-700 dark:text-sp-accent uppercase tracking-wider bg-brand-50 dark:bg-slate-900/40">Aruba (Red Central)</th>
                                      <th className="px-6 py-3 text-left text-xs font-medium text-red-700 dark:text-red-400 uppercase tracking-wider">Acción</th>
                                  </tr>
                              </thead>
                              <tbody className="bg-white dark:bg-slate-800 divide-y divide-red-100 dark:divide-red-900/30">
                                  {auditStats.candidatesList.map((record) => {
                                      // Merge MAC from file parse data if available, otherwise fallback to DB record if exists (which might not in older scans)
                                      // The frontend data.allHosts is the most accurate source for the currently loaded file.
                                      const hostInfo = data.allHosts.find(h => h.ip === record.ip);
                                      const macDisplay = hostInfo?.mac || (record as any).mac_address || 'No detectada';
                                      const detectedName = record.ultimo_arp_detectado;
                                      const historicalNames = hostInfo?.historicalNames;

                                      const hasValidMac = macDisplay && macDisplay.includes(':');
                                      const arubaInfo = hasValidMac ? arubaData[macDisplay] : null;

                                      return (
                                          <tr key={record.ip} className="hover:bg-red-50 dark:hover:bg-red-900/10 transition-colors">
                                              <td className="px-6 py-4 whitespace-nowrap text-sm font-bold text-slate-800 dark:text-white font-mono">
                                                  {record.ip}
                                              </td>
                                              <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-600 dark:text-slate-400">
                                                  <HostnameDisplay 
                                                    dhcpName={record.host} 
                                                    detectedName={detectedName} 
                                                    historicalNames={historicalNames}
                                                  />
                                                  <div className="text-xs text-slate-400 dark:text-slate-500 mt-1">{record.segmento}</div>
                                              </td>
                                              <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-700 dark:text-slate-300 font-mono">
                                                  {macDisplay}
                                              </td>
                                              <td className="px-6 py-4 whitespace-nowrap">
                                                  <span className="px-2 py-1 bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-300 text-xs font-bold rounded-full transition-colors">
                                                      Inactiva: {record.dias_sin_responder} días
                                                  </span>
                                                  {(record as any).ultimo_ping_exitoso && (
                                                      <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-2">Últ. Ping: {new Date((record as any).ultimo_ping_exitoso).toLocaleDateString()}</div>
                                                  )}
                                              </td>
                                              <td className="px-4 py-4 bg-brand-50/30 dark:bg-slate-900/20 border-l border-brand-100 dark:border-slate-700 min-w-[180px] max-w-[250px] transition-colors">
                                                  {hasValidMac ? (
                                                      <div className="flex items-center justify-between gap-3">
                                                          <div className="flex-1 min-w-0">
                                                              {arubaInfo ? (
                                                                  arubaInfo.loading ? (
                                                                      <span className="text-xs text-slate-500 flex items-center"><RotateCw className="w-3 h-3 mr-1 animate-spin" /> Verificando...</span>
                                                                  ) : arubaInfo.error ? (
                                                                      <span className="text-xs text-red-500 font-medium block truncate" title={arubaInfo.error}>{arubaInfo.error}</span>
                                                                  ) : (
                                                                      <div className="flex flex-col">
                                                                          <span className="text-xs text-emerald-700 font-bold truncate">
                                                                            {formatArubaDate(arubaInfo.last_connection)}
                                                                          </span>
                                                                          <span className="text-[10px] text-emerald-600 mt-0.5 truncate" title={`Dato verificado: ${arubaInfo.type}`}>
                                                                            {arubaInfo.type === 'wired' ? 'Cable (Eth)' : arubaInfo.type === 'wireless' ? 'Wi-Fi' : arubaInfo.type}
                                                                          </span>
                                                                      </div>
                                                                  )
                                                              ) : (
                                                                  <span className="text-xs text-slate-500 italic block">No verificado</span>
                                                              )}
                                                          </div>
                                                          {(!arubaInfo || !arubaInfo.loading) && (
                                                              <button 
                                                                  onClick={(e) => { e.stopPropagation(); handleCheckAruba(macDisplay); }}
                                                                  className="p-1.5 border border-brand-300 rounded bg-white text-brand-700 hover:bg-brand-50 transition-colors shadow-sm flex-shrink-0"
                                                                  title="Consultar / Actualizar Aruba"
                                                              >
                                                                  <RefreshCw className="w-3.5 h-3.5" />
                                                              </button>
                                                          )}
                                                      </div>
                                                  ) : (
                                                      <span className="text-xs text-slate-400 block">-</span>
                                                  )}
                                              </td>
                                              <td className="px-6 py-4 whitespace-nowrap">
                                                  <button
                                                      onClick={(e) => { e.stopPropagation(); handleMarkAsReviewed(record.ip); }}
                                                      className="flex items-center px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-emerald-500 dark:hover:border-emerald-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 text-slate-600 dark:text-slate-400 text-xs font-bold rounded transition-all shadow-sm"
                                                      title="Quitar de la lista de candidatos"
                                                  >
                                                      <CheckSquare className="w-4 h-4 mr-1.5" />
                                                      Marcar Revisada
                                                  </button>
                                              </td>
                                          </tr>
                                      );
                                  })}
                              </tbody>
                          </table>
                        </div>
                      )}
                  </div>
              </div>
          )}
      </div>

      <div className="h-px bg-slate-200 my-8"></div>

      {/* Header Stats (Original) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <div className="bg-white dark:bg-slate-800 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 flex items-center transition-colors">
            <div className="p-4 bg-slate-900 dark:bg-sp-accent text-white dark:text-slate-900 rounded-lg mr-4 shadow-lg shadow-slate-200 dark:shadow-none transition-colors">
                <Network className="w-6 h-6" />
            </div>
            <div>
                <p className="text-sm text-slate-500 dark:text-slate-400 font-medium uppercase tracking-wider transition-colors">Segmentos</p>
                <h3 className="text-3xl font-bold text-slate-900 dark:text-white transition-colors">{data.totalSegments}</h3>
            </div>
        </div>
        <div className="bg-white dark:bg-slate-800 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 flex items-center transition-colors">
            <div className="p-4 bg-emerald-600 dark:bg-emerald-500 text-white dark:text-slate-900 rounded-lg mr-4 shadow-lg shadow-emerald-100 dark:shadow-none transition-colors">
                <Wifi className="w-6 h-6" />
            </div>
            <div>
                <p className="text-sm text-slate-500 dark:text-slate-400 font-medium uppercase tracking-wider transition-colors">IPs Libres</p>
                <h3 className="text-3xl font-bold text-slate-900 dark:text-white transition-colors">{data.totalFree}</h3>
            </div>
        </div>
         <div className="bg-white dark:bg-slate-800 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 flex flex-col justify-center items-start transition-colors">
             <div className="flex items-center mb-2">
                <Database className="w-4 h-4 text-slate-400 dark:text-slate-500 mr-2" />
                <p className="text-xs text-slate-400 dark:text-slate-500 uppercase tracking-wider transition-colors">Archivo</p>
             </div>
             <p className="font-mono text-sm text-slate-700 dark:text-slate-300 truncate w-full font-semibold transition-colors" title={fileName}>{fileName}</p>
             
             <div className="flex gap-2 mt-4 w-full">
                <button 
                    onClick={handleDownload} 
                    className="flex-1 flex items-center justify-center px-3 py-1.5 text-xs font-bold text-white bg-slate-800 dark:bg-sp-accent dark:text-slate-900 hover:bg-slate-700 dark:hover:bg-amber-400 rounded transition-all"
                    title="Descargar copia local"
                >
                    <Download className="w-3 h-3 mr-1.5" />
                    Descargar
                </button>
                <button 
                    onClick={onReset} 
                    className="flex-none px-3 py-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-sp-accent font-bold uppercase tracking-wide hover:bg-slate-50 dark:hover:bg-slate-900 rounded transition-all"
                    title="Cargar otro archivo"
                >
                    Reiniciar
                </button>
             </div>
        </div>
      </div>

      {/* Global Search Bar */}
      <div className="bg-white dark:bg-slate-800 p-4 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 mb-8 sticky top-20 z-10 transition-colors">
        <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Search className="h-5 w-5 text-slate-400 dark:text-slate-500" />
            </div>
            <input
                type="text"
                className="block w-full pl-10 pr-10 py-3 border border-slate-300 dark:border-slate-600 rounded-lg leading-5 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-brand-500 dark:focus:ring-sp-accent focus:border-brand-500 dark:focus:border-sp-accent transition-all shadow-sm"
                placeholder="Buscar IP, MAC o Nombre de Host (ej: 172.16.11.10 o e0:c2...)"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
                <button 
                    onClick={clearSearch}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                    <X className="h-5 w-5" />
                </button>
            )}
        </div>
      </div>

      {/* Search Results Area */}
      {searchTerm && (
          <div className="mb-12 animate-fade-in">
              <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-bold text-slate-800">Resultados de Búsqueda</h3>
                  <span className="text-sm font-medium px-3 py-1 bg-slate-200 rounded-full text-slate-700">
                      {searchResults.length} coincidencias
                  </span>
              </div>
              
              {searchResults.length > 0 ? (
                  <div className="bg-white dark:bg-slate-800 rounded-lg shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden transition-colors">
                      <div className="overflow-x-auto">
                          <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-700">
                              <thead className="bg-slate-50 dark:bg-slate-900/50">
                                  <tr>
                                      <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">Estado</th>
                                      <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">Segmento</th>
                                      <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">IP / Host</th>
                                      <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">Auditoría</th>
                                      <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">Detalle Completo</th>
                                  </tr>
                              </thead>
                              <tbody className="bg-white dark:bg-slate-800 divide-y divide-slate-200 dark:divide-slate-700 transition-colors">
                                  {searchResults.map((host, idx) => {
                                      const audit = auditData[host.ip];
                                      return (
                                          <tr key={idx} className={host.status === 'commented' ? 'bg-slate-50 opacity-80' : 'bg-white'}>
                                              <td className="px-6 py-4 whitespace-nowrap">
                                                  {host.status === 'active' ? (
                                                      <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-green-100 text-green-800">
                                                          Activo
                                                      </span>
                                                  ) : (
                                                      <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-slate-100 text-slate-500">
                                                          Comentado
                                                      </span>
                                                  )}
                                              </td>
                                              <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-700 font-medium">
                                                  {host.segmentName}
                                              </td>
                                              <td className="px-6 py-4 whitespace-nowrap">
                                                  <div className="text-sm font-bold text-slate-900">{host.ip}</div>
                                                  <div className="text-xs text-slate-500 mt-1">
                                                    <HostnameDisplay 
                                                        dhcpName={host.hostName} 
                                                        detectedName={audit?.ultimo_arp_detectado}
                                                        historicalNames={host.historicalNames}
                                                    />
                                                  </div>
                                                  <div className="text-xs font-mono text-slate-400 mt-0.5">{host.mac}</div>
                                              </td>
                                              <td className="px-6 py-4 whitespace-nowrap">
                                                  {audit ? (
                                                      <div className="flex flex-col">
                                                          {audit.estado === 'alta_probabilidad_abandono' ? (
                                                              <span className="flex items-center text-xs text-red-600 font-bold bg-red-50 px-2 py-1 rounded w-fit">
                                                                  <ShieldAlert className="w-3 h-3 mr-1" />
                                                                  Abandono? ({audit.dias_sin_responder}d)
                                                              </span>
                                                          ) : audit.estado === 'activo' ? (
                                                              <span className="flex items-center text-xs text-emerald-600 font-bold bg-emerald-50 px-2 py-1 rounded w-fit">
                                                                  <CheckCircle2 className="w-3 h-3 mr-1" />
                                                                  Online
                                                              </span>
                                                          ) : (
                                                              <span className="text-xs text-slate-400">Sin datos recientes</span>
                                                          )}
                                                      </div>
                                                  ) : (
                                                      <span className="text-xs text-slate-300">-</span>
                                                  )}
                                              </td>
                                              <td className="px-6 py-4 text-sm text-slate-500 font-mono break-all bg-slate-50/50">
                                                  {host.rawLine}
                                              </td>
                                          </tr>
                                      );
                                  })}
                              </tbody>
                          </table>
                      </div>
                  </div>
              ) : (
                  <div className="bg-white p-8 rounded-lg shadow-sm border border-slate-200 text-center text-slate-500">
                      <Search className="w-8 h-8 mx-auto mb-2 opacity-30" />
                      <p>No se encontraron resultados para "{searchTerm}"</p>
                  </div>
              )}
          </div>
      )}

      {/* Controls */}
      {data.segments.length > 0 && (
        <div className="flex justify-between items-center mb-4 px-1">
            <h3 className="text-slate-500 dark:text-slate-400 font-medium text-sm">Detalle por Segmento</h3>
            <div className="flex gap-2">
                <button
                    onClick={() => handleToggleAll(true)}
                    className="flex items-center px-3 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-brand-600 dark:hover:text-sp-accent transition-all shadow-sm"
                >
                    <ChevronsDown className="w-4 h-4 mr-1.5" />
                    Expandir Todo
                </button>
                <button
                    onClick={() => handleToggleAll(false)}
                    className="flex items-center px-3 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-brand-600 dark:hover:text-sp-accent transition-all shadow-sm"
                >
                    <ChevronsUp className="w-4 h-4 mr-1.5" />
                    Colapsar Todo
                </button>
            </div>
        </div>
      )}

      {/* Segments Grid */}
      <div className="grid grid-cols-1 gap-8">
        {data.segments.map((segment) => (
          <SegmentSection 
            key={segment.segmentId} 
            segment={segment} 
            isExpanded={expandedIds.includes(segment.segmentId)}
            onToggle={() => handleToggleSegment(segment.segmentId)}
            onIpClick={handleIpClick}
          />
        ))}
      </div>
      
      {data.segments.length === 0 && (
          <div className="text-center py-12 text-slate-400 dark:text-slate-500 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 border-dashed transition-colors">
              <Server className="w-12 h-12 mx-auto mb-4 opacity-50" />
              <p>No se encontraron segmentos de red válidos en el archivo.</p>
          </div>
      )}
    </div>
  );
};