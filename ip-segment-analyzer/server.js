import express from 'express';
import { Client } from 'ssh2';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import util from 'util';
import cron from 'node-cron';
import sqlite3 from 'sqlite3';
import pg from 'pg';
import https from 'https';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.local' });

const execPromise = util.promisify(exec);

const app = express();
app.use(cors());
app.use(express.json());

// Serve static files from Vite build
const __dirname = path.resolve();
app.use(express.static(path.join(__dirname, 'dist')));

// --- SSE CLIENTS MANAGEMENT ---
let sseClients = [];

function sendSseEventToAll(type, data) {
  sseClients.forEach(client => {
    client.res.write(`event: ${type}\n`);
    client.res.write(`data: ${JSON.stringify(data)}\n\n`);
  });
}

app.get('/api/events', (req, res) => {
  const headers = {
    'Content-Type': 'text/event-stream',
    'Connection': 'keep-alive',
    'Cache-Control': 'no-cache'
  };
  res.writeHead(200, headers);

  const clientId = Date.now();
  const newClient = {
    id: clientId,
    res
  };
  sseClients.push(newClient);

  req.on('close', () => {
    sseClients = sseClients.filter(c => c.id !== clientId);
  });
});

// --- DATABASE SETUP (POSTGRESQL - Centralized) ---
const pgConfig = {
  connectionString: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/it_audit',
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
};

const pool = new pg.Pool(pgConfig);

// Fallback to SQLite for local development if PG is not reachable
let dbType = 'postgres';
pool.query('SELECT NOW()', (err) => {
  if (err) {
    console.warn('PostgreSQL not available, using SQLite fallback. Error:', err.message);
    dbType = 'sqlite';
  } else {
    console.log('Connected to PostgreSQL successfully.');
    // Initialize PG Tables
    pool.query(`
      CREATE TABLE IF NOT EXISTS scan_executions (
        id SERIAL PRIMARY KEY,
        executed_at TIMESTAMP NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ip_audit (
        ip VARCHAR(15) PRIMARY KEY,
        host VARCHAR(255),
        segmento VARCHAR(255),
        mac_address VARCHAR(17),
        ultimo_ping_exitoso TIMESTAMP,
        dias_sin_responder INTEGER,
        estado VARCHAR(50),
        serial VARCHAR(100) -- New field for StockIT interoperability
      );
    `);
  }
});

const DB_FILE = path.join(process.cwd(), 'audit_history.db');
const sqliteDb = new sqlite3.Database(DB_FILE, (err) => {
  if (err) console.error('Error opening SQLite database:', err.message);
});

sqliteDb.serialize(() => {
  sqliteDb.run(`CREATE TABLE IF NOT EXISTS scan_executions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    executed_at DATETIME NOT NULL
  )`);
});

// --- DATABASE SETUP (JSON FILE SYSTEM FOR AUDIT RESULTS) ---
const JSON_DB_FILE = path.join(process.cwd(), 'ip_audit.json');

function readJsonDb() {
  try {
    if (!fs.existsSync(JSON_DB_FILE)) {
      return {}; 
    }
    const data = fs.readFileSync(JSON_DB_FILE, 'utf8');
    return JSON.parse(data);
  } catch (err) {
    console.error('Error creating/reading DB file:', err);
    return {};
  }
}

function writeJsonDb(data) {
  try {
    fs.writeFileSync(JSON_DB_FILE, JSON.stringify(data, null, 2));
  } catch (err) {
    console.error('Error saving DB file:', err);
  }
}

console.log(`JSON Persistence system ready using: ${JSON_DB_FILE}`);

// --- HELPER FUNCTIONS ---

const isWindows = process.platform === 'win32';

async function pingIp(ip) {
  try {
    const command = isWindows 
      ? `ping -n 1 -w 1000 ${ip}` 
      : `ping -c 1 -W 1 ${ip}`;
    
    await execPromise(command);
    return true;
  } catch (error) {
    return false;
  }
}

