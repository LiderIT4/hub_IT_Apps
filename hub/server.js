const express = require('express');
const path = require('path');
const { createProxyMiddleware } = require('http-proxy-middleware');
const app = express();
const port = 3000;

// Proxy for Aruba Monitor
app.use('/aruba', createProxyMiddleware({
    target: 'http://localhost:3002',
    changeOrigin: true,
    ws: true, // Support for SSE/WebSockets
}));

app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(port, () => {
    console.log(`
🚀 Dashboard IT "Su Presencia" activo: http://localhost:${port}
    `);
});
