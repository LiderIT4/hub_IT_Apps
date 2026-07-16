const axios = require('axios');
const logger = require('../utils/logger');

// Configuration from environment variables
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID   = process.env.TELEGRAM_CHAT_ID;
const TEAMS_WEBHOOK_URL  = process.env.TEAMS_WEBHOOK_URL;
const GOOGLE_CHAT_WEBHOOK_URL = process.env.GOOGLE_CHAT_WEBHOOK_URL;

// Helper: split monitored interfaces into active / down
function getIfaceLists(site) {
    const ifaces = site.monitoredIfaces || [];
    return {
        activeList: ifaces.filter(i => i.oper),
        downList:   ifaces.filter(i => !i.oper)
    };
}

// Helper: format duration in human-readable format
function formatDuration(ms) {
    if (ms === undefined || ms === null || isNaN(ms)) return 'N/A';
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 0) {
        return `${days} ${days === 1 ? 'día' : 'días'} y ${hours % 24} ${hours % 24 === 1 ? 'hora' : 'horas'}`;
    }
    if (hours > 0) {
        return `${hours} ${hours === 1 ? 'hora' : 'horas'} y ${minutes % 60} ${minutes % 60 === 1 ? 'minuto' : 'minutos'}`;
    }
    if (minutes > 0) {
        return `${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`;
    }
    return 'menos de un minuto';
}

// Helper: plain-text interface summary (Telegram / Teams / Fallbacks)
function buildIfaceText(site) {
    const { activeList, downList } = getIfaceLists(site);

    if (site.status === 'Operativo') {
        return 'Todas las interfaces monitorizadas se encuentran activas.';
    }

    let text = '';
    if (activeList.length > 0) {
        text += '*Interfaces activas:*\n' + activeList.map(i => '  ✔ ' + i.name).join('\n') + '\n\n';
    }
    if (site.status === 'Caído') {
        text += 'No hay interfaces monitorizadas activas.\n\n';
    }
    if (downList.length > 0) {
        text += '*Interfaces caídas:*\n' + downList.map(i => '  ✖ ' + i.name).join('\n');
    }
    return text.trim();
}

