const pool = require('./backend/db');

(async () => {
    try {
        const [rows] = await pool.query('SELECT * FROM retailers ORDER BY created_at DESC LIMIT 5');
        console.log('Last 5 Retailers:');
        console.log(JSON.stringify(rows, null, 2));
        process.exit(0);
    } catch (err) {
        console.error(err);
        process.exit(1);
    }
})();