// Reusable single IP audit logic
async function auditIp(item, now = new Date()) {
    const { ip, host, segmento, mac } = item;
    const isAlive = await pingIp(ip);

    // Read fresh DB state every time to avoid race conditions in loops
    const dbData = readJsonDb(); 
    const existingRecord = dbData[ip];

    let newDias = 0;
    let lastPing = existingRecord ? existingRecord.ultimo_ping_exitoso : null;
    let estado = 'inactivo';

    if (isAlive) {
      lastPing = now.toISOString();
      newDias = 0;
      estado = 'activo';
    } else {
      if (lastPing) {
        const lastDate = new Date(lastPing);
        const diffTime = Math.abs(now - lastDate);
        newDias = Math.ceil(diffTime / (1000 * 60 * 60 * 24)); 
      } else {
         newDias = existingRecord ? (existingRecord.dias_sin_responder + 1) : 1;
      }
    }

    if (newDias >= 14 && !isAlive) {
       estado = 'alta_probabilidad_abandono';
    }

    const newRecord = {
      ip,
      host,
      segmento,
      mac_address: mac || (existingRecord ? existingRecord.mac_address : null),
      ultimo_ping_exitoso: isAlive ? now.toISOString() : lastPing,
      ultimo_dhcp_log: null,
      ultimo_arp_detectado: null,
      dias_sin_responder: newDias,
      estado
    };

    // Save immediately
    dbData[ip] = newRecord;
    writeJsonDb(dbData);

    return newRecord;
}

