require('dotenv').config({ override: true });
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const path = require('path');

const logger = require('./utils/logger');
const orchestratorService = require('./services/orchestratorService');
const wanRoutes = require('./routes/wanRoutes');

const app = express();
const PORT = process.env.PORT || 3000;
const startTime = Date.now();
const appVersion = '1.1.0';

// Middleware
app.use(helmet({
    contentSecurityPolicy: false, // Required for development and SSE streams
}));
app.use(cors());
app.use(compression());
app.use(express.json());

// Base path for Aruba Monitor
const baseRoute = '';

// Serve frontend static files
app.use(baseRoute, express.static(path.join(__dirname, '../frontend/dist')));

// Routes - WAN API
app.use(`${baseRoute}/api/wan`, wanRoutes.router);

// Health Check - Basic
app.get(`${baseRoute}/health`, (req, res) => {
    res.json({ status: 'UP', service: 'Aruba WAN Monitor' });
});

// Helper for human-readable uptime
function getReadableUptime() {
    const seconds = Math.floor((Date.now() - startTime) / 1000);
    const d = Math.floor(seconds / (3600 * 24));
    const h = Math.floor((seconds % (3600 * 24)) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);

    const parts = [];
    if (d > 0) parts.push(`${d}d`);
    if (h > 0) parts.push(`${h}h`);
    if (m > 0) parts.push(`${m}m`);
    parts.push(`${s}s`);
    return parts.join(' ');
}

// Health Check - Detailed Advanced Diagnostics
app.get(`${baseRoute}/health/details`, (req, res) => {
    try {
        const diagnostics = orchestratorService.getDiagnostics();
        const mem = process.memoryUsage();
        const toMB = (b) => `${Math.round(b / 1024 / 1024)}MB`;

        const healthDetails = {
            status: 'UP',
            version: appVersion,
            uptime: getReadableUptime(),
            orchestratorConnection: diagnostics.orchestratorConnection,
            lastQueryTime: diagnostics.lastQueryTime,
            lastCronDurationMs: diagnostics.lastCronDurationMs,
            sseClientsConnected: wanRoutes.getSseClientsCount(),
            memoryUsage: {
                rss: toMB(mem.rss),
                heapTotal: toMB(mem.heapTotal),
                heapUsed: toMB(mem.heapUsed),
                external: toMB(mem.external)
            },
            systemStatus: diagnostics.watchdog.status === 'OK' && diagnostics.lastFetchSuccessful ? 'OK' : 'WARNING',
            watchdog: diagnostics.watchdog
        };

        res.json(healthDetails);
    } catch (err) {
        logger.error('SERVER', `Error generando health details: ${err.message}`);
        res.status(500).json({ error: 'Error al generar detalles de diagnóstico.' });
    }
});

// Fallback for React Router (Single Page App)
app.use((req, res, next) => {
    if (req.path.startsWith(baseRoute)) {
        res.sendFile(path.join(__dirname, '../frontend/dist', 'index.html'));
    } else {
        next();
    }
});

// Express Centralized Error Handling Middleware
app.use((err, req, res, next) => {
    logger.error('SERVER', `Excepción no controlada en la ruta [${req.method}] ${req.path}`, {
        message: err.message,
        stack: err.stack
    });
    res.status(500).json({ error: 'Fallo interno del servidor' });
});

// Start Cron Jobs for Monitoring
logger.info('SERVER', `Iniciando Aruba WAN Monitor Versión ${appVersion}...`);
orchestratorService.startMonitoring();

app.listen(PORT, () => {
    logger.info('SERVER', `🚀 Servidor activo en puerto ${PORT}`);
});
