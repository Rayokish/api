const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, '../routes/status.json');

module.exports = function requestCounter(req, res, next) {
    // Skip the health-check self-pings so the counter stays clean
    const isSelfPing =
        req.headers['user-agent']?.includes('axios') ||
        req.ip === '127.0.0.1' ||
        req.ip === '::1' ||
        req.ip === '::ffff:127.0.0.1';

    // Skip the status endpoint itself (avoid infinite feedback)
    const isStatusEndpoint = req.path === '/status' || req.path === '/runtime';

    if (!isSelfPing && !isStatusEndpoint) {
        try {
            if (fs.existsSync(DATA_FILE)) {
                const raw = fs.readFileSync(DATA_FILE, 'utf8');
                const stats = JSON.parse(raw);
                stats.totalRequests = (stats.totalRequests || 0) + 1;
                stats.lastUpdated = stats.lastUpdated || Date.now();

                const tmp = DATA_FILE + '.tmp';
                fs.writeFileSync(tmp, JSON.stringify(stats, null, 2));
                fs.renameSync(tmp, DATA_FILE);
            }
        } catch (err) {
            // Never crash the request if counting fails
            console.error('requestCounter error:', err.message);
        }
    }

    next();
};
