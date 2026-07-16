const axios = require('axios');
const cron = require('node-cron');
const jsonfile = require('jsonfile');
const path = require('path');
const fs = require('fs');
const EventEmitter = require('events');

const notificationService = require('./notificationService');
const watchdogService = require('./watchdogService');
const logger = require('../utils/logger');

const CACHE_FILE = path.join(__dirname, '../cache/wan_status.json');
const SETTINGS_FILE = path.join(__dirname, '../cache/ui_settings.json');
const TRACKER_FILE = path.join(__dirname, '../cache/state_tracker.json');
const eventBus = new EventEmitter();

// In-memory state tracking
let stateTracker = {};
const PAUSED_SITES = ['ELSP-MEDELLIN'];
let monitoringActive = false;
let cronJob = null;

// Configuration
const ARUBA_URL = process.env.ARUBA_URL;
const ARUBA_TOKEN = process.env.ARUBA_TOKEN;

// Diagnostics tracking for /health/details
const diagnostics = {
    lastQueryTime: null,
    lastCronDurationMs: 0,
    orchestratorConnection: 'UNKNOWN',
    lastFetchSuccessful: false,
    lastFetchError: null
};

const MOCK_DATA = [
    { 
        id: '6.NE', 
        name: 'Sede Principal - Bogotá', 
        status: 'Operativo', 
        isp: 'EC-7111', 
        activeWanCount: 2, 
        totalWanCount: 2, 
        lastUpdate: new Date(),
        interfaces: [
            { name: 'wan0', status: 'Active', publicIp: '190.85.5.67', speed: '1000Mb/s (auto)', admin: true, oper: true, label: 'ISP-1', inBps: 15400000, outBps: 2100000 },
            { name: 'wan1', status: 'Active', publicIp: '190.145.3.18', speed: '1000Mb/s (auto)', admin: true, oper: true, label: 'ISP-2', inBps: 8400000, outBps: 1200000 }
        ]
    },
    { 
        id: '7.NE', 
        name: 'Sede Norte - Medellín', 
        status: 'Con enlaces caídos', 
        isp: 'EC-7222', 
        activeWanCount: 1, 
        totalWanCount: 2, 
        lastUpdate: new Date(),
        interfaces: [
            { name: 'wan0', status: 'Active', publicIp: '181.x.x.x', speed: '100Mb/s (auto)', admin: true, oper: true, label: 'ISP-Primary' },
            { name: 'wan1', status: 'Inactive', publicIp: 'N/A', speed: 'Down', admin: true, oper: false, label: 'ISP-Backup' }
        ]
    },
    { 
        id: '8.NE', 
        name: 'Sede Sur - Cali', 
        status: 'Operativo', 
        isp: 'EC-7333', 
        activeWanCount: 1, 
        totalWanCount: 1, 
        lastUpdate: new Date(),
        interfaces: [
            { name: 'wan0', status: 'Active', publicIp: '167.x.x.x', speed: '500Mb/s (auto)', admin: true, oper: true, label: 'Enlace Único' }
        ]
    }
];

// Load state tracker from cache
function loadStateTracker() {
    try {
        if (fs.existsSync(TRACKER_FILE)) {
            stateTracker = jsonfile.readFileSync(TRACKER_FILE) || {};
            logger.info('ORCHESTRATOR', 'Archivo state_tracker.json cargado correctamente.');
        } else {
            stateTracker = {};
            logger.info('ORCHESTRATOR', 'No se encontró state_tracker.json, se creará uno nuevo.');
        }
    } catch (err) {
        logger.warn('ORCHESTRATOR', 'No se pudo leer el archivo state_tracker.json. Iniciando en memoria limpia.', { error: err.message });
        stateTracker = {};
    }
}

// Save state tracker to cache
function saveStateTracker() {
    try {
        const dir = path.dirname(TRACKER_FILE);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        jsonfile.writeFileSync(TRACKER_FILE, stateTracker, { spaces: 2 });
    } catch (err) {
        logger.error('ORCHESTRATOR', 'Error al escribir el archivo state_tracker.json:', { error: err.message });
    }
}

