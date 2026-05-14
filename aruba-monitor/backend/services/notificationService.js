const axios = require('axios');

// Configuration from environment variables
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const TEAMS_WEBHOOK_URL = process.env.TEAMS_WEBHOOK_URL;
const GOOGLE_CHAT_WEBHOOK_URL = process.env.GOOGLE_CHAT_WEBHOOK_URL;

const notificationService = {
    /**
     * Sends an alert when a WAN link status changes.
     * @param {Object} site The site object that changed
     * @param {String} oldStatus Previous status
     */
    async notifyStatusChange(site, oldStatus) {
        const message = this.formatStatusMessage(site, oldStatus);
        
        console.log(`[Notification] ${site.name} changed from ${oldStatus} to ${site.status}`);

        // Send to Telegram if configured
        if (TELEGRAM_BOT_TOKEN && TELEGRAM_CHAT_ID) {
            await this.sendToTelegram(message);
        }

        // Send to Microsoft Teams if configured
        if (TEAMS_WEBHOOK_URL) {
            await this.sendToTeams(site, oldStatus);
        }

        // Send to Google Chat if configured
        if (GOOGLE_CHAT_WEBHOOK_URL) {
            await this.sendToGoogleChat(message.replace(/\*/g, '')); // Google Chat uses different markdown or plain text
        }
    },

    formatStatusMessage(site, oldStatus) {
        const emoji = site.status === 'Operativo' ? '✅' : site.status === 'Caído' ? '🚨' : '⚠️';
        return `${emoji} *ARUBA WAN ALERT*\n\n` +
               `*Sede:* ${site.name}\n` +
               `*Estado:* ${site.status} (era ${oldStatus})\n` +
               `*ISP:* ${site.isp}\n` +
               `*Latencia:* ${site.latency}ms\n` +
               `*Pérdida:* ${site.packetLoss}%\n` +
               `*Hora:* ${new Date().toLocaleString()}`;
    },

    async sendToTelegram(text) {
        try {
            const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
            await axios.post(url, {
                chat_id: TELEGRAM_CHAT_ID,
                text: text,
                parse_mode: 'Markdown'
            });
            console.log('Telegram notification sent successfully.');
        } catch (error) {
            console.error('Error sending Telegram notification:', error.message);
        }
    },

    async sendToTeams(site, oldStatus) {
        try {
            const color = site.status === 'Operativo' ? '00FF00' : site.status === 'Caído' ? 'FF0000' : 'FFFF00';
            const payload = {
                "@type": "MessageCard",
                "@context": "http://schema.org/extensions",
                "themeColor": color,
                "summary": `Alerta WAN: ${site.name}`,
                "sections": [{
                    "activityTitle": `Aruba WAN: ${site.name} is ${site.status}`,
                    "activitySubtitle": `Previous status: ${oldStatus}`,
                    "facts": [
                        { "name": "ISP", "value": site.isp },
                        { "name": "Latency", "value": `${site.latency}ms` },
                        { "name": "Packet Loss", "value": `${site.packetLoss}%` },
                        { "name": "Timestamp", "value": new Date().toLocaleString() }
                    ],
                    "markdown": true
                }]
            };
            await axios.post(TEAMS_WEBHOOK_URL, payload);
            console.log('Teams notification sent successfully.');
        } catch (error) {
            console.error('Error sending Teams notification:', error.message);
        }
    },

    async sendToGoogleChat(text) {
        try {
            await axios.post(GOOGLE_CHAT_WEBHOOK_URL, { text: text });
            console.log('Google Chat notification sent successfully.');
        } catch (error) {
            console.error('Error sending Google Chat notification:', error.message);
        }
    }
};

module.exports = notificationService;
