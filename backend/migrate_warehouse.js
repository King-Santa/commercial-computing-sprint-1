const pool = require('./db');

async function migrate() {
    try {
        console.log("Starting Warehouse Migration...");

        // Create inventory table
        await pool.query(`
            CREATE TABLE IF NOT EXISTS inventory (
                id INT AUTO_INCREMENT PRIMARY KEY,
                product_id INT NOT NULL,
                distributor_id INT NOT NULL,
                stock_on_hand INT DEFAULT 0,
                batch_expiry DATE NULL,
                daily_demand DECIMAL(10,2) DEFAULT 0.00,
                last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
                FOREIGN KEY (distributor_id) REFERENCES users(id) ON DELETE CASCADE,
                UNIQUE KEY unique_prod_dist (product_id, distributor_id)
            )
        `);
        console.log("Created inventory table.");

        // Fetch all distributors
        const [distributors] = await pool.query('SELECT id FROM users WHERE role = "distributor"');
        const [products] = await pool.query('SELECT id, stock FROM products');

        let seededCount = 0;

        // Seed inventory for each distributor and product
        for (let dist of distributors) {
            for (let prod of products) {
                // Check if exists
                const [existing] = await pool.query('SELECT id FROM inventory WHERE product_id = ? AND distributor_id = ?', [prod.id, dist.id]);
                
                if (existing.length === 0) {
                    // Randomize stock, expiry, and demand
                    const stock = Math.floor(Math.random() * 500) + 50; // 50 to 550
                    
                    // Expiry between 14 days and 180 days from now
                    const expiryDays = Math.floor(Math.random() * 166) + 14; 
                    const expiryDate = new Date();
                    expiryDate.setDate(expiryDate.getDate() + expiryDays);
                    const formattedExpiry = expiryDate.toISOString().split('T')[0];

                    // Daily demand between 1 and 25
                    const demand = (Math.random() * 24 + 1).toFixed(2);

                    await pool.query(
                        'INSERT INTO inventory (product_id, distributor_id, stock_on_hand, batch_expiry, daily_demand) VALUES (?, ?, ?, ?, ?)',
                        [prod.id, dist.id, stock, formattedExpiry, demand]
                    );
                    seededCount++;
                }
            }
        }

        console.log(`Seeded ${seededCount} inventory records.`);
        console.log("Migration completed successfully.");
        process.exit(0);

    } catch (err) {
        console.error("Migration failed:", err);
        process.exit(1);
    }
}

migrate();
