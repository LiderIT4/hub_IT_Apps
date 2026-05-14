import React from 'react';
import { Moon, Sun, User } from 'lucide-react';

interface HeaderProps {
  theme: string;
  toggleTheme: () => void;
}

const Header: React.FC<HeaderProps> = ({ theme, toggleTheme }) => {
  return (
    <header className="h-[70px] border-b flex items-center justify-between px-8 transition-colors duration-300" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}>
      <div className="text-sm font-semibold" style={{ color: 'var(--text-muted)' }}>
        Panel Central | <span style={{ color: 'var(--text-main)' }}>Aruba WAN Monitor</span>
      </div>

      <div className="flex items-center gap-6">
        <button 
          onClick={toggleTheme}
          className="p-2 rounded-full border transition-all"
          style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
        >
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="text-xs font-bold" style={{ color: 'var(--text-main)' }}>Admin IT</div>
            <div className="text-[10px] text-emerald-500 font-bold uppercase">Conectado</div>
          </div>
          <div className="w-9 h-9 rounded-full flex items-center justify-center" style={{ backgroundColor: 'var(--bg-main)', border: '1px solid var(--border)', color: 'var(--text-main)' }}>
            <User size={20} />
          </div>
        </div>
      </div>
    </header>
  );
};

export default Header;
