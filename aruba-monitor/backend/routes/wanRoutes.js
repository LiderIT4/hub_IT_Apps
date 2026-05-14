const express = require('express');
const router = express.Router();
const orchestratorService = require('../services/orchestratorService');

// GET /api/wan/status
router.get('/status', async (req, res) => {
    const data = await orchestratorService.fetchWanStatus();
    res.json(data);
});

// GET /api/wan/stream (SSE)
router.get('/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const onUpdate = (data) => {
        res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    orchestratorService.eventBus.on('wanUpdate', onUpdate);

    req.on('close', () => {
        orchestratorService.eventBus.removeListener('wanUpdate', onUpdate);
        res.end();
    });
});

// GET /api/wan/settings
router.get('/settings', async (req, res) => {
    const settings = await orchestratorService.readSettings();
    res.json(settings);
});

// POST /api/wan/settings
router.post('/settings', async (req, res) => {
    const success = await orchestratorService.saveSettings(req.body);
    if (success) {
        res.json({ message: 'Settings saved' });
    } else {
        res.status(500).json({ error: 'Failed to save settings' });
    }
});

module.exports = router;
