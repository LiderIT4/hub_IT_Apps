import React, { useState, useEffect } from 'react';
import { X, Copy, Check, AlertCircle, Wand2 } from 'lucide-react';

interface DhcpEntryGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  ipAddress: string;
}

export const DhcpEntryGeneratorModal: React.FC<DhcpEntryGeneratorModalProps> = ({ isOpen, onClose, ipAddress }) => {
  const [hostname, setHostname] = useState('');
  const [macAddress, setMacAddress] = useState('');
  const [generatedEntry, setGeneratedEntry] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Reset state when opening a new IP
  useEffect(() => {
    if (isOpen) {
      setHostname('');
      setMacAddress('');
      setGeneratedEntry('');
      setError(null);
      setCopied(false);
    }
  }, [isOpen, ipAddress]);

  if (!isOpen) return null;

  const normalizeHostname = (input: string) => {
    // 1. Remove accents/diacritics
    let normalized = input.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    // 2. Replace spaces with underscores
    normalized = normalized.replace(/\s+/g, '_');
    // 3. Remove non-alphanumeric characters (except underscore)
    normalized = normalized.replace(/[^a-zA-Z0-9_]/g, '');
    
    return normalized;
  };

  const normalizeMac = (input: string) => {
    // Remove all non-hex characters
    const clean = input.replace(/[^0-9a-fA-F]/g, '').toLowerCase();
    
    if (clean.length !== 12) {
      return null;
    }

    // Format as xx:xx:xx:xx:xx:xx
    return clean.match(/.{1,2}/g)?.join(':') || null;
  };

  const handleHostnameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Allow typing, but we will sanitize on generate or show visual cues
    // For better UX, let's sanitize as they type but allow them to see the transformation
    const val = e.target.value;
    setHostname(val);
  };

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCopied(false);

    const safeHost = normalizeHostname(hostname);
    if (!safeHost) {
      setError("El nombre del host es inválido o está vacío.");
      return;
    }

    const safeMac = normalizeMac(macAddress);
    if (!safeMac) {
      setError("La dirección MAC debe tener 12 caracteres hexadecimales (ej: 00:1A:2B:3C:4D:5E).");
      return;
    }

    // Generate output
    // Format: host [nombre] { hardware ethernet [mac]; fixed-address [ip]; }
    const entry = `host ${safeHost} { hardware ethernet ${safeMac}; fixed-address ${ipAddress}; }`;
    setGeneratedEntry(entry);
    
    // Update inputs to show the normalized versions to the user
    setHostname(safeHost);
    setMacAddress(safeMac);
  };

  const handleCopy = () => {
    if (generatedEntry) {
      navigator.clipboard.writeText(generatedEntry);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in transition-all">
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200 dark:border-slate-700 transition-colors">
        
        {/* Header */}
        <div className="bg-slate-50 dark:bg-slate-900/50 px-6 py-4 border-b border-slate-200 dark:border-slate-700 flex justify-between items-center transition-colors">
          <div>
            <h3 className="text-lg font-bold text-slate-800 dark:text-white">Generar Reserva DHCP</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">IP Seleccionada: <span className="font-mono font-bold text-brand-600 dark:text-sp-accent bg-brand-50 dark:bg-amber-900/10 px-2 py-0.5 rounded transition-colors">{ipAddress}</span></p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors">
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6">
          <form onSubmit={handleGenerate} className="space-y-4">
            
            {/* Hostname Input */}
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Nombre del Host</label>
              <input
                type="text"
                value={hostname}
                onChange={handleHostnameChange}
                placeholder="Ej: Portátil Juan Pérez"
                className="w-full px-4 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 dark:focus:ring-sp-accent focus:border-brand-500 dark:focus:border-sp-accent transition-all outline-none"
                autoFocus
              />
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">Se normalizará automáticamente (sin espacios, sin acentos).</p>
            </div>

            {/* MAC Input */}
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Dirección MAC</label>
              <input
                type="text"
                value={macAddress}
                onChange={(e) => setMacAddress(e.target.value)}
                placeholder="Ej: 00-1A-2B-3C-4D-5E o 001A2B3C4D5E"
                className="w-full px-4 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 dark:focus:ring-sp-accent focus:border-brand-500 dark:focus:border-sp-accent transition-all outline-none font-mono"
              />
            </div>

            {error && (
              <div className="p-3 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 rounded-lg text-sm flex items-start border border-red-100 dark:border-red-900/30 transition-colors">
                <AlertCircle className="w-4 h-4 mr-2 mt-0.5 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              className="w-full flex justify-center items-center py-2.5 px-4 bg-slate-900 dark:bg-sp-accent text-white dark:text-slate-900 rounded-lg font-bold hover:bg-slate-800 dark:hover:bg-amber-400 transition-all shadow-sm"
            >
              <Wand2 className="w-4 h-4 mr-2" />
              Generar Configuración
            </button>
          </form>

          {/* Result Area */}
          {generatedEntry && (
            <div className="mt-6 animate-fade-in-up">
              <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">Resultado Generado</label>
              <div className="relative group">
                <div className="bg-slate-900 dark:bg-slate-950 text-slate-300 dark:text-slate-400 p-4 rounded-lg font-mono text-sm break-all border border-slate-800 dark:border-slate-900 shadow-inner transition-colors">
                  {generatedEntry}
                </div>
                <button
                  onClick={handleCopy}
                  className="absolute top-2 right-2 p-2 bg-white/10 hover:bg-white/20 text-white rounded transition-colors backdrop-blur-sm"
                  title="Copiar al portapapeles"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-center text-xs text-slate-400 dark:text-slate-500 mt-2">Copia este texto y pégalo en tu archivo de configuración.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};