import React, { useState, useEffect, useMemo } from 'react';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import { 
  fetchWanStatus, 
  subscribeToWanUpdates, 
  getThemeFromUrl,
  fetchSettings,
  saveSettings
} from './services/ArubaService';
import type { WanSite } from './services/ArubaService';
import { 
  Globe, 
  AlertTriangle, 
  ZapOff, 
  Clock, 
  RefreshCw,
  ArrowUpRight,
  Eye,
  EyeOff,
  Edit2,
  ArrowDown,
  ArrowUp
} from 'lucide-react';

const App: React.FC = () => {

  const formatBps = (bps?: number) => {
    if (!bps || bps === 0) return '0 bps';
    if (bps >= 1000000) return `${(bps / 1000000).toFixed(2)} Mbps`;
    if (bps >= 1000) return `${(bps / 1000).toFixed(1)} Kbps`;
    return `${bps} bps`;
  };

  const formatDuration = (ms: number) => {
    if (!ms || isNaN(ms) || ms < 0) return 'N/A';
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 0) return `${days}d ${hours % 24}h`;
    if (hours > 0) return `${hours}h ${minutes % 60}m`;
    if (minutes > 0) return `${minutes}m`;
    return 'Hace un momento';
  };

  const [sites, setSites] = useState<WanSite[]>([]);
  const [theme, setTheme] = useState(getThemeFromUrl());
  const [hiddenInterfaces, setHiddenInterfaces] = useState<Record<string, string[]>>({});
  const [customNames, setCustomNames] = useState<Record<string, Record<string, string>>>({});
  const [monitoredInterfaces, setMonitoredInterfaces] = useState<Record<string, string[]>>({});
  const [expandedSites, setExpandedSites] = useState<string[]>([]);
  const [isInitialLoad, setIsInitialLoad] = useState(true);

  useEffect(() => {
    fetchSettings().then(settings => {
      if (settings.hiddenInterfaces) setHiddenInterfaces(settings.hiddenInterfaces);
      if (settings.customNames) setCustomNames(settings.customNames);
      if (settings.monitoredInterfaces) setMonitoredInterfaces(settings.monitoredInterfaces);
      setIsInitialLoad(false);
    }).catch(err => {
      console.error('Error fetching settings', err);
      setIsInitialLoad(false);
    });
  }, []);

  useEffect(() => {
    if (!isInitialLoad) {
      saveSettings({ hiddenInterfaces, customNames, monitoredInterfaces }).catch(err => {
        console.error('Error saving settings', err);
      });
    }
  }, [hiddenInterfaces, customNames, monitoredInterfaces, isInitialLoad]);

  const toggleInterfaceVisibility = (siteId: string, ifName: string) => {
    setHiddenInterfaces(prev => {
      const siteHidden = prev[siteId] || [];
      if (siteHidden.includes(ifName)) {
        return { ...prev, [siteId]: siteHidden.filter(name => name !== ifName) };
      } else {
        return { ...prev, [siteId]: [...siteHidden, ifName] };
      }
    });
  };

  const setCustomName = (siteId: string, ifName: string, name: string) => {
    setCustomNames(prev => ({
      ...prev,
      [siteId]: {
        ...(prev[siteId] || {}),
        [ifName]: name
      }
    }));
  };

  const toggleMonitored = (siteId: string, ifName: string) => {
    setMonitoredInterfaces(prev => {
      const monitored = prev[siteId] || [];
      if (monitored.includes(ifName)) {
        return { ...prev, [siteId]: monitored.filter(n => n !== ifName) };
      } else {
        return { ...prev, [siteId]: [...monitored, ifName] };
      }
    });
  };

  const toggleExpand = (siteId: string) => {
    setExpandedSites(prev => 
      prev.includes(siteId) ? prev.filter(id => id !== siteId) : [...prev, siteId]
    );
  };

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    fetchWanStatus().then(data => setSites(data));
    const unsubscribe = subscribeToWanUpdates((updatedData) => setSites(updatedData));
    return () => unsubscribe();
  }, []);

  const toggleTheme = () => setTheme(prev => prev === 'light' ? 'dark' : 'light');

  const parseSpeed = (speedStr: string) => {
    if (!speedStr) return 0;
    const match = speedStr.match(/(\d+)/);
    if (!match) return 0;
    const val = parseInt(match[1]);
    const lower = speedStr.toLowerCase();
    if (lower.includes('gb')) return val * 1000000000;
    if (lower.includes('mb')) return val * 1000000;
    if (lower.includes('kb')) return val * 1000;
    return val;
  };

  const getUsageClass = (pct: number) => {
    if (pct > 85) return 'usage-high';
    if (pct > 60) return 'usage-med';
    return 'usage-low';
  };

  const processedSites = useMemo(() => {
    return sites.map((site: WanSite) => {
      const monitoredList = monitoredInterfaces[site.id] || [];
      const interfaces = site.interfaces || [];
      
      // If no monitored interfaces selected, use all non-hidden interfaces
      const toCheck = monitoredList.length > 0 
        ? interfaces.filter(iface => monitoredList.includes(iface.name))
        : interfaces.filter(iface => !(hiddenInterfaces[site.id] || []).includes(iface.name));

      const totalMonitored = toCheck.length;
      const activeMonitored = toCheck.filter(iface => iface.oper).length;
      
      let status: 'Operativo' | 'Con enlaces caídos' | 'Caído' = 'Caído';
      if (totalMonitored > 0) {
        if (activeMonitored === totalMonitored) status = 'Operativo';
        else if (activeMonitored > 0) status = 'Con enlaces caídos';
        else status = 'Caído';
      } else {
        // Fallback for sites with no interfaces or fetch errors
        status = 'Caído';
      }

      return {
        ...site,
        status,
        activeWanCount: activeMonitored,
        totalWanCount: totalMonitored
      };
    });
  }, [sites, monitoredInterfaces, hiddenInterfaces]);

  const activeSites = processedSites.filter((s: any) => s.status === 'Operativo').length;
  const alertSites = processedSites.filter((s: any) => s.status === 'Con enlaces caídos').length;
  const downSites = processedSites.filter((s: any) => s.status === 'Caído').length;

  return (
    <div className="flex h-screen overflow-hidden screen-protect" style={{ backgroundColor: 'var(--bg-main)', color: 'var(--text-main)' }}>
      <Sidebar />
      
      <main className="flex-grow flex flex-col min-w-0">
        <Header theme={theme} toggleTheme={toggleTheme} />
        
        <div className="flex-grow p-8 overflow-y-auto transition-colors duration-300">
          <div className="mb-8">
            <h1 className="text-3xl font-bold">Aruba WAN Monitor</h1>
            <p className="mt-1">Estado de conectividad y enlaces WAN en tiempo real.</p>
          </div>

          {/* Stats Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
            <div className="card-premium flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center">
                <Globe size={24} />
              </div>
              <div>
                <div className="text-2xl font-bold">{sites.length}</div>
                <div className="text-xs font-bold uppercase" style={{ color: 'var(--text-muted)' }}>Sedes Totales</div>
              </div>
            </div>

            <div className="card-premium flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                <RefreshCw size={24} />
              </div>
              <div>
                <div className="text-2xl font-bold">{activeSites}</div>
                <div className="text-xs font-bold uppercase" style={{ color: 'var(--text-muted)' }}>Operativas</div>
              </div>
            </div>

            <div className="card-premium flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center">
                <AlertTriangle size={24} />
              </div>
              <div>
                <div className="text-2xl font-bold">{alertSites}</div>
                <div className="text-xs font-bold uppercase" style={{ color: 'var(--text-muted)' }}>Con enlaces caídos</div>
              </div>
            </div>

            <div className="card-premium flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center">
                <ZapOff size={24} />
              </div>
              <div>
                <div className="text-2xl font-bold">{downSites}</div>
                <div className="text-xs font-bold uppercase" style={{ color: 'var(--text-muted)' }}>Caídas</div>
              </div>
            </div>
          </div>

          {/* Main Table */}
          <div className="card-premium overflow-hidden">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-bold">Estado de Enlaces</h2>
              <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                <Clock size={14} /> Actualizado: {new Date().toLocaleTimeString()}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider border-b" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                    <th className="pb-4 font-bold">Sede / Ubicación</th>
                    <th className="pb-4 font-bold">Estado</th>
                    <th className="pb-4 font-bold">Modelo / ISP</th>
                    <th className="pb-4 font-bold">Enlaces WAN</th>
                    <th className="pb-4 font-bold">Última Act.</th>
                    <th className="pb-4"></th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border)' }}>
                  {processedSites.map((site: any) => {
                    const isExpanded = expandedSites.includes(site.id);
                    return (
                      <React.Fragment key={site.id}>
                        <tr 
                          className="group transition-all cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50" 
                          onClick={() => toggleExpand(site.id)}
                        >
                          <td className="py-4">
                            <div className="flex items-center gap-3">
                              <div className={`p-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 transition-transform ${isExpanded ? 'rotate-0' : '-rotate-90'}`}>
                                <ArrowDown size={12} />
                              </div>
                              <div>
                                <div className="font-bold">{site.name}</div>
                                <div className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>ID: {site.id}</div>
                              </div>
                            </div>
                          </td>
                          <td className="py-4">
                            <div className="flex flex-col gap-1">
                              <span className={`badge w-fit ${site.status === 'Operativo' ? 'badge-success' : site.status === 'Con enlaces caídos' ? 'badge-warning' : 'badge-danger'}`}>
                                {site.status}
                              </span>
                              {site.lastStateChange && (
                                <span className="text-[10px] text-slate-500 font-mono flex items-center gap-1">
                                  <Clock size={10} /> {formatDuration(Date.now() - new Date(site.lastStateChange).getTime())}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-4 text-sm font-bold">{site.isp}</td>
                          <td className="py-4">
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center gap-2">
                                <div className="text-sm font-bold font-mono">
                                  {site.activeWanCount} / {site.totalWanCount}
                                </div>
                                <div className="flex gap-1">
                                  {(site.interfaces || [])
                                    .filter((iface: any) => monitoredInterfaces[site.id]?.includes(iface.name) || (monitoredInterfaces[site.id]?.length === 0 || !monitoredInterfaces[site.id]))
                                    .filter((iface: any) => !(hiddenInterfaces[site.id] || []).includes(iface.name))
                                    .map((iface: any, i: number) => (
                                    <div key={i} className={`w-1.5 h-3 rounded-full ${iface.oper ? 'bg-emerald-500' : 'bg-rose-500'}`}></div>
                                  ))}
                                </div>
                              </div>
                              <div className="text-[10px] font-bold" style={{ color: 'var(--text-muted)' }}>
                                Disp: {site.totalWanCount > 0 ? Math.round((site.activeWanCount / site.totalWanCount) * 100) : (site.status === 'Operativo' ? 100 : 0)}%
                              </div>
                            </div>
                          </td>
                          <td className="py-4 text-sm font-mono">{new Date(site.lastUpdate).toLocaleTimeString()}</td>
                          <td className="py-4 text-right">
                            <button className="p-2 transition-colors" style={{ color: 'var(--text-muted)' }}>
                              <ArrowUpRight size={18} />
                            </button>
                          </td>
                        </tr>
                        {/* Interfaces Detail Row */}
                        {isExpanded && site.interfaces && site.interfaces.length > 0 && (
                          <tr className="border-b" style={{ backgroundColor: 'var(--bg-main)', borderColor: 'var(--border)' }}>
                            <td colSpan={6} className="px-6 py-4 animate-in fade-in slide-in-from-top-2 duration-200">
                              <div className="flex flex-col gap-4">
                                {/* Operational Summary Card */}
                                <div className="p-4 rounded-xl border flex flex-col md:flex-row md:items-center justify-between gap-4 mb-2 shadow-sm" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}>
                                  <div className="flex items-center gap-6">
                                    <div>
                                      <span className="text-[10px] uppercase font-bold block mb-1" style={{ color: 'var(--text-muted)' }}>Interfaces Monitorizadas</span>
                                      <div className="text-sm font-bold font-mono">{site.activeWanCount} / {site.totalWanCount} activas</div>
                                    </div>
                                    <div className="w-px h-8 bg-slate-200 dark:bg-slate-800 hidden md:block"></div>
                                    <div>
                                      <span className="text-[10px] uppercase font-bold block mb-1" style={{ color: 'var(--text-muted)' }}>Disponibilidad</span>
                                      <div className="text-sm font-black font-mono text-amber-500">
                                        {site.totalWanCount > 0 ? Math.round((site.activeWanCount / site.totalWanCount) * 100) : (site.status === 'Operativo' ? 100 : 0)}%
                                      </div>
                                    </div>
                                  </div>
                                  
                                  <div className="flex flex-wrap gap-4 text-xs font-bold">
                                    <div className="flex items-center gap-1.5 bg-emerald-500/10 text-emerald-500 px-2.5 py-1 rounded-lg">
                                      <span>Interfaces activas:</span>
                                      <span className="font-normal font-mono text-[11px]">
                                        {(site.interfaces || [])
                                          .filter((iface: any) => monitoredInterfaces[site.id]?.includes(iface.name) || (monitoredInterfaces[site.id]?.length === 0 || !monitoredInterfaces[site.id]))
                                          .filter((iface: any) => !(hiddenInterfaces[site.id] || []).includes(iface.name))
                                          .filter((iface: any) => iface.oper)
                                          .map((iface: any) => `✔ ${(customNames[site.id] || {})[iface.name] || iface.name}`)
                                          .join(', ') || 'Ninguna'}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 bg-rose-500/10 text-rose-500 px-2.5 py-1 rounded-lg">
                                      <span>Interfaces caídas:</span>
                                      <span className="font-normal font-mono text-[11px]">
                                        {(site.interfaces || [])
                                          .filter((iface: any) => monitoredInterfaces[site.id]?.includes(iface.name) || (monitoredInterfaces[site.id]?.length === 0 || !monitoredInterfaces[site.id]))
                                          .filter((iface: any) => !(hiddenInterfaces[site.id] || []).includes(iface.name))
                                          .filter((iface: any) => !iface.oper)
                                          .map((iface: any) => `✖ ${(customNames[site.id] || {})[iface.name] || iface.name}`)
                                          .join(', ') || 'Ninguna'}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex flex-wrap gap-4">
                                    {site.interfaces
                                     .filter((iface: any) => !(hiddenInterfaces[site.id] || []).includes(iface.name))
                                     .map((iface: any, idx: number) => {
                                       const speedBps = parseSpeed(iface.speed);
                                      const usagePct = speedBps > 0 ? Math.min(100, ((iface.inBps || 0) / speedBps) * 100) : 0;
                                      const usageClass = getUsageClass(usagePct);
                                      return (
                                        <div key={idx} className="flex flex-col p-4 rounded-xl border min-w-[240px] shadow-sm relative group/card transition-all" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}>
                                          <div className="flex items-center justify-between mb-3">
                                              <div className="flex items-center gap-2" title="Incluir en cálculo de salud">
                                                <input 
                                                  type="checkbox" 
                                                  id={`mon-${site.id}-${iface.name}`}
                                                  checked={(monitoredInterfaces[site.id] || []).includes(iface.name)}
                                                  onChange={(e) => { e.stopPropagation(); toggleMonitored(site.id, iface.name); }}
                                                  className="w-4 h-4 cursor-pointer rounded border-slate-500 bg-white/10 text-amber-500 focus:ring-amber-500/20 transition-all hover:border-amber-500"
                                                />
                                                <div className={`w-2 h-2 rounded-full ${!iface.admin ? 'bg-slate-600' : iface.oper ? 'bg-emerald-500 shadow-[0_0_8px_rgba(34,197,94,0.4)]' : 'bg-rose-500 shadow-[0_0_8px_rgba(239,68,68,0.4)]'}`}></div>
                                                <label 
                                                  htmlFor={`mon-${site.id}-${iface.name}`} 
                                                  onClick={(e) => e.stopPropagation()}
                                                  className="text-xs font-bold uppercase font-mono cursor-pointer hover:text-amber-500 transition-colors"
                                                >
                                                  {iface.name}
                                                </label>
                                              </div>
                                            <div className="flex items-center gap-2">
                                              <button onClick={(e) => { e.stopPropagation(); toggleInterfaceVisibility(site.id, iface.name); }} className="opacity-100 lg:opacity-0 group-hover/card:opacity-100 transition-opacity p-1 text-slate-500 hover:text-rose-500"><EyeOff size={14} /></button>
                                              <span className="text-[10px] font-bold text-slate-500 bg-slate-100 dark:bg-slate-800/50 px-1.5 py-0.5 rounded">{iface.label}</span>
                                            </div>
                                          </div>
                                          <div className="mb-4 px-2 py-1.5 rounded-lg border flex items-center gap-2" style={{ backgroundColor: 'var(--bg-main)', borderColor: 'var(--border)' }}>
                                            <Edit2 size={10} className="text-slate-500 shrink-0" />
                                            <input 
                                              type="text"
                                              value={(customNames[site.id] || {})[iface.name] || ''}
                                              onClick={(e) => e.stopPropagation()}
                                              onChange={(e) => setCustomName(site.id, iface.name, e.target.value)}
                                              placeholder="Alias de enlace..."
                                              className="text-[11px] bg-transparent border-none focus:ring-0 outline-none w-full font-bold placeholder:text-slate-500"
                                              style={{ color: 'var(--text-main)' }}
                                            />
                                          </div>
                                          <div className="space-y-3">
                                            <div className="flex justify-between items-center">
                                              <span className="text-[10px] uppercase font-bold" style={{ color: 'var(--text-muted)' }}>Public IP</span>
                                              <span className="text-xs font-mono font-bold">{iface.publicIp}</span>
                                            </div>
                                            <div className="grid grid-cols-2 gap-2 py-2 rounded-lg px-2" style={{ backgroundColor: 'var(--bg-main)', border: '1px solid var(--border)' }}>
                                              <div className="flex items-center gap-1.5">
                                                <ArrowDown size={10} className="text-emerald-500" />
                                                <div className="flex flex-col">
                                                  <span className="text-[8px] uppercase leading-none" style={{ color: 'var(--text-muted)' }}>Down</span>
                                                  <span className="text-[10px] font-bold font-mono text-emerald-400">{formatBps(iface.inBps)}</span>
                                                </div>
                                              </div>
                                              <div className="flex items-center gap-1.5">
                                                <ArrowUp size={10} className="text-blue-500" />
                                                <div className="flex flex-col">
                                                  <span className="text-[8px] uppercase leading-none" style={{ color: 'var(--text-muted)' }}>Up</span>
                                                  <span className="text-[10px] font-bold font-mono text-blue-400">{formatBps(iface.outBps)}</span>
                                                </div>
                                              </div>
                                            </div>
                                            <div className="pt-1">
                                              <div className="flex justify-between items-center mb-1.5">
                                                <span className="text-[8px] uppercase font-bold" style={{ color: 'var(--text-muted)' }}>Utilización</span>
                                                <span className={`text-[9px] font-bold font-mono ${usagePct > 85 ? 'text-rose-500' : ''}`}>{usagePct.toFixed(1)}%</span>
                                              </div>
                                              <div className="progress-container"><div className={`progress-bar ${usageClass}`} style={{ width: `${usagePct}%` }} /></div>
                                            </div>
                                            <div className="flex justify-between items-center">
                                              <span className="text-[10px] uppercase font-bold" style={{ color: 'var(--text-muted)' }}>Speed</span>
                                              <span className="text-xs font-mono">{iface.speed}</span>
                                            </div>
                                            <div className="pt-2 border-t flex justify-between items-center" style={{ borderColor: 'var(--border)' }}>
                                              <span className="text-[10px] uppercase font-bold" style={{ color: 'var(--text-muted)' }}>Status</span>
                                              <span className={`text-[10px] font-black uppercase ${!iface.admin ? 'text-slate-600' : iface.oper ? 'text-emerald-500' : 'text-rose-500'}`}>
                                                {!iface.admin ? 'Admin Down' : iface.oper ? 'Active' : 'Inactive'}
                                              </span>
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    })}
                                </div>
                                {hiddenInterfaces[site.id] && hiddenInterfaces[site.id].length > 0 && (
                                  <div className="mt-2 pt-2 border-t flex items-center gap-3" style={{ borderColor: 'var(--border)' }}>
                                    <span className="text-[10px] font-bold text-slate-500 uppercase">Ocultas:</span>
                                    <div className="flex flex-wrap gap-2">
                                      {hiddenInterfaces[site.id].map(ifName => (
                                        <button key={ifName} onClick={(e) => { e.stopPropagation(); toggleInterfaceVisibility(site.id, ifName); }} className="flex items-center gap-1.5 px-2 py-1 rounded-md text-[10px] font-bold hover:bg-emerald-500/10 hover:text-emerald-500 transition-colors" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                                          <Eye size={12} /><span>{ifName}</span>
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default App;
