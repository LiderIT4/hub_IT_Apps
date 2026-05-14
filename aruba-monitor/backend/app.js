require('dotenv').config({ override: true });
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const path = require('path');

const orchestratorService = require('./services/orchestratorService');
const wanRoutes = require('./routes/wanRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(helmet({
    contentSecurityPolicy: false, // For development and SSE
}));
app.use(cors());
app.use(compression());
app.use(express.json());

// Base path for Aruba Monitor
const baseRoute = '';

// Serve frontend static files
app.use(baseRoute, express.static(path.join(__dirname, '../frontend/dist')));

// Routes
app.use(`${baseRoute}/api/wan`, wanRoutes);

// Health Check
app.get(`${baseRoute}/health`, (req, res) => {
    res.json({ status: 'UP', service: 'Aruba WAN Monitor' });
});

// Fallback for React Router (Single Page App)
app.use((req, res, next) => {
    if (req.path.startsWith(baseRoute)) {
        res.sendFile(path.join(__dirname, '../frontend/dist', 'index.html'));
    } else {
        next();
    }
});

// Start Cron Jobs for Monitoring
orchestratorService.startMonitoring();

app.listen(PORT, () => {
    console.log(`Aruba WAN Monitor Backend running on port ${PORT}`);
    console.log(`Base URL: http://localhost:${PORT}${baseRoute}`);
});