// Format bps → Kbps / Mbps
function formatBandwidth(bps) {
    if (bps === undefined || bps === null || isNaN(bps)) return '0 bps';
    if (bps < 1000000) return (bps / 1000).toFixed(1) + ' Kbps';
    return (bps / 1000000).toFixed(1) + ' Mbps';
}

// Fetch tunnel metrics (latency + loss) for a given appliance
async function fetchTunnelMetrics(applianceId) {
    if (!ARUBA_TOKEN || !ARUBA_URL) return { latency: null, packetLoss: null };
    try {
        const response = await axios.get(
            `${ARUBA_URL}/gms/rest/tunnelState/${applianceId}?cached=false`,
            { headers: { 'X-Auth-Token': ARUBA_TOKEN.trim() }, timeout: 8000 }
        );
        const tunnels = response.data || [];
        const list = Array.isArray(tunnels) ? tunnels : Object.values(tunnels);

        if (list.length === 0) return { latency: null, packetLoss: null };

        let totalLatency = 0, totalLoss = 0, count = 0;
        list.forEach(t => {
            const lat = t.latency ?? t.rtt ?? t.meanRtt ?? null;
            const loss = t.loss ?? t.pktLoss ?? t.lossRate ?? null;
            if (lat !== null && !isNaN(lat)) { totalLatency += Number(lat); count++; }
            if (loss !== null && !isNaN(loss)) totalLoss += Number(loss);
        });

        return {
            latency: count > 0 ? Math.round(totalLatency / count) : null,
            packetLoss: count > 0 ? (totalLoss / count).toFixed(1) : null
        };
    } catch (err) {
        if (!err.response || err.response.status !== 404) {
            logger.warn('ORCHESTRATOR', `No se obtuvieron métricas de túnel para ${applianceId}: ${err.message}`);
        }
        return { latency: null, packetLoss: null };
    }
}

// Initialize tracker
loadStateTracker();

