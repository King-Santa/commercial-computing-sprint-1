const pool = require('./db');

async function migrate() {
    try {
        console.log("Adding last_warning_sent column to retailers table...");
        await pool.query('ALTER TABLE retailers ADD COLUMN last_warning_sent TIMESTAMP NULL');
        console.log("Migration successful.");
        process.exit(0);
    } catch (err) {
        if (err.code === 'ER_DUP_FIELDNAME') {
            console.log("Column already exists.");
            process.exit(0);
        } else {
            console.error("Migration failed:", err);
            process.exit(1);
        }
    }
}

migrate();
