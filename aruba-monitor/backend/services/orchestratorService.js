const axios = require('axios');
const cron = require('node-cron');
const jsonfile = require('jsonfile');
const path = require('path');
const EventEmitter = require('events');

const notificationService = require('./notificationService');

const CACHE_FILE = path.join(__dirname, '../cache/wan_status.json');
const SETTINGS_FILE = path.join(__dirname, '../cache/ui_settings.json');
const eventBus = new EventEmitter();

// In-memory state tracking for notifications
let previousState = {};

// Configuration
const ARUBA_URL = process.env.ARUBA_URL;
const ARUBA_TOKEN = process.env.ARUBA_TOKEN;

const PAUSED_SITES = ['ELSP-MEDELLIN'];

let monitoringActive = false;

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

// ─── Helper: format bps → Kbps / Mbps ──────────────────────────────────────
function formatBandwidth(bps) {
    if (bps === undefined || bps === null || isNaN(bps)) return '0 bps';
    if (bps < 1000000) return (bps / 1000).toFixed(1) + ' Kbps';
    return (bps / 1000000).toFixed(1) + ' Mbps';
}

// ─── Helper: fetch tunnel metrics (latency + loss) for a given appliance ────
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

        // Average across all active tunnels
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
            console.warn(`[Aruba] No se pudieron obtener métricas de túnel para ${applianceId}: ${err.message}`);
        }
        return { latency: null, packetLoss: null };
    }
}

