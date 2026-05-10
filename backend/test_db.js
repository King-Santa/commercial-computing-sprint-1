const pool = require('./db');

async function test() {
    try {
        const [rows] = await pool.query("SELECT COUNT(*) as count FROM payments");
        console.log("Payments count:", rows[0].count);
        process.exit(0);
    } catch(e) {
        console.error(e);
        process.exit(1);
    }
}
test();
