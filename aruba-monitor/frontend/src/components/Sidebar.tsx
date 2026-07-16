import React from 'react';
import { LayoutDashboard, Printer, Network, Box, Globe } from 'lucide-react';

const Sidebar: React.FC = () => {
  const HOST = window.location.hostname;
  return (
    <aside className="w-[260px] h-screen bg-sidebar-bg flex flex-col shrink-0 overflow-hidden">
      <div className="p-8 border-b border-white/5">
        <div className="text-xl font-bold text-white">Su Presencia</div>
        <div className="text-[10px] font-bold text-accent uppercase tracking-widest mt-1">IT OPERATIONS</div>
      </div>

      <nav className="flex-grow p-4 space-y-2">
        <a href={`http://${HOST}:3000`} className="sidebar-link">
          <LayoutDashboard size={20} />
          <span>Control Hub</span>
        </a>
        <a href={`http://${HOST}:8000/printers`} className="sidebar-link">
          <Printer size={20} />
          <span>Impresoras</span>
        </a>
        <div className="ml-9 border-l border-white/10 pl-2">
            <a href={`http://${HOST}:8000/printers?tab=supplies`} className="sidebar-link py-2 text-[13px] opacity-70">
                <Box size={14} />
                <span>Insumos</span>
            </a>
        </div>
        <a href={`http://${HOST}:5173`} className="sidebar-link">
          <Network size={20} />
          <span>Analizador IP</span>
        </a>
        <a href={`http://${HOST}:8501`} className="sidebar-link">
          <Box size={20} />
          <span>StockIT Dashboard</span>
        </a>
        <a href={`http://${HOST}:3000/aruba`} className="sidebar-link active">
          <Globe size={20} />
          <span>Aruba Monitor</span>
        </a>
      </nav>

      <div className="p-6 border-t border-white/5 space-y-4">
        <div className="flex items-center justify-between px-2">
            <div className="flex items-center gap-2 text-slate-500">
                <Globe size={14} />
                <span className="text-[10px] font-bold uppercase tracking-wider">Rotación</span>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
                <input 
                    type="checkbox" 
                    className="sr-only peer"
                    checked={document.cookie.split('; ').find(row => row.startsWith('autoRotate='))?.split('=')[1] !== 'false'}
                    onChange={(e) => {
                        const val = e.target.checked ? 'true' : 'false';
                        document.cookie = `autoRotate=${val}; path=/; max-age=${30*24*60*60}`;
                        window.location.reload(); // Reload to apply to the running auto-rotate.js
                    }}
                />
                <div className="w-8 h-4 bg-white/10 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-slate-400 after:border-gray-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-amber-500 peer-checked:after:bg-slate-900"></div>
            </label>
        </div>
        <div className="text-[10px] text-slate-500 text-center uppercase tracking-widest">
          Soporte IT © 2026
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;
