const fs = require('fs');
const path = require('path');

const LOG_DIR = path.join(__dirname, '../logs');
const LOG_FILE = path.join(LOG_DIR, 'app.log');

// Ensure log directory exists
try {
    if (!fs.existsSync(LOG_DIR)) {
        fs.mkdirSync(LOG_DIR, { recursive: true });
    }
} catch (err) {
    console.error('[Logger Init Error] Failed to create logs directory:', err.message);
}

function writeLog(level, category, message, meta = null) {
    const timestamp = new Date().toISOString();
    const logEntry = {
        timestamp,
        level,
        category,
        message,
        ...(meta ? { metadata: meta } : {})
    };

    const logString = JSON.stringify(logEntry);
    
    // Print to console formatted nicely
    const consoleMsg = `[${timestamp}] [${level}] [${category}] ${message}` + (meta ? ` | ${JSON.stringify(meta)}` : '');
    if (level === 'ERROR') {
        console.error(consoleMsg);
    } else if (level === 'WARN') {
        console.warn(consoleMsg);
    } else {
        console.log(consoleMsg);
    }

    // Append to app.log file
    try {
        fs.appendFileSync(LOG_FILE, logString + '\n', 'utf8');
    } catch (err) {
        console.error('[Logger File Error] Failed to write to log file:', err.message);
    }
}

const logger = {
    info(category, message, meta = null) {
        writeLog('INFO', category, message, meta);
    },
    warn(category, message, meta = null) {
        writeLog('WARN', category, message, meta);
    },
    error(category, message, meta = null) {
        writeLog('ERROR', category, message, meta);
    }
};

module.exports = logger;
