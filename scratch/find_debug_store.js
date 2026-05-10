const pool = require('../backend/db');

(async () => {
    try {
        const [rows] = await pool.query("SELECT * FROM retailers WHERE store_name LIKE 'Test Debug Store%'");
        console.log('Matching Stores:', JSON.stringify(rows, null, 2));
        process.exit(0);
    } catch (err) {
        console.error(err);
        process.exit(1);
    }
})();
