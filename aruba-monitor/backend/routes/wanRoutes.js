const express = require('express');
const router = express.Router();
const orchestratorService = require('../services/orchestratorService');
const logger = require('../utils/logger');

let activeClients = 0;

// GET /api/wan/status
router.get('/status', async (req, res, next) => {
    try {
        const data = await orchestratorService.fetchWanStatus();
        res.json(data);
    } catch (err) {
        logger.error('API', `Error en GET /api/wan/status: ${err.message}`);
        next(err);
    }
});

// GET /api/wan/stream (SSE)
router.get('/stream', (req, res, next) => {
    try {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders();

        activeClients++;
        logger.info('API', `Cliente SSE conectado. Total conectados: ${activeClients}`);

        const onUpdate = (data) => {
            res.write(`data: ${JSON.stringify(data)}\n\n`);
        };

        orchestratorService.eventBus.on('wanUpdate', onUpdate);

        req.on('close', () => {
            activeClients = Math.max(0, activeClients - 1);
            logger.info('API', `Cliente SSE desconectado. Total conectados: ${activeClients}`);
            orchestratorService.eventBus.removeListener('wanUpdate', onUpdate);
            res.end();
        });
    } catch (err) {
        logger.error('API', `Error en GET /api/wan/stream: ${err.message}`);
        next(err);
    }
});

// GET /api/wan/settings
router.get('/settings', async (req, res, next) => {
    try {
        const settings = await orchestratorService.readSettings();
        res.json(settings);
    } catch (err) {
        logger.error('API', `Error en GET /api/wan/settings: ${err.message}`);
        next(err);
    }
});

// POST /api/wan/settings
router.post('/settings', async (req, res, next) => {
    try {
        const success = await orchestratorService.saveSettings(req.body);
        if (success) {
            res.json({ message: 'Settings saved' });
        } else {
            res.status(400).json({ error: 'Parámetros de configuración inválidos o fallo al escribir archivo.' });
        }
    } catch (err) {
        logger.error('API', `Error en POST /api/wan/settings: ${err.message}`);
        next(err);
    }
});

module.exports = {
    router,
    getSseClientsCount: () => activeClients
};
