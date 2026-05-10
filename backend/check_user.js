const pool = require('./db');

async function run() {
    try {
        const [users] = await pool.query("SELECT id, username FROM users WHERE username = 'avinash'");
        console.log("AVINASH_USERS:", JSON.stringify(users));
        
        if (users.length > 0) {
            const [retailers] = await pool.query("SELECT id, store_name FROM retailers WHERE distributor_id = ?", [users[0].id]);
            console.log("RETAILERS:", JSON.stringify(retailers));
        } else {
            console.log("RETAILERS: []");
        }
        
        const [prods] = await pool.query("SELECT id, name, price FROM products LIMIT 3");
        console.log("PRODUCTS:", JSON.stringify(prods));
        
        process.exit(0);
    } catch(e) {
        console.error(e);
        process.exit(1);
    }
}
run();
