const logger = require('../utils/logger');
const notificationService = require('./notificationService');

let lastCronRun = Date.now();
let watchdogInterval = null;
let restartAttempts = 0;
const MAX_RESTART_ATTEMPTS = 3;
let isFailing = false;

const watchdogService = {
    /**
     * Called by the cron monitor task to report it is running.
     */
    ping() {
        lastCronRun = Date.now();
        isFailing = false;
        if (restartAttempts > 0) {
            logger.info('WATCHDOG', `Cron se ha recuperado. Intentos de reinicio restablecidos a 0.`);
            restartAttempts = 0;
        }
    },

    /**
     * Start the watchdog interval to supervise the cron monitoring task.
     * @param {Object} orchestratorService Reference to orchestratorService to restart it if needed
     */
    start(orchestratorService) {
        if (watchdogInterval) return;

        logger.info('WATCHDOG', 'Watchdog de monitoreo iniciado. Intervalo de supervisión: 30 segundos.');
        lastCronRun = Date.now();
        restartAttempts = 0;
        isFailing = false;

        watchdogInterval = setInterval(async () => {
            const inactiveTime = Date.now() - lastCronRun;

            // If cron hasn't executed for more than 2.5 minutes (150,000 ms)
            if (inactiveTime > 150000) {
                isFailing = true;
                restartAttempts++;
                logger.warn('WATCHDOG', `Se detectó inactividad del cron de monitoreo por ${Math.round(inactiveTime / 1000)}s. Intento de reinicio automático ${restartAttempts}/${MAX_RESTART_ATTEMPTS}...`);

                try {
                    // Log the recovery attempt and run the startMonitoring logic again
                    orchestratorService.restartMonitoring();
                } catch (err) {
                    logger.error('WATCHDOG', `Fallo al intentar reiniciar el monitoreo: ${err.message}`);
                }

                if (restartAttempts >= MAX_RESTART_ATTEMPTS) {
                    logger.error('WATCHDOG', `Cron inactivo persistente tras ${restartAttempts} intentos. Generando alerta crítica de sistema.`);
                    
                    const criticalSite = {
                        id: 'WATCHDOG_CRITICAL',
                        name: 'Watchdog - Servidor de Monitoreo',
                        status: 'Caído',
                        isp: 'N/A',
                        latency: 'N/A',
                        packetLoss: '100%',
                        bandwidthRx: '0 bps',
                        bandwidthTx: '0 bps',
                        activeWanCount: 0,
                        totalWanCount: 0,
                        isTest: false,
                        monitoredIfaces: []
                    };
                    
                    try {
                        // Notify channels of critical watchdog failure
                        await notificationService.notifyStatusChange(criticalSite, 'Operativo');
                    } catch (notifErr) {
                        logger.error('WATCHDOG', `Fallo al enviar notificación de alerta crítica: ${notifErr.message}`);
                    }
                }
            }
        }, 30000); // Check every 30 seconds
    },

    /**
     * Stop the watchdog supervisor.
     */
    stop() {
        if (watchdogInterval) {
            clearInterval(watchdogInterval);
            watchdogInterval = null;
            logger.info('WATCHDOG', 'Watchdog de monitoreo detenido.');
        }
    },

    /**
     * Get current status of the watchdog.
     */
    getStatus() {
        return {
            status: isFailing ? 'FAILING' : 'OK',
            lastCronRun: new Date(lastCronRun).toISOString(),
            restartAttempts,
            maxAttempts: MAX_RESTART_ATTEMPTS,
            secondsSinceLastRun: Math.round((Date.now() - lastCronRun) / 1000)
        };
    }
};

module.exports = watchdogService;
