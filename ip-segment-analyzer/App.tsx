import React, { useState, useEffect } from 'react';
import { FileUploader } from './components/FileUploader';
import { ResultsDashboard } from './components/ResultsDashboard';
import { parseConfFile } from './utils/parser';
import { ParseResult, SshCredentials, AuditRecord } from './types';
import { 
  ShieldCheck, 
  Activity, 
  LayoutDashboard, 
  Printer, 
  Network, 
  User, 
  ChevronRight,
  Package,
  Box,
  Camera,
  Globe
} from 'lucide-react';

const App: React.FC = () => {
  const [data, setData] = useState<ParseResult | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [rawContent, setRawContent] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [sshCredentials, setSshCredentials] = useState<SshCredentials | null>(null);

  // Background Scan State (SSE)
  const [serverScanProgress, setServerScanProgress] = useState<{ current: number; total: number } | null>(null);
  const [lastAuditUpdate, setLastAuditUpdate] = useState<AuditRecord | null>(null);

  // SSE Connection
  useEffect(() => {
    const eventSource = new EventSource('/api/events');

    eventSource.onopen = () => {
        console.log("SSE Connected");
    };

    eventSource.addEventListener('scan-start', (e: MessageEvent) => {
        const payload = JSON.parse(e.data);
        setServerScanProgress({ current: 0, total: payload.total });
    });

    eventSource.addEventListener('scan-progress', (e: MessageEvent) => {
        const payload = JSON.parse(e.data);
        setServerScanProgress({ current: payload.current, total: payload.total });
        if (payload.lastResult) {
            setLastAuditUpdate(payload.lastResult);
        }
    });

    eventSource.addEventListener('scan-complete', (e: MessageEvent) => {
        setServerScanProgress(null);
    });

    return () => {
        eventSource.close();
    };
  }, []);


  const handleFileLoaded = (content: string, name: string, metadata?: { fullPath: string; serverFileSize: number }, credentials?: SshCredentials) => {
    setLoading(true);
    setRawContent(content);
    
    if (credentials) {
      setSshCredentials(credentials);
    } else {
      setSshCredentials(null);
    }
    
    setTimeout(() => {
      const result = parseConfFile(content);
      setData(result);
      setFileName(name);
      setLoading(false);
    }, 600);
  };

  const handleReset = () => {
    setData(null);
    setFileName("");
    setRawContent("");
    setSshCredentials(null);
  };

  const handleRefreshData = async () => {
    if (!sshCredentials) {
      alert("No hay credenciales SSH guardadas.");
      return;
    }

    try {
      setLoading(true);
      const response = await fetch('/api/refresh-free-ips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: sshCredentials.username,
          password: sshCredentials.password,
          host: sshCredentials.host
        })
      });

      const json = await response.json();
      
      if (!response.ok) {
        throw new Error(json.error || "Error al actualizar datos");
      }

      if (json.success && json.parsedData) {
        setData(json.parsedData);
        setRawContent(json.rawContent);
      }

    } catch (error: any) {
      alert("Error al actualizar: " + error.message);
    } finally {
      setLoading(false);
    }
  };

  // --- Sub-Components for Layout ---
  const Sidebar = () => (
    <aside className="w-full md:w-[260px] bg-slate-900 md:h-screen flex flex-col flex-shrink-0 text-white shadow-2xl z-20">
      <div className="p-4 md:p-8 border-b border-white/5 text-center md:text-left">
        <div className="text-lg md:text-xl font-bold tracking-tight">Su Presencia</div>
        <div className="hidden md:block text-[10px] text-amber-400 font-bold uppercase tracking-widest mt-1">IT OPERATIONS</div>
      </div>
      <nav className="flex md:flex-col overflow-x-auto md:overflow-visible p-2 md:p-4 space-x-2 md:space-x-0 md:space-y-1 mt-0 md:mt-4 scrollbar-hide">
        <a href="http://10.10.5.189:3000" className="flex items-center gap-3 px-4 py-2 md:py-3 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-all text-xs md:text-sm font-medium whitespace-nowrap">
          <LayoutDashboard size={18} /> Control Hub
        </a>
        <a href="http://10.10.5.189:8000/printers" className="flex items-center gap-3 px-4 py-2 md:py-3 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-all text-xs md:text-sm font-medium whitespace-nowrap">
          <Printer size={18} /> Impresoras
        </a>
        <div className="ml-9 border-l border-white/10 pl-2">
            <a href="http://10.10.5.189:8000/printers?tab=supplies" className="flex items-center gap-3 py-2 text-slate-500 hover:text-white transition-all text-[11px] font-medium whitespace-nowrap">
                <Box size={14} /> Insumos
            </a>
        </div>
        <div className="flex items-center gap-3 px-4 py-2 md:py-3 text-amber-400 bg-amber-400/10 border border-amber-400/10 rounded-lg text-xs md:text-sm font-semibold whitespace-nowrap">
          <Network size={18} /> Analizador IP
        </div>
        <a href="http://10.10.5.189:8501" className="flex items-center gap-3 px-4 py-2 md:py-3 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-all text-xs md:text-sm font-medium whitespace-nowrap">
          <Box size={18} /> StockIT Dashboard
        </a>
        <a href="http://10.10.5.189:3000/aruba" className="flex items-center gap-3 px-4 py-2 md:py-3 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-all text-xs md:text-sm font-medium whitespace-nowrap">
          <Globe size={18} /> Aruba Monitor
        </a>
      </nav>
      <div className="hidden md:block p-6 border-t border-white/5 text-[10px] text-slate-500 text-center">
        SOPORTE IT © 2026
      </div>
    </aside>
  );

  const TopHeader = () => (
    <header className="h-auto md:h-[70px] bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex flex-col md:flex-row items-start md:items-center justify-between p-4 md:px-10 flex-shrink-0 sticky top-0 z-10 w-full gap-4 md:gap-0 transition-colors">
      <div className="flex flex-col">
          <h2 className="text-lg md:text-xl font-bold text-slate-800 dark:text-white">Analizador de Segmentos IP</h2>
          <p className="text-[9px] md:text-[10px] font-semibold text-slate-400 uppercase tracking-widest">
              Aplicación diseñada para <span className="text-slate-900 dark:text-sp-accent italic">El Lugar de Su Presencia</span>
          </p>
      </div>
      <div className="flex items-center gap-4 self-end md:self-auto">
           <span className="hidden md:inline text-xs font-bold text-slate-500 dark:text-slate-400 uppercase">ADMINISTRADOR IT</span>
           <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 flex items-center justify-center text-slate-400 dark:text-slate-300">
              <User size={16} />
           </div>
      </div>
    </header>
  );

  return (
    <div className="h-screen w-full flex bg-slate-50 dark:bg-slate-900 overflow-hidden font-['Outfit'] transition-colors">
      <Sidebar />
      <div className="flex-1 flex flex-col overflow-hidden">
        <TopHeader />
        
        <main className="flex-grow overflow-y-auto p-8 custom-scrollbar">
          {!data && !loading && (
              <div className="flex flex-col items-center justify-center min-h-[60vh]">
                  <div className="text-center mb-10 max-w-lg">
                      <div className="w-16 h-16 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-2xl flex items-center justify-center mx-auto mb-6 shadow-sm">
                          <Activity size={32} />
                      </div>
                      <h2 className="text-3xl font-bold text-slate-900 dark:text-white mb-4 tracking-tight">Analizar Red DHCP</h2>
                      <p className="text-slate-500 dark:text-slate-400 text-lg leading-relaxed">
                          Conéctate al servidor para descargar el archivo <code className="bg-slate-200 dark:bg-slate-800 px-2 py-0.5 rounded text-sm font-mono text-slate-700 dark:text-slate-300">dhcpd.conf</code> o cárgalo manualmente para analizar disponibilidad.
                      </p>
                  </div>
                  <div className="w-full max-w-xl">
                    <FileUploader onFileLoaded={handleFileLoaded} />
                  </div>
              </div>
          )}

          {loading && (
              <div className="flex flex-col items-center justify-center min-h-[60vh]">
                  <div className="w-12 h-12 border-4 border-slate-200 dark:border-slate-700 border-t-blue-600 rounded-full animate-spin mb-6"></div>
                  <p className="text-slate-500 dark:text-slate-400 font-bold uppercase tracking-widest text-xs">Procesando estructura de red...</p>
              </div>
          )}

          {data && !loading && (
              <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                <ResultsDashboard 
                    data={data} 
                    fileName={fileName} 
                    onReset={handleReset}
                    rawFileContent={rawContent}
                    onRefresh={sshCredentials ? handleRefreshData : undefined}
                    serverScanProgress={serverScanProgress}
                    lastAuditUpdate={lastAuditUpdate}
                />
              </div>
          )}
        </main>

        <footer className="bg-white dark:bg-slate-800 border-t border-slate-200 dark:border-slate-700 py-4 px-8 text-slate-400 dark:text-slate-500 text-[11px] font-medium text-center transition-colors">
            Procesa archivos localmente. Los datos de auditoría se sincronizan con el servidor central mediante SSE.
        </footer>
      </div>
    </div>
  );
};

export default App;