const notificationService = {
    /**
     * Sends an alert when a WAN link status changes.
     * @param {Object} site      The site object with current data (includes monitoredIfaces)
     * @param {String} oldStatus Previous status string
     * @param {Number} elapsedMs Time spent in the previous status
     */
    async notifyStatusChange(site, oldStatus, elapsedMs) {
        logger.info('NOTIF', `🔔 Alerta: ${site.name} cambió de ${oldStatus} → ${site.status}. Duración estado anterior: ${formatDuration(elapsedMs)}`);

        if (TELEGRAM_BOT_TOKEN && TELEGRAM_CHAT_ID) {
            await this.sendToTelegram(this.formatPlainText(site, oldStatus, elapsedMs));
        }
        if (TEAMS_WEBHOOK_URL) {
            await this.sendToTeams(site, oldStatus, elapsedMs);
        }
        if (GOOGLE_CHAT_WEBHOOK_URL) {
            await this.sendToGoogleChat(site, oldStatus, elapsedMs);
        }
    },

    // Formatters

    formatPlainText(site, oldStatus, elapsedMs) {
        const emoji = site.status === 'Operativo' ? '✅' : site.status === 'Caído' ? '🚨' : '⚠️';
        const testBanner = site.isTest ? '⚠️ *NOTIFICACIÓN DE PRUEBA — NO ES UN EVENTO REAL* ⚠️\n\n' : '';
        const ifaceSummary = buildIfaceText(site);
        const availabilityPct = site.totalWanCount > 0 ? Math.round((site.activeWanCount / site.totalWanCount) * 100) : (site.status === 'Operativo' ? 100 : 0);
        const elapsedText = elapsedMs !== undefined ? `Hace ${formatDuration(elapsedMs)}` : 'N/A';

        return testBanner +
               `${emoji} *ARUBA WAN ALERT*\n\n` +
               `*Sede:* ${site.name}\n` +
               `*Estado:* ${site.status} (era ${oldStatus})\n` +
               `*ISP:* ${site.isp}\n` +
               `*Disponibilidad:* ${site.activeWanCount} / ${site.totalWanCount} enlaces (${availabilityPct}%)\n` +
               `*Latencia:* ${site.latency ?? 'N/A'}\n` +
               `*Pérdida:* ${site.packetLoss ?? 'N/A'}\n` +
               `*Tráfico Rx:* ${site.bandwidthRx ?? 'N/A'} | *Tx:* ${site.bandwidthTx ?? 'N/A'}\n` +
               `*Último cambio:* ${elapsedText}\n\n` +
               ifaceSummary + '\n\n' +
               `*Hora:* ${new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' })}`;
    },

    // Google Chat

    async sendToGoogleChat(site, oldStatus, elapsedMs) {
        try {
            const isDown      = site.status === 'Caído';
            const isRecovered = site.status === 'Operativo';

            const headerColor = isDown ? '#B71C1C' : isRecovered ? '#1B5E20' : '#F57F17';
            const headerEmoji = isDown ? '🚨' : isRecovered ? '✅' : '⚠️';
            const statusLabel = `${headerEmoji} ${site.status} (era ${oldStatus})`;
            
            const availabilityPct = site.totalWanCount > 0 ? Math.round((site.activeWanCount / site.totalWanCount) * 100) : (site.status === 'Operativo' ? 100 : 0);
            const linksLine   = `${site.activeWanCount ?? '?'} / ${site.totalWanCount ?? '?'} activos (${availabilityPct}%)`;
            const elapsedText = elapsedMs !== undefined ? `Hace ${formatDuration(elapsedMs)}` : 'N/A';

            const { activeList, downList } = getIfaceLists(site);
            const ifaceWidgets = [];

            if (isRecovered) {
                ifaceWidgets.push({
                    decoratedText: {
                        text: 'Todas las interfaces monitorizadas se encuentran activas.',
                        startIcon: { materialIcon: { name: 'check_circle', fill: true } }
                    }
                });
            } else {
                if (activeList.length > 0) {
                    ifaceWidgets.push({
                        decoratedText: {
                            topLabel: 'Interfaces activas',
                            text: activeList.map(i => `✔ ${i.name}`).join('\n'),
                            startIcon: { materialIcon: { name: 'wifi', fill: true } }
                        }
                    });
                }
                if (isDown) {
                    ifaceWidgets.push({
                        decoratedText: {
                            text: 'No hay interfaces monitorizadas activas.',
                            startIcon: { materialIcon: { name: 'wifi_off', fill: true } }
                        }
                    });
                }
                if (downList.length > 0) {
                    ifaceWidgets.push({
                        decoratedText: {
                            topLabel: 'Interfaces caídas',
                            text: downList.map(i => `✖ ${i.name}`).join('\n'),
                            startIcon: { materialIcon: { name: 'signal_wifi_bad', fill: true } }
                        }
                    });
                }
            }

            const testSection = site.isTest ? [{
                widgets: [{
                    decoratedText: {
                        text: '<b><font color="#E65100">⚠️ NOTIFICACIÓN DE PRUEBA — NO ES UN EVENTO REAL ⚠️</font></b>',
                        startIcon: { materialIcon: { name: 'science', fill: true } }
                    }
                }]
            }] : [];

            const payload = {
                cardsV2: [{
                    cardId: `alert-${site.id}-${Date.now()}`,
                    card: {
                        header: {
                            title: `${headerEmoji} ARUBA WAN ALERT`,
                            subtitle: site.name,
                            imageUrl: 'https://www.arubanetworks.com/favicon.ico',
                            imageType: 'CIRCLE'
                        },
                        sections: [
                            ...testSection,
                            {
                                header: 'Estado del Enlace',
                                collapsible: false,
                                widgets: [
                                    {
                                        decoratedText: {
                                            topLabel: 'Estado',
                                            text: `<font color="${headerColor}"><b>${statusLabel}</b></font>`,
                                            startIcon: { materialIcon: { name: isDown ? 'dangerous' : isRecovered ? 'check_circle' : 'warning', fill: true } }
                                        }
                                    },
                                    {
                                        decoratedText: {
                                            topLabel: 'ISP / Modelo',
                                            text: site.isp ?? 'N/A',
                                            startIcon: { materialIcon: { name: 'router', fill: true } }
                                        }
                                    },
                                    {
                                        decoratedText: {
                                            topLabel: 'Enlaces WAN',
                                            text: linksLine,
                                            startIcon: { materialIcon: { name: 'cable', fill: true } }
                                        }
                                    },
                                    {
                                        decoratedText: {
                                            topLabel: 'Último cambio (Duración del estado anterior)',
                                            text: elapsedText,
                                            startIcon: { materialIcon: { name: 'history', fill: true } }
                                        }
                                    }
                                ]
                            },
                            {
                                header: 'Interfaces Monitorizadas',
                                collapsible: false,
                                widgets: ifaceWidgets.length > 0 ? ifaceWidgets : [{
                                    decoratedText: {
                                        text: 'Sin información de interfaces.',
                                        startIcon: { materialIcon: { name: 'info', fill: true } }
                                    }
                                }]
                            },
                            {
                                header: 'Telemetría del Enlace',
                                collapsible: false,
                                widgets: [
                                    {
                                        columns: {
                                            columnItems: [
                                                {
                                                    horizontalSizeStyle: 'FILL_AVAILABLE_SPACE',
                                                    widgets: [{
                                                        decoratedText: {
                                                            topLabel: 'Latencia',
                                                            text: `<b>${site.latency ?? 'N/A'}</b>`,
                                                            startIcon: { materialIcon: { name: 'timer', fill: true } }
                                                        }
                                                    }]
                                                },
                                                {
                                                    horizontalSizeStyle: 'FILL_AVAILABLE_SPACE',
                                                    widgets: [{
                                                        decoratedText: {
                                                            topLabel: 'Pérdida de paquetes',
                                                            text: `<b>${site.packetLoss ?? 'N/A'}</b>`,
                                                            startIcon: { materialIcon: { name: 'network_check', fill: true } }
                                                        }
                                                    }]
                                                }
                                            ]
                                        }
                                    },
                                    {
                                        columns: {
                                            columnItems: [
                                                {
                                                    horizontalSizeStyle: 'FILL_AVAILABLE_SPACE',
                                                    widgets: [{
                                                        decoratedText: {
                                                            topLabel: 'Tráfico Rx (entrada)',
                                                            text: `<b>${site.bandwidthRx ?? '0 bps'}</b>`,
                                                            startIcon: { materialIcon: { name: 'arrow_downward', fill: true } }
                                                        }
                                                    }]
                                                },
                                                {
                                                    horizontalSizeStyle: 'FILL_AVAILABLE_SPACE',
                                                    widgets: [{
                                                        decoratedText: {
                                                            topLabel: 'Tráfico Tx (salida)',
                                                            text: `<b>${site.bandwidthTx ?? '0 bps'}</b>`,
                                                            startIcon: { materialIcon: { name: 'arrow_upward', fill: true } }
                                                        }
                                                    }]
                                                }
                                            ]
                                        }
                                    }
                                ]
                            },
                            {
                                widgets: [{
                                    decoratedText: {
                                        topLabel: 'Hora del evento',
                                        text: new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' }),
                                        startIcon: { materialIcon: { name: 'schedule', fill: true } }
                                    }
                                }]
                            }
                        ]
                    }
                }]
            };

            await axios.post(GOOGLE_CHAT_WEBHOOK_URL, payload);
            logger.info('NOTIF', '[GoogleChat] Notificación enviada correctamente.');
        } catch (error) {
            logger.error('NOTIF', `[GoogleChat] Error al enviar notificación: ${error.response?.data || error.message}`);
            try {
                await axios.post(GOOGLE_CHAT_WEBHOOK_URL, { text: this.formatPlainText(site, oldStatus, elapsedMs) });
                logger.info('NOTIF', '[GoogleChat] Fallback de texto plano enviado.');
            } catch (e2) {
                logger.error('NOTIF', `[GoogleChat] Fallback falló: ${e2.message}`);
            }
        }
    },

    // Telegram

    async sendToTelegram(text) {
        try {
            await axios.post(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
                chat_id: TELEGRAM_CHAT_ID,
                text: text,
                parse_mode: 'Markdown'
            });
            logger.info('NOTIF', '[Telegram] Notificación enviada.');
        } catch (error) {
            logger.error('NOTIF', `[Telegram] Error: ${error.message}`);
        }
    },

    // Microsoft Teams

    async sendToTeams(site, oldStatus, elapsedMs) {
        try {
            const color = site.status === 'Operativo' ? '00B050' : site.status === 'Caído' ? 'FF0000' : 'FFC000';
            const { activeList, downList } = getIfaceLists(site);
            const availabilityPct = site.totalWanCount > 0 ? Math.round((site.activeWanCount / site.totalWanCount) * 100) : (site.status === 'Operativo' ? 100 : 0);
            const elapsedText = elapsedMs !== undefined ? `Hace ${formatDuration(elapsedMs)}` : 'N/A';

            const facts = [
                { name: 'ISP',                value: site.isp ?? 'N/A' },
                { name: 'Latencia',            value: site.latency ?? 'N/A' },
                { name: 'Pérdida de paquetes', value: site.packetLoss ?? 'N/A' },
                { name: 'Tráfico Rx',          value: site.bandwidthRx ?? '0 bps' },
                { name: 'Tráfico Tx',          value: site.bandwidthTx ?? '0 bps' },
                { name: 'Enlaces activos',      value: `${site.activeWanCount}/${site.totalWanCount} (${availabilityPct}%)` },
                { name: 'Último cambio',       value: elapsedText }
            ];

            if (site.status === 'Operativo') {
                facts.push({ name: 'Interfaces', value: 'Todas las monitorizadas activas ✔' });
            } else {
                if (activeList.length > 0) {
                    facts.push({ name: 'Interfaces activas', value: activeList.map(i => `✔ ${i.name}`).join(', ') });
                }
                if (site.status === 'Caído') {
                    facts.push({ name: 'Interfaces activas', value: 'Ninguna ✖' });
                }
                if (downList.length > 0) {
                    facts.push({ name: 'Interfaces caídas', value: downList.map(i => `✖ ${i.name}`).join(', ') });
                }
            }

            if (site.isTest) {
                facts.unshift({ name: '⚠️ PRUEBA', value: 'NOTIFICACIÓN DE PRUEBA — NO ES UN EVENTO REAL' });
            }

            facts.push({ name: 'Hora', value: new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' }) });

            const payload = {
                '@type': 'MessageCard',
                '@context': 'http://schema.org/extensions',
                themeColor: color,
                summary: `Alerta WAN: ${site.name}`,
                sections: [{
                    activityTitle: `📡 Aruba WAN: ${site.name}`,
                    activitySubtitle: `Estado: **${site.status}** (era ${oldStatus})`,
                    facts,
                    markdown: true
                }]
            };

            await axios.post(TEAMS_WEBHOOK_URL, payload);
            logger.info('NOTIF', '[Teams] Notificación enviada.');
        } catch (error) {
            logger.error('NOTIF', `[Teams] Error: ${error.message}`);
        }
    }
};

module.exports = notificationService;