const orchestratorService = {
    eventBus,

    async fetchWanStatus() {
        try {
            const settings = await this.readSettings().catch(() => ({}));
            const monitoredInterfaces = settings.monitoredInterfaces || {};
            const hiddenInterfaces = settings.hiddenInterfaces || {};

            if (!ARUBA_TOKEN || !ARUBA_URL) {
                // Simulation mode if no credentials
                return this.simulateData();
            }

            // Real API Call to SilverPeak Orchestrator
            const response = await axios.get(`${ARUBA_URL}/gms/rest/appliance`, {
                headers: { 'X-Auth-Token': ARUBA_TOKEN.trim() }
            });

            const rawData = response.data;
            const neIds = rawData.map(app => app.id || app.neId || app.nePk).filter(Boolean);

            // Fetch Throughput Stats for all appliances (Last 10 minutes)
            let throughputMap = {};
            try {
                const now = Date.now();
                const startTime = now - 600000;
                const endTime = now;
                const statsResponse = await axios.post(`${ARUBA_URL}/gms/rest/stats/aggregate/interface?granularity=minute&startTime=${startTime}&endTime=${endTime}`, {
                    neIds: neIds
                }, { 
                    headers: { 'X-Auth-Token': ARUBA_TOKEN.trim() },
                    timeout: 15000 
                });
                
                const statsData = statsResponse.data || {};
                


                neIds.forEach(id => {
                    const siteStats = statsData[id] || {};
                    throughputMap[id] = {};
                    Object.keys(siteStats).forEach(ifName => {
                        const metrics = siteStats[ifName] || {};
                        const rxPoints = metrics.AVG_BW_RX || [];
                        const txPoints = metrics.AVG_BW_TX || [];
                        
                        // Get the last NON-ZERO data point if possible, or just the last one
                        const lastIn = rxPoints.length > 0 ? rxPoints[rxPoints.length - 1] : 0;
                        const lastOut = txPoints.length > 0 ? txPoints[txPoints.length - 1] : 0;

                        throughputMap[id][ifName] = { in: lastIn, out: lastOut };
                    });
                });


            } catch (err) {
                console.error('[Aruba] Error al obtener estadísticas de throughput:', err.message);
            }

            // Map the SilverPeak appliance data to our dashboard structure
            const mappedData = [];

            for (const app of rawData) {
                const applianceId = app.id || app.neId || app.nePk;
                if (!applianceId) continue;

                const hostName = app.hostName || app.site || '';
                if (PAUSED_SITES.includes(hostName) || PAUSED_SITES.includes(applianceId)) {
                    continue;
                }



                let status = 'Desconocido';
                if (app.state === 1) status = 'Operativo';
                else if (app.state === 2) status = 'Caído';
                else status = 'Con enlaces caídos';

                // Fetch Interfaces for this appliance (using the specific working endpoint)
                let interfaces = [];
                const path = `/gms/rest/interfaceState/${applianceId}?cached=false`;

                try {
                    const ifResponse = await axios.get(`${ARUBA_URL}${path}`, {
                        headers: { 'X-Auth-Token': ARUBA_TOKEN.trim() },
                        timeout: 10000
                    });

                    const data = ifResponse.data;
                    const ifInfo = data.ifInfo || [];
                    

                    if (Array.isArray(ifInfo)) {
                        // Map all interfaces for now to see what's inside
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
                    console.error(`[Aruba] Error interfaces ${app.hostName}: ${ifError.message}`);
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
                    // Si no hay enlaces filtrados o no pudimos obtener interfaces
                    calculatedStatus = 'Caído';
                    
                    // Solo si realmente no pudimos obtener info de interfaces, miramos el estado general
                    // pero priorizamos el estado de "Caído" si sabemos que no hay links
                    if (interfaces.length === 0 && app.state === 2) {
                        calculatedStatus = 'Caído';
                    }
                }

                // ── Tunnel metrics: latency + packet loss ────────────────
                const tunnelMetrics = await fetchTunnelMetrics(applianceId);

                // ── Bandwidth: sum only monitored/filtered interfaces ───────────────────────
                const totalInBps  = toCheck.reduce((s, i) => s + (i.inBps  || 0), 0);
                const totalOutBps = toCheck.reduce((s, i) => s + (i.outBps || 0), 0);

                // ── Latency fallback when link is fully down ─────────────────
                const latencyDisplay     = tunnelMetrics.latency !== null
                    ? `${tunnelMetrics.latency} ms`
                    : (calculatedStatus === 'Caído' ? 'Sin respuesta' : 'N/A');
                const packetLossDisplay  = tunnelMetrics.packetLoss !== null
                    ? `${tunnelMetrics.packetLoss}%`
                    : (calculatedStatus === 'Caído' ? '100%' : 'N/A');

                // ── Resolve custom aliases for monitored interfaces ─────────────────
                const siteCustomNames = (settings.customNames || {})[applianceId] || {};
                const monitoredIfaces = toCheck.map(iface => ({
                    name: siteCustomNames[iface.name] || iface.name,
                    oper: iface.oper
                }));

                mappedData.push({
                    id: applianceId,
                    name: app.hostName || app.site || 'Sin Nombre',
                    status: calculatedStatus,
                    isp: app.model || 'N/A',
                    activeWanCount: activeLinks,
                    totalWanCount: totalLinks,
                    interfaces: interfaces,
                    monitoredIfaces,       // filtered + alias-resolved, used by notifications
                    // Telemetry for notifications
                    latency: latencyDisplay,
                    packetLoss: packetLossDisplay,
                    bandwidthRx: formatBandwidth(totalInBps),
                    bandwidthTx: formatBandwidth(totalOutBps),
                    lastUpdate: new Date()
                });

                // Small delay to avoid hammering the Orchestrator
                await new Promise(resolve => setTimeout(resolve, 150));
            }

            await this.checkStatusChanges(mappedData);
            await this.saveToCache(mappedData);
            eventBus.emit('wanUpdate', mappedData);
            return mappedData;
        } catch (error) {
            if (error.response && error.response.status === 401) {
                console.error('Aruba Auth Error (401): Verifique el TOKEN y que la IP del servidor esté permitida en el Orchestrator.');
                console.error('Detalle:', error.response.data);
            } else {
                console.error('Error fetching Aruba WAN Status:', error.message);
            }
            return await this.readFromCache();
        }
    },

    simulateData() {
        const updated = MOCK_DATA.map(site => {
            site.lastUpdate = new Date();
            return site;
        });

        this.checkStatusChanges(updated);
        this.saveToCache(updated);
        eventBus.emit('wanUpdate', updated);
        return updated;
    },

    async checkStatusChanges(currentData) {
        currentData.forEach(site => {
            const previous = previousState[site.id];
            if (previous && previous !== site.status) {
                console.log(`[Aruba] 🔔 Cambio de estado: ${site.name} → ${previous} ➜ ${site.status}`);
                notificationService.notifyStatusChange(site, previous);
            }
            previousState[site.id] = site.status;
        });
    },

    async saveToCache(data) {
        try {
            await jsonfile.writeFile(CACHE_FILE, data, { spaces: 2 });
        } catch (err) {
            // Silently fail cache if folder not ready
        }
    },

    async readFromCache() {
        try {
            return await jsonfile.readFile(CACHE_FILE);
        } catch (err) {
            return MOCK_DATA;
        }
    },

    async saveSettings(settings) {
        try {
            await jsonfile.writeFile(SETTINGS_FILE, settings, { spaces: 2 });
            return true;
        } catch (err) {
            console.error('Error saving UI settings:', err);
            return false;
        }
    },

    async readSettings() {
        try {
            return await jsonfile.readFile(SETTINGS_FILE);
        } catch (err) {
            // Return empty settings if file doesn't exist
            return { hiddenInterfaces: {}, customNames: {} };
        }
    },

    startMonitoring() {
        if (monitoringActive) return;
        console.log('[Aruba] 🟢 Monitor WAN iniciado (ciclo cada 1 minuto)');
        cron.schedule('*/1 * * * *', async () => { await this.fetchWanStatus(); });
        monitoringActive = true;
        this.fetchWanStatus();
    }
};

module.exports = orchestratorService;
