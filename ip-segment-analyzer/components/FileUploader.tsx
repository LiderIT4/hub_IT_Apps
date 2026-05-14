import React, { useRef, useState } from 'react';
import { Upload, FileText, AlertCircle, Terminal, HardDrive, Lock, User, Server } from 'lucide-react';
import { SshCredentials } from '../types';

interface FileUploaderProps {
  onFileLoaded: (content: string, fileName: string, metadata?: { fullPath: string; serverFileSize: number }, credentials?: SshCredentials) => void;
}

type UploadMode = 'ssh' | 'manual';

export const FileUploader: React.FC<FileUploaderProps> = ({ onFileLoaded }) => {
  const [mode, setMode] = useState<UploadMode>('ssh');
  
  // SSH State
  const [sshUser, setSshUser] = useState('');
  const [sshPass, setSshPass] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [sshError, setSshError] = useState<string | null>(null);

  // Manual Upload State
  const [dragActive, setDragActive] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // --- SSH LOGIC ---
  const handleSshConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setSshError(null);
    setIsConnecting(true);
    
    const targetHost = '10.10.1.26';

    try {
      const response = await fetch('/api/ssh', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          host: targetHost,
          username: sshUser,
          password: sshPass,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        // Show details if available for legacy errors
        const errorMsg = data.details 
            ? `${data.error} \n${data.details}` 
            : (data.error || 'Error desconocido en el servidor');
        throw new Error(errorMsg);
      }

      onFileLoaded(data.content, `dhcpd.conf (${targetHost})`, {
        fullPath: data.fullPath,
        serverFileSize: data.serverFileSize
      }, {
        username: sshUser,
        password: sshPass,
        host: targetHost
      });

    } catch (err: any) {
      console.error("SSH Error:", err);
      setSshError(err.message || "Error al conectar con el servidor.");
    } finally {
      setIsConnecting(false);
    }
  };

  // --- MANUAL UPLOAD LOGIC ---
  const handleFiles = (file: File) => {
    if (!file) return;
    
    if (file.size > 5 * 1024 * 1024) { 
      setFileError("El archivo es demasiado grande (max 5MB).");
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result;
      if (typeof text === 'string') {
        setFileError(null);
        onFileLoaded(text, file.name);
      }
    };
    reader.onerror = () => setFileError("Error al leer el archivo.");
    reader.readAsText(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFiles(e.dataTransfer.files[0]);
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (e.target.files && e.target.files[0]) {
      handleFiles(e.target.files[0]);
    }
  };

  const loadDemo = () => {
    const demoContent = `
#### ->> DEMO SEGMENT ####
subnet 192.168.1.0 netmask 255.255.255.0 {
  # Esta IP está ocupada (activa)
  host PC_01 { hardware ethernet 00:00:00:00:00:01; fixed-address 192.168.1.10; }
  
  # Esta IP está libre (comentada)
  # host PC_02 { hardware ethernet 00:00:00:00:00:02; fixed-address 192.168.1.11; }
}
    `;
    onFileLoaded(demoContent, "demo_manual.conf");
  };

  return (
    <div className="w-full max-w-2xl mx-auto mb-8 bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden transition-colors">
      
      {/* TABS */}
      <div className="flex border-b border-slate-200 dark:border-slate-700">
        <button
          onClick={() => setMode('ssh')}
          className={`flex-1 py-4 text-sm font-medium flex items-center justify-center transition-colors
            ${mode === 'ssh' ? 'bg-white dark:bg-slate-800 text-brand-600 dark:text-sp-accent border-b-2 border-brand-500' : 'bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'}
          `}
        >
          <Terminal className="w-4 h-4 mr-2" />
          Conexión SSH Real
        </button>
        <button
          onClick={() => setMode('manual')}
          className={`flex-1 py-4 text-sm font-medium flex items-center justify-center transition-colors
            ${mode === 'manual' ? 'bg-white dark:bg-slate-800 text-brand-600 dark:text-sp-accent border-b-2 border-brand-500' : 'bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'}
          `}
        >
          <HardDrive className="w-4 h-4 mr-2" />
          Cargar Manualmente
        </button>
      </div>

      {/* CONTENT AREA */}
      <div className="p-6 min-h-[300px] flex flex-col justify-center">
        
        {/* --- MODE: SSH --- */}
        {mode === 'ssh' && (
          <form onSubmit={handleSshConnect} className="w-full max-w-md mx-auto space-y-4 animate-fade-in">
            <div className="bg-slate-50 dark:bg-slate-900/30 p-4 rounded-lg border border-slate-200 dark:border-slate-700 mb-6 transition-colors">
              <h3 className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-3">Configuración del Servidor</h3>
              
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center text-sm text-slate-600 dark:text-slate-300">
                  <Server className="w-4 h-4 mr-2 text-slate-400 dark:text-slate-500" />
                  <span className="font-mono">10.10.1.26</span>
                </div>
                <span className="text-xs bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-400 px-2 py-0.5 rounded transition-colors">Port 22</span>
              </div>
              
              <div className="flex items-center text-sm text-slate-600 dark:text-slate-300">
                <FileText className="w-4 h-4 mr-2 text-slate-400 dark:text-slate-500" />
                <span className="font-mono">/etc/dhcp/dhcpd.conf</span>
              </div>
              <div className="mt-2 text-xs text-brand-600 dark:text-sp-accent flex items-center bg-brand-50 dark:bg-amber-900/10 p-2 rounded transition-colors">
                 <AlertCircle className="w-3 h-3 mr-1" />
                 Conexión Real (Soporte Legacy)
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Usuario SSH</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <User className="h-5 w-5 text-slate-400" />
                  </div>
                  <input
                    type="text"
                    required
                    value={sshUser}
                    onChange={(e) => setSshUser(e.target.value)}
                    className="block w-full pl-10 pr-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-brand-500 focus:border-brand-500 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-white placeholder-slate-400 transition-colors"
                    placeholder="usuario"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Contraseña</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Lock className="h-5 w-5 text-slate-400" />
                  </div>
                  <input
                    type="password"
                    required
                    value={sshPass}
                    onChange={(e) => setSshPass(e.target.value)}
                    className="block w-full pl-10 pr-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-brand-500 focus:border-brand-500 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-white placeholder-slate-400 transition-colors"
                    placeholder="contraseña"
                  />
                </div>
              </div>
            </div>

            {sshError && (
              <div className="p-3 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 rounded-lg text-sm flex items-start transition-colors">
                <AlertCircle className="w-4 h-4 mr-2 mt-0.5 flex-shrink-0" />
                <span className="whitespace-pre-line">{sshError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isConnecting}
              className={`w-full flex justify-center py-2.5 px-4 border border-transparent rounded-lg shadow-sm text-sm font-bold text-white 
                ${isConnecting ? 'bg-slate-400 cursor-not-allowed' : 'bg-slate-900 dark:bg-sp-accent dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-amber-400'}
                transition-all mt-4
              `}
            >
              {isConnecting ? (
                <>
                  <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  Conectando...
                </>
              ) : (
                'Conectar y Descargar'
              )}
            </button>
          </form>
        )}

        {/* --- MODE: MANUAL --- */}
        {mode === 'manual' && (
          <div className="animate-fade-in">
             <div 
              className={`relative flex flex-col items-center justify-center w-full h-64 border-2 border-dashed rounded-xl transition-all duration-300 ease-in-out
                ${dragActive ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/10' : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/20 hover:bg-slate-100 dark:hover:bg-slate-800/30'}
              `}
              onDragEnter={handleDrag} 
              onDragLeave={handleDrag} 
              onDragOver={handleDrag} 
              onDrop={handleDrop}
            >
              <div className="flex flex-col items-center justify-center pt-5 pb-6 text-center px-4">
                <Upload className={`w-12 h-12 mb-4 ${dragActive ? 'text-brand-500' : 'text-slate-400'}`} />
                <p className="mb-2 text-sm text-slate-500 dark:text-slate-400 font-medium">
                  <span className="font-semibold text-brand-600 dark:text-sp-accent">Haz clic para subir</span> o arrastra tu archivo
                </p>
                <p className="text-xs text-slate-400">Soporta archivos .conf, .txt</p>
              </div>
              <input 
                ref={fileInputRef}
                type="file" 
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                onChange={handleChange}
                accept=".conf,.txt,.cfg" 
              />
            </div>

            {fileError && (
              <div className="mt-4 p-3 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 rounded-lg flex items-center text-sm transition-colors">
                  <AlertCircle className="w-4 h-4 mr-2" />
                  {fileError}
              </div>
            )}

            <div className="flex justify-center mt-6">
              <button 
                  onClick={loadDemo}
                  className="text-sm text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-sp-accent underline decoration-dotted transition-colors flex items-center"
              >
                  <FileText className="w-4 h-4 mr-1" />
                  Cargar archivo de ejemplo
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};