// --- PARSER LOGIC ---
const parseConfContent = (content) => {
  const lines = content.split('\n');
  const segments = [];
  const allHosts = [];
  const occupiedIps = new Set();
  const foundSubnets = [];

  const subnetRegex = /subnet\s+(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/;
  const fixedAddressRegex = /fixed-address\s+(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/;
  const commentLineRegex = /^\s*#/;
  const hostNameRegex = /host\s+([A-Za-z0-9_-]+)/;
  const macRegex = /hardware\s+ethernet\s+([0-9a-fA-F]{2}(?::[0-9a-fA-F]{2}){5})/;

  // PASS 1: Occupied IPs
  for (const line of lines) {
    if (fixedAddressRegex.test(line) && !commentLineRegex.test(line)) {
        const match = line.match(fixedAddressRegex);
        if (match) occupiedIps.add(match[1]);
    }
  }

  // PASS 2: Subnets
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const subnetMatch = line.match(subnetRegex);
    if (subnetMatch) {
      const subnetIp = subnetMatch[1];
      let name = `Segmento ${subnetIp}`;
      for (let j = i - 1; j >= 0; j--) {
        const prevLine = lines[j].trim();
        if (prevLine.length === 0) continue;
        if (prevLine.startsWith('#')) {
            let cleanName = prevLine.replace(/^[\s#]+/, '').replace(/^(?:->>|->|>>)\s*/, '').replace(/[\s#]+$/, '').trim();
            if (cleanName.length > 0) name = cleanName;
        }
        break;
      }
      foundSubnets.push({ id: subnetIp, name: name });
    }
  }

  // PASS 3: Free IPs
  foundSubnets.forEach(subnet => {
    const freeIps = [];
    const subnetParts = subnet.id.split('.');
    const prefix = `${subnetParts[0]}.${subnetParts[1]}.${subnetParts[2]}`;
    for (let i = 2; i <= 254; i++) {
        const potentialIp = `${prefix}.${i}`;
        if (!occupiedIps.has(potentialIp)) freeIps.push(potentialIp);
    }
    segments.push({ segmentId: subnet.id, name: subnet.name, ips: freeIps, count: freeIps.length });
  });

  // PASS 4: All Hosts
  let currentSegmentName = "Desconocido";
  const subnetMap = new Map(foundSubnets.map(s => [s.id, s.name]));
  for (const line of lines) {
      const subnetMatch = line.match(subnetRegex);
      if (subnetMatch) {
          const id = subnetMatch[1];
          if (subnetMap.has(id)) currentSegmentName = subnetMap.get(id) || "Desconocido";
      }
      const hasIp = fixedAddressRegex.test(line);
      const hasMac = macRegex.test(line);
      const hasHost = hostNameRegex.test(line);

      if (hasIp || hasMac || hasHost) {
          const isCommented = commentLineRegex.test(line);
          const ipMatch = line.match(fixedAddressRegex);
          const macMatch = line.match(macRegex);
          const hostMatch = line.match(hostNameRegex);
          allHosts.push({
              hostName: hostMatch ? hostMatch[1] : 'N/A',
              ip: ipMatch ? ipMatch[1] : 'N/A',
              mac: macMatch ? macMatch[1] : 'N/A',
              segmentName: currentSegmentName,
              status: isCommented ? 'commented' : 'active',
              rawLine: line.trim()
          });
      }
  }
  const totalFree = segments.reduce((acc, seg) => acc + seg.count, 0);
  return { segments, totalFree, totalSegments: segments.length, allHosts };
};


// --- CORE LOGIC (BATCH & BACKGROUND) ---

async function runBatchAudit(ips) {
  console.log(`[CORE] Iniciando auditoría batch para ${ips.length} direcciones...`);
  const now = new Date();
  const promises = ips.map(item => auditIp(item, now));
  const processed = await Promise.all(promises);
  return processed.filter(p => p !== null);
}

// Background Scan Logic (Sequential to not overload loop)
async function runBackgroundScan(hosts) {
    const targets = hosts.filter(h => h.ip !== 'N/A');
    const total = targets.length;
    console.log(`[BG-SCAN] Starting background scan for ${total} hosts...`);
    
    sendSseEventToAll('scan-start', { total });

    const now = new Date();
    let processedCount = 0;

    for (const host of targets) {
        try {
            const auditItem = {
                ip: host.ip,
                host: host.hostName,
                segmento: host.segmentName,
                mac: host.mac
            };
            
            const result = await auditIp(auditItem, now);
            processedCount++;
            
            // Send progress update
            sendSseEventToAll('scan-progress', {
                current: processedCount,
                total: total,
                lastResult: result
            });

        } catch (e) {
            console.error(`[BG-SCAN] Error auditing ${host.ip}:`, e.message);
        }
    }

    // Save execution time
    const nowStr = now.toISOString();
    if (dbType === 'postgres') {
        await pool.query("INSERT INTO scan_executions (executed_at) VALUES ($1)", [now]);
    } else {
        sqliteDb.run("INSERT INTO scan_executions (executed_at) VALUES (?)", [nowStr]);
    }

    sendSseEventToAll('scan-complete', { 
        total: total, 
        timestamp: nowStr 
    });
    console.log(`[BG-SCAN] Completed.`);
}


// --- API ENDPOINTS ---

app.get('/api/audit', async (req, res) => {
  const dbData = readJsonDb();
  const rows = Object.values(dbData);
  
  if (dbType === 'postgres') {
      try {
          const lastExec = await pool.query("SELECT executed_at FROM scan_executions ORDER BY id DESC LIMIT 1");
          return res.json({ 
              data: rows,
              lastScanExecution: lastExec.rows[0] ? lastExec.rows[0].executed_at : null 
          });
      } catch (e) { console.error(e); }
  }

  sqliteDb.get("SELECT executed_at FROM scan_executions ORDER BY id DESC LIMIT 1", (err, row) => {
    if (err) {
      console.error(err);
      return res.json({ data: rows, lastScanExecution: null });
    }
    res.json({ 
      data: rows,
      lastScanExecution: row ? row.executed_at : null
    });
  });
});

// --- NEW ENDPOINT FOR STOCKIT INTEROPERABILITY ---
app.get('/api/audit/search/:serial', async (req, res) => {
    const { serial } = req.params;
    if (!serial) return res.status(400).json({ error: 'Serial required' });

    const dbData = readJsonDb();
    const match = Object.values(dbData).find(r => r.mac_address === serial || (r.host && r.host.includes(serial)));
    
    if (match) {
        res.json({ found: true, data: match });
    } else {
        res.json({ found: false });
    }
});

app.post('/api/audit/scan', async (req, res) => {
  const { ips } = req.body;
  if (!ips || !Array.isArray(ips)) return res.status(400).json({ error: 'Lista de IPs requerida' });

  const results = await runBatchAudit(ips);
  
  // Also save manual batch executions? Maybe not if it's partial. 
  // keeping logic as previously requested.
  const nowStr = new Date().toISOString();
  sqliteDb.run("INSERT INTO scan_executions (executed_at) VALUES (?)", [nowStr], (err) => {
    if (err) console.error("Error saving scan execution:", err.message);
  });

  res.json({ message: 'Scan complete', results: results });
});

app.post('/api/audit/reset', (req, res) => {
  const { ip } = req.body;
  if (!ip) return res.status(400).json({ error: 'IP required' });

  const dbData = readJsonDb();
  if (dbData[ip]) {
    dbData[ip].dias_sin_responder = 0;
    dbData[ip].estado = 'activo';
    dbData[ip].ultimo_ping_exitoso = new Date().toISOString();
    writeJsonDb(dbData);
    res.json({ success: true, record: dbData[ip] });
  } else {
    res.status(404).json({ error: 'IP not found' });
  }
});

app.post('/api/refresh-free-ips', (req, res) => {
  const { host, username, password } = req.body;
  
  if (!username || !password) {
    return res.status(400).json({ error: 'Se requieren credenciales.' });
  }

  const targetHost = host || '10.10.1.26';
  const conn = new Client();
  const targetPath = '/etc/dhcp/dhcpd.conf';

  console.log(`[REFRESH] Getting file from ${targetHost}...`);

  conn.on('ready', () => {
    conn.exec(`cat ${targetPath}`, (err, stream) => {
      if (err) {
        conn.end();
        return res.status(500).json({ error: 'Exec error: ' + err.message });
      }
      let content = '';
      stream.on('close', (code, signal) => {
        conn.end();
        if (code !== 0) return res.status(500).json({ error: `Read failed with code ${code}` });
        
        try {
          // 1. FAST: Parse and return
          const parseResult = parseConfContent(content);
          const sizeInBytes = Buffer.byteLength(content, 'utf8');
          
          res.json({ 
            success: true,
            parsedData: parseResult,
            rawContent: content,
            serverFileSize: sizeInBytes
          });

          // 2. SLOW: Trigger background scan via SSE (Fire and forget)
          // Small delay to let the response flush
          setTimeout(() => {
             runBackgroundScan(parseResult.allHosts);
          }, 500);

        } catch (parseErr) {
          res.status(500).json({ error: 'Error parsing file: ' + parseErr.message });
        }
      }).on('data', (data) => { content += data; });
    });
  }).on('error', (err) => {
    const isHandshakeError = err.message && (err.message.includes('handshake') || err.message.includes('algorithm'));
    if (isHandshakeError) {
         return res.status(500).json({ error: 'Error de conexión SSH (Legacy).', details: err.message });
    }
    res.status(500).json({ error: 'Connection failed: ' + err.message });
  }).connect({
    host: targetHost,
    port: 22,
    username: username,
    password: password,
    readyTimeout: 60000,
    algorithms: {
      serverHostKey: ['ssh-rsa', 'ssh-dss'],
      kex: ['diffie-hellman-group1-sha1', 'diffie-hellman-group14-sha1', 'diffie-hellman-group-exchange-sha1'],
      cipher: ['aes128-cbc', '3des-cbc', 'aes128-ctr', 'aes192-ctr', 'aes256-ctr', 'aes192-cbc', 'aes256-cbc']
    }
  });
});

app.post('/api/ssh', (req, res) => {
  // Same SSH logic as before for initial load
  const { host, username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Faltan credenciales' });
  const targetHost = host || '10.10.1.26';
  const conn = new Client();
  const targetPath = '/etc/dhcp/dhcpd.conf';
  conn.on('ready', () => {
    conn.exec(`cat ${targetPath}`, (err, stream) => {
      if (err) { conn.end(); return res.status(500).json({ error: 'Exec error: ' + err.message }); }
      let content = '';
      stream.on('close', (code) => {
        conn.end();
        if (code !== 0) return res.status(500).json({ error: `Command failed` });
        const sizeInBytes = Buffer.byteLength(content, 'utf8');
        res.json({ content, fullPath: targetPath, serverFileSize: sizeInBytes });
      }).on('data', (d) => content += d);
    });
  }).on('error', (err) => res.status(500).json({ error: 'Connection failed', details: err.message }))
  .connect({ host: targetHost, port: 22, username, password, readyTimeout: 60000, 
    algorithms: { serverHostKey: ['ssh-rsa', 'ssh-dss'], kex: ['diffie-hellman-group1-sha1'], cipher: ['aes128-cbc'] } 
  });
});

// --- ARUBA CENTRAL API ---
const ARUBA_TOKEN_FILE = path.join(process.cwd(), 'aruba_token.json');

async function refreshArubaTokenIfNeeded() {
  if (!fs.existsSync(ARUBA_TOKEN_FILE)) return null;
  let localData;
  try {
    localData = JSON.parse(fs.readFileSync(ARUBA_TOKEN_FILE, 'utf8'));
  } catch (e) {
    return null;
  }
  
  const client_id = process.env.ARUBA_CLIENT_ID || localData.client_id;
  const client_secret = process.env.ARUBA_CLIENT_SECRET || localData.client_secret;
  const baseUrl = process.env.ARUBA_BASE_URL || localData.base_url || "https://apigw-prod2.central.arubanetworks.com";
  const { refresh_token, created_at, expires_in } = localData;

  if (!client_id || !client_secret || !refresh_token) return localData;

  // Let's assume created_at is standard ms if >= 13 digits, else sec.
  const isMs = String(created_at).length >= 13;
  const createdMs = isMs ? Number(created_at) : Number(created_at) * 1000;
  const expiresMs = Number(expires_in || 7200) * 1000;
  
  // 5 minutes buffer (300,000 ms)
  if (Date.now() < createdMs + expiresMs - 300000) {
    return localData; 
  }

  console.log("[ARUBA API] Token expirado. Intentando refrescar automáticamente...");
  let urlObj;
  try { urlObj = new URL(baseUrl); } catch(e) { return localData; }

  // Use URLSearchParams for form-urlencoded strings natively in Node 
  const postData = new URLSearchParams();
  postData.append('client_id', client_id);
  postData.append('client_secret', client_secret);
  postData.append('grant_type', 'refresh_token');
  postData.append('refresh_token', refresh_token);
  const postString = postData.toString();

  return new Promise((resolve) => {
    const options = {
      hostname: urlObj.hostname,
      port: urlObj.port || 443,
      path: '/oauth2/token',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postString)
      }
    };
    const req = https.request(options, (res) => {
      let raw = '';
      res.on('data', chunk => raw += chunk);
      res.on('end', () => {
        try {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            const newData = JSON.parse(raw);
            const merged = { ...localData, ...newData };
            merged.created_at = Date.now(); // update time to now in ms
            fs.writeFileSync(ARUBA_TOKEN_FILE, JSON.stringify(merged, null, 2));
            console.log("[ARUBA API] Token refrescado exitosamente.");
            resolve(merged);
          } else {
            console.error("[ARUBA API] Error al refrescar token:", res.statusCode, raw);
            resolve(localData); 
          }
        } catch(e) { resolve(localData); }
      });
    });
    req.on('error', (e) => {
      console.error("[ARUBA API] Request error:", e.message);
      resolve(localData);
    });
    req.write(postString);
    req.end();
  });
}

app.get('/api/aruba/has-token', (req, res) => {
  try {
    if (fs.existsSync(ARUBA_TOKEN_FILE)) {
      const data = JSON.parse(fs.readFileSync(ARUBA_TOKEN_FILE, 'utf8'));
      const baseUrl = process.env.ARUBA_BASE_URL || data.base_url || "https://apigw-prod2.central.arubanetworks.com";
      return res.json({ hasToken: true, baseUrl });
    }
  } catch(e) {}
  res.json({ hasToken: false });
});

app.post('/api/aruba/mac-status', async (req, res) => {
  let { mac, baseUrl, token } = req.body;

  try {
    if (!token && fs.existsSync(ARUBA_TOKEN_FILE)) {
      const localData = await refreshArubaTokenIfNeeded();
      if (localData) {
        token = localData.access_token;
        if (!baseUrl) baseUrl = process.env.ARUBA_BASE_URL || localData.base_url || "https://apigw-prod2.central.arubanetworks.com";
      }
    }
  } catch (e) {
    console.error("Error leyendo aruba_token.json:", e);
  }

  if (!mac || !baseUrl || !token) {
    return res.status(400).json({ error: 'Faltan parámetros requeridos: mac, baseUrl, token' });
  }

  let urlObj;
  try {
    urlObj = new URL(baseUrl);
  } catch(e) {
    return res.status(400).json({ error: 'URL base inválida' });
  }
  
  const fetchClientDetails = (apiUrl) => {
    return new Promise((resolve) => {
      const options = {
        hostname: urlObj.hostname,
        port: urlObj.port || 443,
        path: apiUrl,
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/json'
        }
      };
      
      const arubaReq = https.request(options, (arubaRes) => {
        let rawData = '';
        arubaRes.on('data', chunk => rawData += chunk);
        arubaRes.on('end', () => {
          try {
            if (arubaRes.statusCode >= 400) return resolve(null);
            const data = JSON.parse(rawData);
            
            // Si la respuesta es un array (endpoint /clients)
            if (data && data.clients && data.clients.length > 0) {
              return resolve(data.clients[0]);
            }
            
            // Si la respuesta es el objeto completo directamente (endpoint /{macaddr})
            if (data && data.macaddr || data.mac_address) {
              return resolve(data);
            }
            
            resolve(null);
          } catch (e) {
            resolve(null);
          }
        });
      });

      arubaReq.on('error', () => resolve(null));
      arubaReq.end();
    });
  };

  try {
    // 1. Intentar con la API V2 Unificada directa para MACs (incluye inactivos/históricos)
    let client = await fetchClientDetails(`/monitoring/v2/clients/${encodeURIComponent(mac)}?timerange=3M`);
    
    // 2. Si v2 falla, intentar buscar como lista filtrando la MAC
    if (!client) {
      client = await fetchClientDetails(`/monitoring/v2/clients?macaddr=${encodeURIComponent(mac)}&timerange=3M`);
    }

    // 3. Método definitivo (fallback nativo) si sigue sin aparecer
    if (!client) {
      const [wirelessClient, wiredClient] = await Promise.all([
        fetchClientDetails(`/monitoring/v1/clients/wireless?macaddr=${encodeURIComponent(mac)}&timerange=3M`),
        fetchClientDetails(`/monitoring/v1/clients/wired?macaddr=${encodeURIComponent(mac)}&timerange=3M`)
      ]);
      client = wirelessClient || wiredClient;
    }

    if (client) {
      // Intentar adivinar el tipo de varias propiedades que usa Aruba
      const inferredType = client.client_type || client.type || (client.radio_mac ? 'wireless' : 'wired');
      
      // Intentar extraer la fecha de cualquier variable conocida de último evento
      const lastConn = client.last_connection_time || client.last_seen || client.connected_since || client.association_time || client.disconnect_time;

      return res.json({
          success: true,
          type: inferredType,
          last_connection: lastConn,
          full_data: client
      });
    }

    res.status(404).json({ success: false, error: 'MAC no encontrada en los registros de Aruba (últimos 3 meses).' });
  } catch (err) {
    res.status(500).json({ error: 'Error interno consultando a Aruba Central' });
  }
});

// --- CRON SCHEDULED TASKS ---
cron.schedule('0 5-21 * * *', async () => {
  console.log('⏰ [CRON] Ejecutando escaneo automático programado...');
  try {
    const dbData = readJsonDb();
    const ipsToScan = Object.values(dbData).map(record => ({ 
        ip: record.ip, host: record.host, segmento: record.segmento, mac: record.mac_address 
    }));
    if (ipsToScan.length === 0) return;

    // Use the background logic function but await it since it's cron
    await runBatchAudit(ipsToScan); // Reuse batch logic for cron to run faster/parallel if needed
    
    const nowStr = new Date().toISOString();
    sqliteDb.run("INSERT INTO scan_executions (executed_at) VALUES (?)", [nowStr], (err) => {
      if (err) console.error("Error saving CRON execution:", err.message);
    });
    console.log(`✅ [CRON] Escaneo finalizado.`);
  } catch (error) {
    console.error('❌ [CRON] Error crítico:', error);
  }
}, { scheduled: true, timezone: "America/Bogota" });

const PORT = 3001;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Backend server running on http://10.10.5.189:${PORT}`);
});