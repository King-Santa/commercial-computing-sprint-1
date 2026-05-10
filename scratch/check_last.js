const pool = require('./backend/db');
const fs = require('fs');

(async () => {
    try {
        const [rows] = await pool.query('SELECT * FROM retailers ORDER BY id DESC LIMIT 1');
        fs.writeFileSync('scratch/last_retailer.json', JSON.stringify(rows[0], null, 2));
        process.exit(0);
    } catch (err) {
        console.error(err);
        process.exit(1);
    }
})();