const orchestratorService = {
    eventBus,
    cronJob,

    async fetchWanStatus() {
        const startTime = Date.now();
        diagnostics.lastQueryTime = new Date().toISOString();
        
        // Ping the watchdog to signal health
        watchdogService.ping();

        try {
            const settings = await this.readSettings().catch(() => ({}));
            const monitoredInterfaces = settings.monitoredInterfaces || {};
            const hiddenInterfaces = settings.hiddenInterfaces || {};

            if (!ARUBA_TOKEN || !ARUBA_URL) {
                // Simulation mode
                const data = this.simulateData();
                diagnostics.orchestratorConnection = 'SIMULATED';
                diagnostics.lastFetchSuccessful = true;
                diagnostics.lastFetchError = null;
                diagnostics.lastCronDurationMs = Date.now() - startTime;
                return data;
            }

            logger.info('ORCHESTRATOR', 'Consultando estado de sedes al Aruba Orchestrator...');

            // Real API Call to SilverPeak Orchestrator
            const response = await axios.get(`${ARUBA_URL}/gms/rest/appliance`, {
                headers: { 'X-Auth-Token': ARUBA_TOKEN.trim() },
                timeout: 15000
            });

            const rawData = response.data;
            if (!Array.isArray(rawData)) {
                throw new Error('La respuesta del Orchestrator no es una lista válida.');
            }

            const neIds = rawData.map(app => app.id || app.neId || app.nePk).filter(Boolean);

            // Fetch Throughput Stats for all appliances (Last 10 minutes)
            let throughputMap = {};
            try {
                const now = Date.now();
                const startTimeStats = now - 600000;
                const statsResponse = await axios.post(
                    `${ARUBA_URL}/gms/rest/stats/aggregate/interface?granularity=minute&startTime=${startTimeStats}&endTime=${now}`,
                    { neIds: neIds },
                    { headers: { 'X-Auth-Token': ARUBA_TOKEN.trim() }, timeout: 15000 }
                );
                
                const statsData = statsResponse.data || {};
                neIds.forEach(id => {
                    const siteStats = statsData[id] || {};
                    throughputMap[id] = {};
                    Object.keys(siteStats).forEach(ifName => {
                        const metrics = siteStats[ifName] || {};
                        const rxPoints = metrics.AVG_BW_RX || [];
                        const txPoints = metrics.AVG_BW_TX || [];
                        const lastIn = rxPoints.length > 0 ? rxPoints[rxPoints.length - 1] : 0;
                        const lastOut = txPoints.length > 0 ? txPoints[txPoints.length - 1] : 0;
                        throughputMap[id][ifName] = { in: lastIn, out: lastOut };
                    });
                });
            } catch (err) {
                logger.error('ORCHESTRATOR', `Error al obtener estadísticas de throughput: ${err.message}`);
            }

            const mappedData = [];

            for (const app of rawData) {
                const applianceId = app.id || app.neId || app.nePk;
                if (!applianceId) continue;

                const hostName = app.hostName || app.site || '';
                if (PAUSED_SITES.includes(hostName) || PAUSED_SITES.includes(applianceId)) {
                    continue;
                }

                // Fetch Interfaces for this appliance
                let interfaces = [];
                const ifPath = `/gms/rest/interfaceState/${applianceId}?cached=false`;

                try {
                    const ifResponse = await axios.get(`${ARUBA_URL}${ifPath}`, {
                        headers: { 'X-Auth-Token': ARUBA_TOKEN.trim() },
                        timeout: 10000
                    });

                    const data = ifResponse.data || {};
                    const ifInfo = data.ifInfo || [];
                    
                    if (Array.isArray(ifInfo)) {
                        interfaces = ifInfo.map(iface => ({
                            name: iface.ifname,
                            status: iface.oper === true ? 'Active' : 'Inactive',
                            publicIp: iface.publicIp || 'N/A',
                            speed: iface.speed || 'Unknown',
                            admin: iface.admin,
                            oper: iface.oper,
                            label: iface.label,
                            inBps: (throughputMap[applianceId] && throughputMap[applianceId][iface.ifname]) ? throughputMap[applianceId][iface.ifname].in : 0,
                            outBps: (throughputMap[applianceId] && throughputMap[applianceId][iface.ifname]) ? throughputMap[applianceId][iface.ifname].out : 0
                        }));
                    }
                } catch (ifError) {
                    logger.error('ORCHESTRATOR', `Error al consultar interfaces de ${hostName}: ${ifError.message}`);
                }

                // Determine Appliance Health based on WAN link status
                const siteMonitoredList = monitoredInterfaces[applianceId] || [];
                const siteHiddenList = hiddenInterfaces[applianceId] || [];

                const toCheck = siteMonitoredList.length > 0
                    ? interfaces.filter(iface => siteMonitoredList.some(m => m.toLowerCase() === iface.name.toLowerCase()))
                    : interfaces.filter(iface => !siteHiddenList.some(h => h.toLowerCase() === iface.name.toLowerCase()));

                let calculatedStatus = 'Caído';
                const activeLinks = toCheck.filter(l => l.oper === true).length;
                const totalLinks = toCheck.length;

                if (totalLinks > 0) {
                    if (activeLinks === totalLinks) {
                        calculatedStatus = 'Operativo';
                    } else if (activeLinks > 0) {
                        calculatedStatus = 'Con enlaces caídos';
                    } else {
                        calculatedStatus = 'Caído';
                    }
                } else {
                    calculatedStatus = 'Caído';
                    if (interfaces.length === 0 && app.state === 2) {
                        calculatedStatus = 'Caído';
                    }
                }

                // Tunnel metrics
                const tunnelMetrics = await fetchTunnelMetrics(applianceId);

                // Bandwidth: sum only monitored/filtered interfaces
                const totalInBps  = toCheck.reduce((s, i) => s + (i.inBps  || 0), 0);
                const totalOutBps = toCheck.reduce((s, i) => s + (i.outBps || 0), 0);

                // Latency fallback
                const latencyDisplay = tunnelMetrics.latency !== null
                    ? `${tunnelMetrics.latency} ms`
                    : (calculatedStatus === 'Caído' ? 'Sin respuesta' : 'N/A');
                const packetLossDisplay = tunnelMetrics.packetLoss !== null
                    ? `${tunnelMetrics.packetLoss}%`
                    : (calculatedStatus === 'Caído' ? '100%' : 'N/A');

                // Resolve custom aliases for monitored interfaces
                const siteCustomNames = (settings.customNames || {})[applianceId] || {};
                const monitoredIfaces = toCheck.map(iface => ({
                    name: siteCustomNames[iface.name] || iface.name,
                    oper: iface.oper
                }));

                // Get state change timestamp
                if (!stateTracker[applianceId]) {
                    stateTracker[applianceId] = {
                        status: calculatedStatus,
                        lastChanged: Date.now()
                    };
                }

                mappedData.push({
                    id: applianceId,
                    name: app.hostName || app.site || 'Sin Nombre',
                    status: calculatedStatus,
                    isp: app.model || 'N/A',
                    activeWanCount: activeLinks,
                    totalWanCount: totalLinks,
                    interfaces: interfaces,
                    monitoredIfaces,
                    latency: latencyDisplay,
                    packetLoss: packetLossDisplay,
                    bandwidthRx: formatBandwidth(totalInBps),
                    bandwidthTx: formatBandwidth(totalOutBps),
                    lastStateChange: stateTracker[applianceId].lastChanged,
                    lastUpdate: new Date()
                });

                // Small delay to avoid hammering the Orchestrator
                await new Promise(resolve => setTimeout(resolve, 150));
            }

            await this.checkStatusChanges(mappedData);
            await this.saveToCache(mappedData);
            
            // Emit SSE update
            eventBus.emit('wanUpdate', mappedData);

            diagnostics.lastFetchSuccessful = true;
            diagnostics.lastFetchError = null;
            diagnostics.orchestratorConnection = 'CONNECTED';
            diagnostics.lastCronDurationMs = Date.now() - startTime;

            return mappedData;
        } catch (error) {
            diagnostics.lastFetchSuccessful = false;
            diagnostics.lastFetchError = error.message;
            diagnostics.orchestratorConnection = 'DISCONNECTED';
            diagnostics.lastCronDurationMs = Date.now() - startTime;

            if (error.response && error.response.status === 401) {
                logger.error('ORCHESTRATOR', 'Error de Autenticación Aruba (401): Verifique credenciales.', { detail: error.response.data });
            } else {
                logger.error('ORCHESTRATOR', `Error al consultar estado WAN: ${error.message}`);
            }
            return await this.readFromCache();
        }
    },

    simulateData() {
        const settings = jsonfile.readFileSync(SETTINGS_FILE, { throws: false }) || {};
        const monitoredInterfaces = settings.monitoredInterfaces || {};
        const hiddenInterfaces = settings.hiddenInterfaces || {};

        const updated = MOCK_DATA.map(site => {
            const monitoredList = monitoredInterfaces[site.id] || [];
            const hiddenList = hiddenInterfaces[site.id] || [];

            const toCheck = monitoredList.length > 0
                ? site.interfaces.filter(iface => monitoredList.some(m => m.toLowerCase() === iface.name.toLowerCase()))
                : site.interfaces.filter(iface => !hiddenList.some(h => h.toLowerCase() === iface.name.toLowerCase()));

            const activeLinks = toCheck.filter(l => l.oper === true).length;
            const totalLinks = toCheck.length;

            let calculatedStatus = 'Caído';
            if (totalLinks > 0) {
                if (activeLinks === totalLinks) {
                    calculatedStatus = 'Operativo';
                } else if (activeLinks > 0) {
                    calculatedStatus = 'Con enlaces caídos';
                } else {
                    calculatedStatus = 'Caído';
                }
            } else {
                calculatedStatus = 'Caído';
            }

            // Custom aliases
            const siteCustomNames = (settings.customNames || {})[site.id] || {};
            const monitoredIfaces = toCheck.map(iface => ({
                name: siteCustomNames[iface.name] || iface.name,
                oper: iface.oper
            }));

            if (!stateTracker[site.id]) {
                stateTracker[site.id] = {
                    status: calculatedStatus,
                    lastChanged: Date.now()
                };
            }

            return {
                ...site,
                status: calculatedStatus,
                activeWanCount: activeLinks,
                totalWanCount: totalLinks,
                monitoredIfaces,
                latency: site.status === 'Caído' ? 'Sin respuesta' : '25 ms',
                packetLoss: site.status === 'Caído' ? '100%' : '0.0%',
                bandwidthRx: '12.4 Mbps',
                bandwidthTx: '1.8 Mbps',
                lastStateChange: stateTracker[site.id].lastChanged,
                lastUpdate: new Date()
            };
        });

        this.checkStatusChanges(updated);
        this.saveToCache(updated);
        eventBus.emit('wanUpdate', updated);
        return updated;
    },

    async checkStatusChanges(currentData) {
        let hasChanges = false;
        currentData.forEach(site => {
            const prev = stateTracker[site.id];

            if (!prev) {
                stateTracker[site.id] = {
                    status: site.status,
                    lastChanged: Date.now()
                };
                hasChanges = true;
            } else if (prev.status !== site.status) {
                logger.info('ORCHESTRATOR', `🔔 Cambio de estado: ${site.name} → ${prev.status} ➜ ${site.status}`);
                
                const elapsedMs = Date.now() - prev.lastChanged;
                const oldStatus = prev.status;

                // Update tracking
                prev.status = site.status;
                prev.lastChanged = Date.now();
                stateTracker[site.id] = prev;
                hasChanges = true;

                // Notify with duration
                notificationService.notifyStatusChange(site, oldStatus, elapsedMs);
            }
        });

        if (hasChanges) {
            saveStateTracker();
        }
    },

    async saveToCache(data) {
        try {
            await jsonfile.writeFile(CACHE_FILE, data, { spaces: 2 });
        } catch (err) {
            logger.error('ORCHESTRATOR', `Error al escribir wan_status.json cache: ${err.message}`);
        }
    },

    async readFromCache() {
        try {
            if (fs.existsSync(CACHE_FILE)) {
                return await jsonfile.readFile(CACHE_FILE);
            }
        } catch (err) {
            logger.error('ORCHESTRATOR', `Error al leer wan_status.json cache: ${err.message}`);
        }
        return MOCK_DATA;
    },

    async saveSettings(settings) {
        if (!settings || typeof settings !== 'object') {
            logger.warn('ORCHESTRATOR', 'Rechazado guardado de configuración: parámetros inválidos.');
            return false;
        }
        try {
            await jsonfile.writeFile(SETTINGS_FILE, settings, { spaces: 2 });
            logger.info('ORCHESTRATOR', 'Configuración de UI guardada correctamente.');
            return true;
        } catch (err) {
            logger.error('ORCHESTRATOR', `Error al guardar ui_settings.json: ${err.message}`);
            return false;
        }
    },

    async readSettings() {
        try {
            if (fs.existsSync(SETTINGS_FILE)) {
                return await jsonfile.readFile(SETTINGS_FILE);
            }
        } catch (err) {
            logger.error('ORCHESTRATOR', `Error al leer ui_settings.json: ${err.message}`);
        }
        return { hiddenInterfaces: {}, customNames: {}, monitoredInterfaces: {} };
    },

    startMonitoring() {
        if (monitoringActive) return;
        logger.info('ORCHESTRATOR', '🟢 Iniciando tareas de Monitoreo WAN...');
        
        // Initial fetch
        this.fetchWanStatus().catch(() => {});

        // Schedule cron task every 1 minute
        this.cronJob = cron.schedule('*/1 * * * *', async () => {
            logger.info('ORCHESTRATOR', 'Ejecutando ciclo cron programado...');
            await this.fetchWanStatus().catch(() => {});
        });

        monitoringActive = true;

        // Start watchdog supervisor
        watchdogService.start(this);
    },

    restartMonitoring() {
        logger.warn('ORCHESTRATOR', '⚠️ Reinicio automático del servicio de monitoreo solicitado...');
        if (this.cronJob) {
            try {
                this.cronJob.stop();
            } catch (err) {
                logger.error('ORCHESTRATOR', `Error al detener cronJob: ${err.message}`);
            }
        }
        monitoringActive = false;
        this.startMonitoring();
    },

    getDiagnostics() {
        return {
            ...diagnostics,
            monitoringActive,
            watchdog: watchdogService.getStatus()
        };
    }
};

module.exports = orchestratorService;
