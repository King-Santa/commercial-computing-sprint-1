const mysql = require('mysql2/promise');

async function migrate() {
    const pool = mysql.createPool({
        host: 'localhost',
        user: 'root',
        password: '',
        database: 'nestle_creditguard'
    });

    try {
        console.log("Starting migration...");
        
        await pool.query("SET sql_mode = '';");
        
        try {
            await pool.query("ALTER TABLE orders MODIFY COLUMN due_date TIMESTAMP NULL");
            console.log("Made due_date nullable to prevent errors...");
        } catch(e) {}
        
        await pool.query("ALTER TABLE orders MODIFY COLUMN status ENUM('pending', 'unpaid', 'partial', 'paid', 'overdue') DEFAULT 'unpaid'");
        console.log("Expanded enum to allow transition...");
        
        await pool.query("UPDATE orders SET status = 'unpaid' WHERE status = 'pending'");
        console.log("Updated pending to unpaid...");
        
        await pool.query("ALTER TABLE orders MODIFY COLUMN status ENUM('unpaid', 'partial', 'paid', 'overdue') DEFAULT 'unpaid'");
        console.log("Locked enum to new values...");
        
        // Add paid_amount if not exists
        try {
            await pool.query("ALTER TABLE orders ADD COLUMN paid_amount DECIMAL(10,2) DEFAULT 0.00 AFTER total_amount");
            console.log("Added paid_amount column...");
        } catch (e) {
            if (e.code !== 'ER_DUP_FIELDNAME') throw e;
            console.log("paid_amount column already exists.");
        }

        await pool.query(`
            CREATE TABLE IF NOT EXISTS payment_allocations (
                id INT AUTO_INCREMENT PRIMARY KEY,
                payment_id INT NOT NULL,
                order_id INT NOT NULL,
                allocated_amount DECIMAL(10,2) NOT NULL,
                allocation_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE CASCADE,
                FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
            )
        `);
        console.log("Created payment_allocations table...");
        
        console.log("Migration completed successfully!");
    } catch (err) {
        console.error("Migration failed:", err);
    } finally {
        pool.end();
    }
}

migrate();
