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
        status: 'Degradado', 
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

const orchestratorService = {
    eventBus,

    async fetchWanStatus() {
        try {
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
                
                // DEBUG: Log stats for the first appliance to check structure
                if (neIds.length > 0) {
                    console.log(`[Aruba DEBUG] Raw Stats for ${neIds[0]}:`, JSON.stringify(statsData[neIds[0]] || {}).substring(0, 500));
                }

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

                if (neIds.length > 0) {
                    console.log(`[Aruba DEBUG] Processed Map for ${neIds[0]}:`, throughputMap[neIds[0]]);
                }
            } catch (err) {
                console.warn('[Aruba] Could not fetch throughput stats:', err.message);
                if (err.response) console.log('[Aruba DEBUG] Stats Error Body:', err.response.data);
            }

            // Map the SilverPeak appliance data to our dashboard structure
            const mappedData = [];

            for (const app of rawData) {
                const applianceId = app.id || app.neId || app.nePk;
                if (!applianceId) continue;

                // DEBUG: Log ID being used
                if (app.hostName.includes('NOGAL')) {
                    console.log(`[Aruba DEBUG] Using applianceId: ${applianceId} for ${app.hostName}`);
                }

                let status = 'Desconocido';
                if (app.state === 1) status = 'Operativo';
                else if (app.state === 2) status = 'Caído';
                else status = 'Degradado';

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
                    
                    if (app.hostName.includes('NOGAL')) {
                        console.log(`[Aruba DEBUG] ifInfo for ${app.hostName}:`, JSON.stringify(ifInfo).substring(0, 1000));
                    }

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
                    console.warn(`Error fetching interfaces for ${app.hostName}: ${ifError.message}`);
                }

                // Determine Appliance Health based on WAN link status
                let calculatedStatus = 'Caído';
                const activeLinks = interfaces.filter(l => l.oper === true).length;
                const totalLinks = interfaces.length;

                if (totalLinks > 0 && activeLinks > 0) {
                    if (activeLinks === totalLinks) {
                        calculatedStatus = 'Operativo';
                    } else {
                        calculatedStatus = 'Degradado';
                    }
                } else {
                    // Si no hay enlaces o ninguno está activo, está CAIDO para el NOC
                    calculatedStatus = 'Caído';
                    
                    // Solo si realmente no pudimos obtener info de interfaces, miramos el estado general
                    // pero priorizamos el estado de "Caído" si sabemos que no hay links
                    if (totalLinks === 0 && app.state === 2) {
                        calculatedStatus = 'Caído';
                    }
                }

                mappedData.push({
                    id: applianceId,
                    name: app.hostName || app.site || 'Sin Nombre',
                    status: calculatedStatus,
                    isp: app.model || 'N/A',
                    activeWanCount: activeLinks,
                    totalWanCount: totalLinks,
                    interfaces: interfaces,
                    lastUpdate: new Date()
                });

                // Small delay to avoid hammering the Orchestrator
                await new Promise(resolve => setTimeout(resolve, 100));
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

            // If we have a previous state and the status changed
            if (previous && previous !== site.status) {
                notificationService.notifyStatusChange(site, previous);
            }

            // Update tracking state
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

        console.log('Starting Aruba Monitoring Task (every 1 minute)');
        cron.schedule('*/1 * * * *', async () => {
            console.log('Running scheduled WAN check...');
            await this.fetchWanStatus();
        });

        monitoringActive = true;
        // Initial fetch
        this.fetchWanStatus();
    }
};

module.exports = orchestratorService;
