const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('./db');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Ensure new table exists without requiring users to reset DB
pool.query(`
    CREATE TABLE IF NOT EXISTS payment_declarations (
        id INT AUTO_INCREMENT PRIMARY KEY,
        retailer_id INT NOT NULL,
        amount DECIMAL(10, 2) NOT NULL,
        status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
        declared_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (retailer_id) REFERENCES retailers(id) ON DELETE CASCADE
    )
`).catch(err => console.error("Failed to ensure payment_declarations table:", err));

// Ensure order_code column exists and update existing orders
pool.query('ALTER TABLE orders ADD COLUMN order_code VARCHAR(20) UNIQUE')
    .catch(err => {
        // Ignore duplicate field error if it already exists
        if (err.code !== 'ER_DUP_FIELDNAME') console.error("Error adding order_code column:", err);
    })
    .finally(() => {
        pool.query('UPDATE orders SET order_code = LPAD(FLOOR(RAND() * 9000 + 1000), 4, "0") WHERE order_code IS NULL OR LENGTH(order_code) < 4')
            .then(() => console.log("Legacy orders updated with 4-digit codes."))
            .catch(err => console.error("Failed to update legacy order codes:", err));
    });

// Ensure inventory table exists and is seeded for each distributor/product pair
(async () => {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS inventory (
                id INT AUTO_INCREMENT PRIMARY KEY,
                distributor_id INT NOT NULL,
                product_id INT NOT NULL,
                stock_on_hand INT DEFAULT 0,
                daily_demand DECIMAL(8,2) DEFAULT 1.00,
                batch_expiry DATE NULL,
                UNIQUE KEY unique_prod_dist (product_id, distributor_id),
                FOREIGN KEY (distributor_id) REFERENCES users(id),
                FOREIGN KEY (product_id) REFERENCES products(id)
            )
        `);
        console.log("Inventory table ready.");

        const [distributors] = await pool.query("SELECT id FROM users WHERE role = 'distributor'");
        const [products] = await pool.query("SELECT id FROM products");

        for (const dist of distributors) {
            for (const prod of products) {
                const stock = Math.floor(Math.random() * 400) + 100;
                const demand = (Math.random() * 8 + 2).toFixed(2);
                const expiry = new Date();
                expiry.setMonth(expiry.getMonth() + Math.floor(Math.random() * 6) + 1);
                const expiryStr = expiry.toISOString().split('T')[0];
                await pool.query(`
                    INSERT IGNORE INTO inventory (distributor_id, product_id, stock_on_hand, daily_demand, batch_expiry)
                    VALUES (?, ?, ?, ?, ?)
                `, [dist.id, prod.id, stock, demand, expiryStr]);
            }
        }
        console.log("Inventory seeded for all distributors.");
    } catch (err) {
        console.error("Inventory setup error:", err.message);
    }
})();

app.use(cors());
app.use(express.json());

// ============================================================
// HEALTH
// ============================================================
app.get('/api/health', (req, res) => {
    res.json({ status: 'OK', message: 'Nestle CreditGuard API is running' });
});

// ============================================================
// AUTH
// ============================================================
app.post('/api/login', async (req, res) => {
    const { username, password, role } = req.body;
    try {
        const [rows] = await pool.query('SELECT * FROM users WHERE username = ?', [username]);
        if (rows.length === 0) return res.status(401).json({ message: 'Invalid credentials' });

        const user = rows[0];
        let isMatch = user.password === password || await bcrypt.compare(password, user.password);
        if (!isMatch) return res.status(401).json({ message: 'Invalid credentials' });

        if (role && user.role !== role) {
            return res.status(401).json({ message: 'Account type mismatch. Please select the correct account type.' });
        }

        // If retailer, fetch their retailer_id
        let retailer_id = null;
        if (user.role === 'retailer') {
            const [rRows] = await pool.query('SELECT id FROM retailers WHERE user_id = ?', [user.id]);
            if (rRows.length > 0) retailer_id = rRows[0].id;
        }

        const token = jwt.sign(
            { id: user.id, username: user.username, role: user.role, retailer_id },
            process.env.JWT_SECRET || 'secret',
            { expiresIn: '8h' }
        );

        res.json({ message: 'Login successful', token, role: user.role, retailer_id });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// ============================================================
// MIDDLEWARE
// ============================================================
const authenticateToken = (req, res, next) => {
    const token = req.headers['authorization']?.split(' ')[1];
    if (!token) return res.sendStatus(401);
    jwt.verify(token, process.env.JWT_SECRET || 'secret', (err, user) => {
        if (err) return res.sendStatus(403);
        req.user = user;
        next();
    });
};

const requireDistributorRole = (req, res, next) => {
    if (req.user?.role === 'hq') return res.status(403).json({ message: 'Forbidden: HQ is read-only.' });
    next();
};

const requireHqRole = (req, res, next) => {
    if (req.user?.role !== 'hq') return res.status(403).json({ message: 'Forbidden: Requires HQ privileges.' });
    next();
};

const requireRetailerRole = (req, res, next) => {
    if (req.user?.role !== 'retailer') return res.status(403).json({ message: 'Forbidden: Retailer only.' });
    next();
};

// ============================================================
// RISK SCORE ENGINE (unchanged from original)
// ============================================================
const calculateRiskScore = (retailer, payments) => {
    let score = 0;
    const months = payments.length;

    if (months < 3) return { score: 50, label: 'Limited History' };

    if (months >= 12) {
        let recentBlips = 0, oldGood = 0;
        payments.forEach((p, index) => {
            const daysLate = Math.ceil((new Date(p.payment_date) - new Date(p.due_date)) / 86400000);
            const isRecent = index < 3;
            const weight = isRecent ? 0.5 : 1.5;
            let points = daysLate > 25 ? 40 : daysLate > 0 ? 15 : -5;
            if (daysLate > 25 && isRecent) recentBlips++;
            if (daysLate <= 0 && !isRecent) oldGood++;
            score += points * weight;
        });
        score = Math.max(0, Math.min(100, score));
        let label = 'Low Risk';
        if (recentBlips > 0 && oldGood >= 5 && score < 70) label = 'Temporary Risk';
        else if (score >= 70) label = 'High Risk';
        else if (score >= 40) label = 'Medium Risk';
        return { score, label };
    } else {
        for (let p of payments) {
            const daysLate = Math.ceil((new Date(p.payment_date) - new Date(p.due_date)) / 86400000);
            if (daysLate > 25) score += 40;
            else if (daysLate > 0) score += 15;
            else score -= 5;
        }
        if (months >= 6) score -= 20;
        score = Math.max(0, Math.min(100, score));
        let label = 'Low Risk';
        if (score >= 70) label = 'High Risk';
        else if (score >= 40) label = 'Medium Risk';
        return { score, label };
    }
};

// ============================================================
// PUBLIC REGISTRATION ENDPOINTS
// ============================================================
app.get('/api/public/distributors', async (req, res) => {
    try {
        const [distributors] = await pool.query("SELECT id, username FROM users WHERE role = 'distributor' ORDER BY username");
        res.json(distributors);
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// POST: Distributor registers a new retailer (authenticated)
app.post('/api/retailers/register', authenticateToken, requireDistributorRole, async (req, res) => {
    const { store_name, owner_name, district, tier, history, username, password } = req.body;
    const distributor_id = req.user.id; // Always use the logged-in distributor's ID
    try {
        function getPaymentScore(daysLate) {
            if (daysLate === 0) return -10;
            if (daysLate <= 25) return 15;
            if (daysLate <= 45) return 30;
            return 45;
        }
        function getConsistencyRatio(h) { return h.length === 0 ? 0 : h.filter(p => p.days_late === 0).length / h.length; }
        function getSeverityRatio(h) { return h.length === 0 ? 0 : h.filter(p => p.days_late > 45).length / h.length; }

        let ai_limit = 0;
        if (tier === 'new' || !history || history.length < 3) {
            ai_limit = 50000;
        } else if (tier === 'standard' || history.length === 3) {
            let rawScore = history.reduce((s, p) => s + getPaymentScore(p.days_late), 0);
            let finalScore = Math.max(0, Math.min(100, rawScore - (getConsistencyRatio(history) * 20)));
            ai_limit = getSeverityRatio(history) >= 0.66 || finalScore >= 60 ? 75000 : finalScore >= 30 ? 250000 : 500000;
        } else if (tier === 'established' || history.length === 6) {
            let rawScore = history.reduce((s, p) => s + getPaymentScore(p.days_late), 0);
            let finalScore = Math.max(0, Math.min(100, rawScore - (getConsistencyRatio(history) * 20) - 25));
            ai_limit = getSeverityRatio(history) >= 0.5 || finalScore >= 60 ? 150000 : finalScore >= 30 ? 450000 : 750000;
        } else {
            let weightedScore = 0, recentBlips = 0, oldGood = 0;
            history.forEach((p, i) => {
                const isRecent = i >= history.length - 3;
                weightedScore += getPaymentScore(p.days_late) * (isRecent ? 0.5 : 1.5);
                if (p.days_late > 45 && isRecent) recentBlips++;
                if (p.days_late === 0 && !isRecent) oldGood++;
            });
            weightedScore = Math.max(0, Math.min(100, weightedScore));
            if (recentBlips > 0 && oldGood >= 5 && weightedScore < 70) ai_limit = 400000;
            else if (getSeverityRatio(history) >= 0.4 || weightedScore >= 60) ai_limit = 200000;
            else if (weightedScore >= 30) ai_limit = 600000;
            else ai_limit = 1200000;
        }

        if (!username || !password || !store_name) {
            return res.status(400).json({ message: 'Missing required fields: username, password, store_name' });
        }

        const [existing] = await pool.query('SELECT id FROM users WHERE username = ?', [username]);
        if (existing.length > 0) return res.status(400).json({ message: 'Username already taken' });
        
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const [userResult] = await pool.query(
            'INSERT INTO users (username, password, role) VALUES (?, ?, "retailer")',
            [username, hashedPassword]
        );
        const user_id = userResult.insertId;

        const [result] = await pool.query(
            'INSERT INTO retailers (user_id, distributor_id, store_name, owner_name, district, credit_limit, outstanding_balance, payment_due_days) VALUES (?, ?, ?, ?, ?, ?, 0.00, 30)',
            [user_id, distributor_id, store_name, owner_name || '', district || 'Colombo', ai_limit]
        );

        const newRetailerId = result.insertId;
        if (history && history.length > 0) {
            let monthOffset = history.length;
            for (let p of history) {
                const due_date = new Date();
                due_date.setMonth(due_date.getMonth() - monthOffset);
                const paid_date = new Date(due_date);
                paid_date.setDate(paid_date.getDate() + p.days_late);
                await pool.query('INSERT INTO payments (retailer_id, amount, due_date, payment_date) VALUES (?, 0, ?, ?)', [newRetailerId, due_date, paid_date]);
                monthOffset--;
            }
        }

        res.json({ message: 'Retailer registered successfully!', assigned_limit: ai_limit, retailer_id: newRetailerId, username });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});




app.post('/api/public/register/distributor', async (req, res) => {
    const { username, password } = req.body;
    try {
        if (!username || !password) {
            return res.status(400).json({ message: 'Missing required fields' });
        }

        const [existing] = await pool.query('SELECT id FROM users WHERE username = ?', [username]);
        if (existing.length > 0) return res.status(400).json({ message: 'Username already taken' });
        
        // Hash the new distributor password
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        await pool.query(
            'INSERT INTO users (username, password, role) VALUES (?, ?, "distributor")',
            [username, hashedPassword]
        );

        res.json({ message: 'Distributor registered successfully!', username });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// ============================================================
// ADMIN: BACKDATED ORDER ENTRY (Temporary data seeding tool)
// ============================================================
app.post('/api/admin/backdate-order', authenticateToken, requireDistributorRole, async (req, res) => {
    const { retailer_id, items, order_date, status } = req.body;
    if (!retailer_id || !items || items.length === 0 || !order_date) {
        return res.status(400).json({ message: 'retailer_id, items, and order_date are required.' });
    }
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [rRows] = await conn.query('SELECT * FROM retailers WHERE id = ? AND distributor_id = ?', [retailer_id, req.user.id]);
        if (rRows.length === 0) throw new Error('Retailer not found or not yours.');
        const retailer = rRows[0];
        let total = 0;
        const lineItems = [];
        for (let item of items) {
            const [pRows] = await conn.query('SELECT * FROM products WHERE id = ?', [item.product_id]);
            if (pRows.length === 0) throw new Error('Product not found');
            const product = pRows[0];
            const subtotal = product.price * item.quantity;
            total += subtotal;
            lineItems.push({ product, quantity: item.quantity, unit_price: product.price, subtotal });
        }
        const customDate = new Date(order_date);
        const dueDate = new Date(customDate);
        dueDate.setDate(dueDate.getDate() + (retailer.payment_due_days || 30));
        const orderStatus = status || 'unpaid';
        const finalStatus = (orderStatus === 'unpaid' && dueDate < new Date()) ? 'overdue' : orderStatus;
        const order_code = Math.floor(1000 + Math.random() * 9000).toString();
        const [orderResult] = await conn.query(
            'INSERT INTO orders (order_code, retailer_id, total_amount, order_date, due_date, status) VALUES (?, ?, ?, ?, ?, ?)',
            [order_code, retailer_id, total, customDate, dueDate, finalStatus]
        );
        const order_id = orderResult.insertId;
        for (let li of lineItems) {
            await conn.query(
                'INSERT INTO order_items (order_id, product_id, quantity, unit_price, subtotal) VALUES (?, ?, ?, ?, ?)',
                [order_id, li.product.id, li.quantity, li.unit_price, li.subtotal]
            );
        }
        if (finalStatus !== 'paid') {
            await conn.query('UPDATE retailers SET outstanding_balance = outstanding_balance + ? WHERE id = ?', [total, retailer_id]);
        }
        await conn.commit();
        res.json({ message: 'Backdated order created!', order_code, total_amount: total, status: finalStatus });
    } catch (err) {
        await conn.rollback();
        res.status(400).json({ message: err.message || 'Server error' });
    } finally {
        conn.release();
    }
});

// ============================================================
// PRODUCTS (HQ manages, all authenticated users can view)
// ============================================================
app.get('/api/products', authenticateToken, async (req, res) => {
    try {
        const [products] = await pool.query('SELECT * FROM products ORDER BY category, name');
        res.json(products);
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

app.post('/api/products', authenticateToken, requireHqRole, async (req, res) => {
    const { name, description, price, stock, image_url, category } = req.body;
    try {
        const [result] = await pool.query(
            'INSERT INTO products (name, description, price, stock, image_url, category) VALUES (?, ?, ?, ?, ?, ?)',
            [name, description, price, stock || 0, image_url || null, category || 'General']
        );
        res.json({ message: 'Product created', id: result.insertId });
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

app.put('/api/products/:id', authenticateToken, requireHqRole, async (req, res) => {
    const { name, description, price, stock, image_url, category } = req.body;
    try {
        await pool.query(
            'UPDATE products SET name=?, description=?, price=?, stock=?, image_url=?, category=? WHERE id=?',
            [name, description, price, stock, image_url, category, req.params.id]
        );
        res.json({ message: 'Product updated' });
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

app.post('/api/retailers/:id/warn', authenticateToken, requireDistributorRole, async (req, res) => {
    try {
        const retailerId = req.params.id;
        // Verify this distributor owns this retailer
        if (req.user.role === 'distributor') {
            const [rRows] = await pool.query('SELECT distributor_id FROM retailers WHERE id = ?', [retailerId]);
            if (rRows.length === 0 || rRows[0].distributor_id !== req.user.id) {
                return res.status(403).json({ message: 'Forbidden: You do not manage this retailer.' });
            }
        }
        
        await pool.query('UPDATE retailers SET last_warning_sent = NOW() WHERE id = ?', [retailerId]);
        res.json({ message: 'Warning sent successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// ============================================================
// RETAILER DASHBOARD (self-serve)
// ============================================================
app.get('/api/retailer/dashboard', authenticateToken, requireRetailerRole, async (req, res) => {
    try {
        const retailer_id = req.user.retailer_id;
        if (!retailer_id) return res.status(404).json({ message: 'Retailer profile not found' });

        const [rRows] = await pool.query('SELECT * FROM retailers WHERE id = ?', [retailer_id]);
        if (rRows.length === 0) return res.status(404).json({ message: 'Retailer not found' });

        const retailer = rRows[0];

        // Orders with upcoming due dates
        const [orders] = await pool.query(`
            SELECT o.*, 
                CASE 
                    WHEN o.status = 'paid' THEN 'paid'
                    WHEN o.due_date < NOW() THEN 'overdue'
                    ELSE 'pending'
                END as computed_status,
                DATEDIFF(o.due_date, NOW()) as days_until_due
            FROM orders o 
            WHERE o.retailer_id = ? 
            ORDER BY o.order_date DESC
        `, [retailer_id]);

        // Auto-mark overdue
        await pool.query(`
            UPDATE orders SET status = 'overdue' 
            WHERE retailer_id = ? AND status = 'pending' AND due_date < NOW()
        `, [retailer_id]);

        const [payments] = await pool.query(
            'SELECT * FROM payments WHERE retailer_id = ? ORDER BY payment_date DESC LIMIT 12',
            [retailer_id]
        );

        retailer.risk = calculateRiskScore(retailer, payments);

        // Next due order
        const [nextDue] = await pool.query(`
            SELECT * FROM orders 
            WHERE retailer_id = ? AND status = 'pending' 
            ORDER BY due_date ASC LIMIT 1
        `, [retailer_id]);

        res.json({
            retailer,
            orders,
            next_due_order: nextDue[0] || null,
            payments
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// ============================================================
// ORDERS (place order on credit)
// ============================================================
app.post('/api/orders', authenticateToken, requireRetailerRole, async (req, res) => {
    const { items } = req.body; // [{ product_id, quantity }]
    const retailer_id = req.user.retailer_id;

    if (!items || items.length === 0) return res.status(400).json({ message: 'Cart is empty' });

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // Lock retailer row
        const [rRows] = await conn.query('SELECT * FROM retailers WHERE id = ? FOR UPDATE', [retailer_id]);
        if (rRows.length === 0) throw new Error('Retailer not found');

        const retailer = rRows[0];
        const available_credit = retailer.credit_limit - retailer.outstanding_balance;

        // Build order total
        let total = 0;
        const lineItems = [];
        for (let item of items) {
            const [pRows] = await conn.query('SELECT * FROM products WHERE id = ?', [item.product_id]);
            if (pRows.length === 0) throw new Error(`Product ${item.product_id} not found`);
            const product = pRows[0];
            if (product.stock < item.quantity) throw new Error(`Insufficient stock for ${product.name}`);
            const subtotal = product.price * item.quantity;
            total += subtotal;
            lineItems.push({ product, quantity: item.quantity, unit_price: product.price, subtotal });
        }

        if (total > available_credit) {
            await conn.rollback();
            return res.status(400).json({
                message: 'Insufficient credit',
                required: total,
                available: available_credit
            });
        }

        // Calculate due date using retailer's payment_due_days
        const due_date = new Date();
        due_date.setDate(due_date.getDate() + (retailer.payment_due_days || 30));

        // Create order
        const order_code = Math.floor(1000 + Math.random() * 9000).toString();
        const [orderResult] = await conn.query(
            'INSERT INTO orders (order_code, retailer_id, total_amount, due_date, status) VALUES (?, ?, ?, ?, "unpaid")',
            [order_code, retailer_id, total, due_date]
        );
        const order_id = orderResult.insertId;

        // Insert order items, deduct from global product stock AND distributor warehouse inventory
        for (let li of lineItems) {
            await conn.query(
                'INSERT INTO order_items (order_id, product_id, quantity, unit_price, subtotal) VALUES (?, ?, ?, ?, ?)',
                [order_id, li.product.id, li.quantity, li.unit_price, li.subtotal]
            );
            // Deduct from HQ product stock
            await conn.query('UPDATE products SET stock = stock - ? WHERE id = ?', [li.quantity, li.product.id]);
            // Deduct from distributor warehouse inventory (live warehouse update)
            await conn.query(
                'UPDATE inventory SET stock_on_hand = GREATEST(0, stock_on_hand - ?) WHERE product_id = ? AND distributor_id = ?',
                [li.quantity, li.product.id, retailer.distributor_id]
            );
        }

        // Update retailer outstanding balance
        await conn.query(
            'UPDATE retailers SET outstanding_balance = outstanding_balance + ? WHERE id = ?',
            [total, retailer_id]
        );

        await conn.commit();
        res.json({
            message: 'Order placed successfully',
            order_id,
            order_code,
            total_amount: total,
            due_date,
            payment_due_days: retailer.payment_due_days
        });
    } catch (err) {
        await conn.rollback();
        console.error(err);
        res.status(500).json({ message: err.message || 'Server error' });
    } finally {
        conn.release();
    }
});

// GET lookup order details by order_code for retailer payment
app.get('/api/orders/lookup-code/:code', authenticateToken, requireRetailerRole, async (req, res) => {
    try {
        const orderCode = req.params.code;
        const retailerId = req.user.retailer_id;

        const [orders] = await pool.query('SELECT * FROM orders WHERE order_code = ?', [orderCode]);

        if (orders.length === 0) return res.status(404).json({ message: 'Order not found or invalid code' });
        
        const order = orders[0];

        // Ownership check
        if (order.retailer_id !== retailerId) {
            return res.status(403).json({ message: "Forbidden: Order does not belong to you." });
        }

        const already_paid = order.status === 'paid';

        res.json({
            order_id: order.id,
            order_code: order.order_code,
            total_amount: order.total_amount,
            paid_amount: order.paid_amount,
            due_date: order.due_date,
            status: order.status,
            order_date: order.order_date,
            already_paid
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// POST retailer pay via order code
app.post('/api/orders/lookup-code/:code/retailer-pay', authenticateToken, requireRetailerRole, async (req, res) => {
    try {
        const orderCode = req.params.code;
        const retailerId = req.user.retailer_id;

        const [orders] = await pool.query('SELECT * FROM orders WHERE order_code = ? AND retailer_id = ?', [orderCode, retailerId]);
        if (orders.length === 0) return res.status(404).json({ message: 'Order not found' });
        
        const order = orders[0];
        if (order.status === 'paid') return res.status(400).json({ message: 'Order is already paid' });

        const payAmount = parseFloat(req.body.amount);
        if (isNaN(payAmount) || payAmount <= 0) return res.status(400).json({ message: 'Invalid payment amount' });

        const remaining = Math.round((parseFloat(order.total_amount) - parseFloat(order.paid_amount || 0)) * 100) / 100;
        if (payAmount > remaining) return res.status(400).json({ message: 'Amount exceeds remaining balance' });

        const newPaidAmount = Math.round((parseFloat(order.paid_amount || 0) + payAmount) * 100) / 100;
        const totalAmount = Math.round(parseFloat(order.total_amount) * 100) / 100;
        const newStatus = newPaidAmount >= totalAmount ? 'paid' : 'partial';

        // Update order status
        await pool.query('UPDATE orders SET status = ?, paid_amount = ? WHERE id = ?', [newStatus, newPaidAmount, order.id]);

        // Insert into payments ledger
        await pool.query('INSERT INTO payments (retailer_id, amount, due_date, payment_date) VALUES (?, ?, ?, NOW())', 
            [order.retailer_id, payAmount, order.due_date]);

        // Deduct from outstanding balance
        await pool.query('UPDATE retailers SET outstanding_balance = outstanding_balance - ? WHERE id = ?', 
            [payAmount, order.retailer_id]);

        res.json({ message: 'Order payment simulated successfully', new_status: newStatus });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// GET lookup order details by ID for distributor payment
app.get('/api/orders/lookup/:id', authenticateToken, async (req, res) => {
    if (req.user.role !== 'distributor') return res.status(403).json({ message: 'Forbidden: Distributors only' });
    try {
        const orderId = req.params.id;
        const distributorId = req.user.id;

        const [orders] = await pool.query(`
            SELECT o.*, r.distributor_id, r.store_name
            FROM orders o
            JOIN retailers r ON o.retailer_id = r.id
            WHERE o.id = ?
        `, [orderId]);

        if (orders.length === 0) return res.status(404).json({ message: 'Order not found' });
        
        const order = orders[0];

        // Ownership check
        if (order.distributor_id !== distributorId) {
            return res.status(403).json({ message: "Forbidden: Order belongs to a different distributor's network." });
        }

        const already_paid = order.status === 'paid';

        res.json({
            order_id: order.id,
            total_amount: order.total_amount,
            paid_amount: order.paid_amount,
            due_date: order.due_date,
            status: order.status,
            order_date: order.order_date,
            retailer_name: order.store_name,
            already_paid
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// GET order items for a specific order
app.get('/api/orders/:id/items', authenticateToken, async (req, res) => {
    try {
        const [items] = await pool.query(`
            SELECT oi.*, p.name as product_name, p.category
            FROM order_items oi 
            JOIN products p ON oi.product_id = p.id 
            WHERE oi.order_id = ?
        `, [req.params.id]);
        res.json(items);
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// POST mark order as paid (Automated Payment)
app.post('/api/orders/:id/pay', authenticateToken, requireDistributorRole, async (req, res) => {
    try {
        const [orders] = await pool.query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
        if (orders.length === 0) return res.status(404).json({ message: 'Order not found' });
        
        const order = orders[0];
        if (order.status === 'paid') return res.status(400).json({ message: 'Order is already paid' });

        // Update order status
        await pool.query('UPDATE orders SET status = "paid" WHERE id = ?', [order.id]);

        // Insert into payments ledger
        await pool.query('INSERT INTO payments (retailer_id, amount, due_date, payment_date) VALUES (?, ?, ?, NOW())', 
            [order.retailer_id, order.total_amount, order.due_date]);

        // Deduct from outstanding balance
        await pool.query('UPDATE retailers SET outstanding_balance = outstanding_balance - ? WHERE id = ?', 
            [order.total_amount, order.retailer_id]);

        res.json({ message: 'Order marked as paid successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// ============================================================
// DISTRIBUTOR: update per-retailer payment_due_days
// ============================================================
app.put('/api/retailers/:id/due-days', authenticateToken, requireDistributorRole, async (req, res) => {
    const { payment_due_days } = req.body;
    if (!payment_due_days || payment_due_days < 1 || payment_due_days > 180) {
        return res.status(400).json({ message: 'payment_due_days must be between 1 and 180' });
    }
    try {
        const where = req.user.role === 'hq'
            ? 'WHERE id = ?'
            : 'WHERE id = ? AND distributor_id = ?';
        const params = req.user.role === 'hq'
            ? [payment_due_days, req.params.id]
            : [payment_due_days, req.params.id, req.user.id];
        await pool.query(`UPDATE retailers SET payment_due_days = ? ${where}`, params);
        res.json({ message: `Due days updated to ${payment_due_days}` });
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// ============================================================
// RETAILERS (distributor & HQ views — unchanged logic)
// ============================================================
app.get('/api/retailers', authenticateToken, async (req, res) => {
    try {
        let retailers;
        if (req.user.role === 'hq') {
            [retailers] = await pool.query(`
                SELECT r.*, u.username as distributor_username 
                FROM retailers r LEFT JOIN users u ON r.distributor_id = u.id
                ORDER BY r.id DESC
            `);
        } else if (req.user.role === 'distributor') {
            [retailers] = await pool.query(`
                SELECT r.*, u.username as distributor_username 
                FROM retailers r LEFT JOIN users u ON r.distributor_id = u.id 
                WHERE r.distributor_id = ? ORDER BY r.id DESC
            `, [req.user.id]);
        } else {
            return res.status(403).json({ message: 'Forbidden' });
        }

        for (let r of retailers) {
            const [payments] = await pool.query(
                'SELECT * FROM payments WHERE retailer_id = ? ORDER BY payment_date DESC LIMIT 12', [r.id]
            );
            r.risk = calculateRiskScore(r, payments);

            // Attach next pending order due date
            const [nextOrder] = await pool.query(
                'SELECT due_date FROM orders WHERE retailer_id = ? AND status IN ("unpaid", "partial") ORDER BY due_date ASC LIMIT 1',
                [r.id]
            );
            r.next_order_due = nextOrder[0]?.due_date || null;
        }

        res.json(retailers);
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

app.get('/api/retailers/:id', authenticateToken, async (req, res) => {
    try {
        let retailers;
        if (req.user.role === 'hq') {
            [retailers] = await pool.query('SELECT * FROM retailers WHERE id = ?', [req.params.id]);
        } else if (req.user.role === 'distributor') {
            [retailers] = await pool.query('SELECT * FROM retailers WHERE id = ? AND distributor_id = ?', [req.params.id, req.user.id]);
        } else {
            return res.status(403).json({ message: 'Forbidden' });
        }

        if (retailers.length === 0) return res.status(404).json({ message: 'Retailer not found' });
        const retailer = retailers[0];

        const [u] = await pool.query('SELECT username FROM users WHERE id = ?', [retailer.distributor_id]);
        if (u.length > 0) retailer.distributor_name = u[0].username;

        const [payments] = await pool.query('SELECT * FROM payments WHERE retailer_id = ? ORDER BY payment_date DESC', [retailer.id]);
        const [requests] = await pool.query('SELECT * FROM credit_requests WHERE retailer_id = ? ORDER BY request_date DESC', [retailer.id]);
        const [orders] = await pool.query(`
            SELECT o.*,
                CASE WHEN o.due_date < NOW() AND o.status IN ('unpaid', 'partial') THEN 'overdue' ELSE o.status END as computed_status,
                DATEDIFF(o.due_date, NOW()) as days_until_due
            FROM orders o WHERE o.retailer_id = ? ORDER BY o.order_date DESC
        `, [retailer.id]);

        retailer.risk = calculateRiskScore(retailer, payments);

        res.json({ retailer, payments, requests, orders });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// POST Create Retailer (Distributor - AI limit calculation preserved)
app.post('/api/retailers', authenticateToken, requireDistributorRole, async (req, res) => {
    const { store_name, owner_name, district, tier, history, username, payment_due_days } = req.body;
    try {
        function getPaymentScore(daysLate) {
            if (daysLate === 0) return -10;
            if (daysLate <= 25) return 15;
            if (daysLate <= 45) return 30;
            return 45;
        }
        function getConsistencyRatio(h) { return h.length === 0 ? 0 : h.filter(p => p.days_late === 0).length / h.length; }
        function getSeverityRatio(h) { return h.length === 0 ? 0 : h.filter(p => p.days_late > 45).length / h.length; }

        let ai_limit = 0;
        if (tier === 'new' || history.length < 3) {
            ai_limit = 50000;
        } else if (tier === 'standard' || history.length === 3) {
            let rawScore = history.reduce((s, p) => s + getPaymentScore(p.days_late), 0);
            let finalScore = Math.max(0, Math.min(100, rawScore - (getConsistencyRatio(history) * 20)));
            ai_limit = getSeverityRatio(history) >= 0.66 || finalScore >= 60 ? 75000 : finalScore >= 30 ? 250000 : 500000;
        } else if (tier === 'established' || history.length === 6) {
            let rawScore = history.reduce((s, p) => s + getPaymentScore(p.days_late), 0);
            let finalScore = Math.max(0, Math.min(100, rawScore - (getConsistencyRatio(history) * 20) - 25));
            ai_limit = getSeverityRatio(history) >= 0.5 || finalScore >= 60 ? 150000 : finalScore >= 30 ? 450000 : 750000;
        } else {
            let weightedScore = 0, recentBlips = 0, oldGood = 0;
            history.forEach((p, i) => {
                const isRecent = i >= history.length - 3;
                weightedScore += getPaymentScore(p.days_late) * (isRecent ? 0.5 : 1.5);
                if (p.days_late > 45 && isRecent) recentBlips++;
                if (p.days_late === 0 && !isRecent) oldGood++;
            });
            weightedScore = Math.max(0, Math.min(100, weightedScore));
            if (recentBlips > 0 && oldGood >= 5 && weightedScore < 70) ai_limit = 400000;
            else if (getSeverityRatio(history) >= 0.4 || weightedScore >= 60) ai_limit = 200000;
            else if (weightedScore >= 30) ai_limit = 600000;
            else ai_limit = 1200000;
        }

        // Create user account for retailer if username provided
        let user_id = null;
        if (username) {
            const [existing] = await pool.query('SELECT id FROM users WHERE username = ?', [username]);
            if (existing.length > 0) return res.status(400).json({ message: 'Username already taken' });
            const [userResult] = await pool.query(
                'INSERT INTO users (username, password, role) VALUES (?, ?, "retailer")',
                [username, 'retailer123']
            );
            user_id = userResult.insertId;
        }

        const [result] = await pool.query(
            'INSERT INTO retailers (user_id, distributor_id, store_name, owner_name, district, credit_limit, outstanding_balance, payment_due_days) VALUES (?, ?, ?, ?, ?, ?, 0.00, ?)',
            [user_id, req.user.id, store_name, owner_name, district || 'Colombo', ai_limit, payment_due_days || 30]
        );

        const newRetailerId = result.insertId;
        let monthOffset = 3;
        for (let p of history) {
            const due_date = new Date();
            due_date.setMonth(due_date.getMonth() - monthOffset);
            const paid_date = new Date(due_date);
            paid_date.setDate(paid_date.getDate() + p.days_late);
            await pool.query('INSERT INTO payments (retailer_id, amount, due_date, payment_date) VALUES (?, 0, ?, ?)', [newRetailerId, due_date, paid_date]);
            monthOffset--;
        }

        res.json({ message: 'Retailer configured successfully!', assigned_limit: ai_limit, retailer_id: newRetailerId, username: username || null });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// POST Add Payment History
app.post('/api/retailers/:id/payments', authenticateToken, requireDistributorRole, async (req, res) => {
    const { amount, due_date, paid_date } = req.body;
    try {
        await pool.query('INSERT INTO payments (retailer_id, amount, due_date, payment_date) VALUES (?, ?, ?, ?)',
            [req.params.id, amount, due_date, paid_date]);
        await pool.query('UPDATE retailers SET outstanding_balance = outstanding_balance - ? WHERE id = ?', [amount, req.params.id]);
        res.json({ message: 'Payment recorded' });
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// POST Credit Request
app.post('/api/retailers/:id/credit-requests', authenticateToken, requireDistributorRole, async (req, res) => {
    const { requested_amount } = req.body;
    try {
        await pool.query('INSERT INTO credit_requests (retailer_id, requested_amount, status) VALUES (?, ?, "pending")', [req.params.id, requested_amount]);
        res.json({ message: 'Request submitted' });
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// ============================================================
// RETAILER PAYMENT DECLARATIONS
// ============================================================

// POST Declare Payment (Retailer)
app.post('/api/retailers/:id/payment-declarations', authenticateToken, async (req, res) => {
    // Both retailer themselves or their distributor can log it
    const { amount } = req.body;
    try {
        await pool.query('INSERT INTO payment_declarations (retailer_id, amount, status) VALUES (?, ?, "pending")', [req.params.id, amount]);
        res.json({ message: 'Payment declaration submitted successfully' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// GET Payment Declarations for a retailer
app.get('/api/retailers/:id/payment-declarations', authenticateToken, async (req, res) => {
    try {
        const [declarations] = await pool.query('SELECT * FROM payment_declarations WHERE retailer_id = ? ORDER BY declared_date DESC', [req.params.id]);
        res.json(declarations);
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// PUT Approve Payment Declaration (Distributor)
app.put('/api/payment-declarations/:id/approve', authenticateToken, requireDistributorRole, async (req, res) => {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const [decs] = await conn.query('SELECT * FROM payment_declarations WHERE id = ? FOR UPDATE', [req.params.id]);
        if (decs.length === 0) throw new Error('Declaration not found');
        const dec = decs[0];
        
        if (dec.status !== 'pending') throw new Error('Already processed');

        await conn.query('UPDATE payment_declarations SET status = "approved" WHERE id = ?', [dec.id]);
        await conn.query('UPDATE retailers SET outstanding_balance = outstanding_balance - ? WHERE id = ?', [dec.amount, dec.retailer_id]);
        
        // Insert into payments ledger
        const [payRes] = await conn.query('INSERT INTO payments (retailer_id, amount, due_date, payment_date) VALUES (?, ?, NOW(), NOW())', [dec.retailer_id, dec.amount]);
        const payment_id = payRes.insertId;

        // FIFO Allocation Logic
        let amountToAllocate = parseFloat(dec.amount);
        
        // Find unpaid/partial orders for this retailer (oldest first)
        const [orders] = await conn.query(
            'SELECT * FROM orders WHERE retailer_id = ? AND status IN ("unpaid", "partial") ORDER BY due_date ASC FOR UPDATE',
            [dec.retailer_id]
        );

        for (let order of orders) {
            if (amountToAllocate <= 0) break;
            
            const total = parseFloat(order.total_amount);
            const paid = parseFloat(order.paid_amount);
            const remainingToPay = total - paid;
            
            let allocated = 0;
            if (amountToAllocate >= remainingToPay) {
                // Fully pays off this order
                allocated = remainingToPay;
                amountToAllocate -= remainingToPay;
                await conn.query('UPDATE orders SET paid_amount = ?, status = "paid" WHERE id = ?', [total, order.id]);
            } else {
                // Partially pays this order
                allocated = amountToAllocate;
                const newPaid = paid + amountToAllocate;
                amountToAllocate = 0;
                await conn.query('UPDATE orders SET paid_amount = ?, status = "partial" WHERE id = ?', [newPaid, order.id]);
            }
            
            if (allocated > 0) {
                await conn.query(
                    'INSERT INTO payment_allocations (payment_id, order_id, allocated_amount) VALUES (?, ?, ?)',
                    [payment_id, order.id, allocated]
                );
            }
        }

        await conn.commit();
        res.json({ message: 'Payment approved and allocated successfully' });
    } catch (err) {
        await conn.rollback();
        console.error(err);
        res.status(err.message === 'Declaration not found' ? 404 : 400).json({ message: err.message || 'Server error' });
    } finally {
        conn.release();
    }
});

// PUT Reject Payment Declaration (Distributor)
app.put('/api/payment-declarations/:id/reject', authenticateToken, requireDistributorRole, async (req, res) => {
    try {
        await pool.query('UPDATE payment_declarations SET status = "rejected" WHERE id = ?', [req.params.id]);
        res.json({ message: 'Payment rejected' });
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// PUT Credit Request approve/reject
app.put('/api/credit-requests/:request_id', authenticateToken, requireDistributorRole, async (req, res) => {
    const { status, new_limit } = req.body;
    try {
        const [reqs] = await pool.query('SELECT * FROM credit_requests WHERE id = ?', [req.params.request_id]);
        if (reqs.length === 0) return res.status(404).json({ message: 'Request not found' });
        await pool.query('UPDATE credit_requests SET status = ? WHERE id = ?', [status, req.params.request_id]);
        if (status === 'approved') {
            await pool.query('UPDATE retailers SET credit_limit = ? WHERE id = ?', [new_limit || reqs[0].requested_amount, reqs[0].retailer_id]);
        }
        res.json({ message: `Request ${status}` });
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// ============================================================
// HQ ENDPOINTS
// ============================================================
app.get('/api/distributor-performance', authenticateToken, requireHqRole, async (req, res) => {
    try {
        const [results] = await pool.query(`
            SELECT u.id as distributor_id, u.username as distributor_name,
                COALESCE(SUM(p.amount), 0) as total_volume,
                COALESCE(AVG(GREATEST(0, DATEDIFF(p.payment_date, p.due_date))), 0) as avg_days_late
            FROM users u
            JOIN retailers r ON u.id = r.distributor_id
            JOIN payments p ON r.id = p.retailer_id
            WHERE u.role = 'distributor'
            GROUP BY u.id, u.username
        `);
        res.json(results);
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

app.get('/api/national-exposure-trend', authenticateToken, requireHqRole, async (req, res) => {
    try {
        const [results] = await pool.query('SELECT * FROM national_exposure_history ORDER BY record_date ASC');
        res.json(results);
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

app.get('/api/inventory-health', authenticateToken, requireHqRole, async (req, res) => {
    try {
        const [distributors] = await pool.query("SELECT id, username FROM users WHERE role = 'distributor'");
        let healthData = [];
        for (let d of distributors) {
            const [retailers] = await pool.query("SELECT * FROM retailers WHERE distributor_id = ?", [d.id]);
            let totalRisk = 0, count = 0;
            for (let r of retailers) {
                const [payments] = await pool.query('SELECT * FROM payments WHERE retailer_id = ? ORDER BY payment_date DESC LIMIT 12', [r.id]);
                totalRisk += calculateRiskScore(r, payments).score;
                count++;
            }
            healthData.push({ distributor_name: d.username, health_score: count > 0 ? (100 - totalRisk / count).toFixed(1) : '50.0' });
        }
        res.json(healthData);
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// ============================================================
// WAREHOUSE ENDPOINTS
// ============================================================
app.get('/api/warehouse/inventory', authenticateToken, requireDistributorRole, async (req, res) => {
    try {
        const distId = req.user.id;
        const [items] = await pool.query(`
            SELECT i.id as inventory_id, p.id as product_id, p.name, p.image_url,
                   i.stock_on_hand, i.batch_expiry, i.daily_demand
            FROM inventory i
            JOIN products p ON i.product_id = p.id
            WHERE i.distributor_id = ?
        `, [distId]);

        const [pending] = await pool.query(`
            SELECT oi.product_id, SUM(oi.quantity) as pending_qty
            FROM order_items oi
            JOIN orders o ON oi.order_id = o.id
            JOIN retailers r ON o.retailer_id = r.id
            WHERE r.distributor_id = ? AND o.status = 'unpaid' AND o.is_fulfilled = 0
            GROUP BY oi.product_id
        `, [distId]);

        const pendingMap = {};
        pending.forEach(p => pendingMap[p.product_id] = p.pending_qty);

        const inventoryList = items.map(item => {
            const days_of_cover = item.daily_demand > 0 ? (item.stock_on_hand / item.daily_demand).toFixed(1) : 999;
            const health = days_of_cover < 7 ? 'Critical' : (days_of_cover < 14 ? 'Warning' : 'Healthy');
            return {
                ...item,
                pending_qty: pendingMap[item.product_id] || 0,
                days_of_cover: parseFloat(days_of_cover),
                health_status: health
            };
        });

        res.json(inventoryList);
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

app.post('/api/warehouse/smart-allocate', authenticateToken, requireDistributorRole, async (req, res) => {
    try {
        const distId = req.user.id;

        // 1. Get all active pending orders for this distributor
        const [orders] = await pool.query(`
            SELECT o.id as order_id, o.order_code, o.retailer_id, r.store_name, o.order_date
            FROM orders o
            JOIN retailers r ON o.retailer_id = r.id
            WHERE r.distributor_id = ? AND o.status = 'unpaid' AND o.is_fulfilled = 0
        `, [distId]);

        if (orders.length === 0) {
            return res.json({ message: 'Smart Allocation Complete: No pending demand found to allocate.' });
        }

        // 2. Calculate scoring for all retailers found to rank them
        for (let o of orders) {
            const [rRows] = await pool.query("SELECT * FROM retailers WHERE id = ?", [o.retailer_id]);
            const [payments] = await pool.query("SELECT * FROM payments WHERE retailer_id = ? ORDER BY payment_date DESC LIMIT 12", [o.retailer_id]);
            const risk = calculateRiskScore(rRows[0], payments);
            o.health_score = 100 - risk.score; // higher is better
        }

        // 3. Sort: Highest Health first, then Oldest Date first
        orders.sort((a, b) => {
            if (b.health_score !== a.health_score) return b.health_score - a.health_score;
            return new Date(a.order_date) - new Date(b.order_date);
        });

        let allocatedCount = 0;
        const fulfilledNames = new Set();
        const allocatedOrders = [];

        // 4. Iteratively fulfill prioritised orders
        // In actual implementation, this checks inventory, but since our frontend subtracts at checkout,
        // Smart Allocate functionally "approves for release" by setting is_fulfilled flag.
        for (let ord of orders) {
            // Verify if this retailer is "worthy" (e.g. health_score > 20) to pass standard cap thresholds
            if (ord.health_score >= 30) { 
                await pool.query("UPDATE orders SET is_fulfilled = 1 WHERE id = ?", [ord.order_id]);
                allocatedCount++;
                fulfilledNames.add(ord.store_name);

                const [orderItems] = await pool.query(
                    `SELECT oi.quantity, p.name AS product_name
                     FROM order_items oi
                     JOIN products p ON oi.product_id = p.id
                     WHERE oi.order_id = ?`,
                    [ord.order_id]
                );

                allocatedOrders.push({
                    store_name: ord.store_name,
                    order_code: ord.order_code || `#${ord.order_id}`,
                    health_score: ord.health_score,
                    source: 'Distributor Warehouse',
                    products: orderItems.map(item => ({
                        name: item.product_name,
                        quantity: item.quantity
                    }))
                });
            }
        }

        const uniqueStores = Array.from(fulfilledNames).length;
        const summary = `Allocated stock to ${allocatedCount} orders across ${uniqueStores} high-integrity retail partners. Demand reduced successfully.`;
        
        res.json({ message: summary, allocatedOrders });

    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// ============================================================
// DYNAMIC ALLOCATION MATRIX
// ============================================================
app.get('/api/warehouse/allocation-matrix', authenticateToken, requireDistributorRole, async (req, res) => {
    try {
        const distId = req.user.id;

        // 1. Fetch all retailers for this distributor
        const [retailers] = await pool.query("SELECT * FROM retailers WHERE distributor_id = ?", [distId]);

        const matrixData = [];

        for (let r of retailers) {
            // Fetch payments for risk score
            const [payments] = await pool.query(
                'SELECT * FROM payments WHERE retailer_id = ? ORDER BY payment_date DESC LIMIT 12', 
                [r.id]
            );
            const risk = calculateRiskScore(r, payments);
            const healthScore = 100 - risk.score; // Inverse for Growth/Health UI

            // Determine Allocation Cap based on risk
            let allocCap = 1.0; // 100% default
            let flowStatus = 'Priority Flow';
            
            if (risk.label === 'High Risk' || risk.score > 70) {
                allocCap = 0.4; // Cap to 40%
                flowStatus = 'Capped Allocation';
            } else if (risk.label === 'Medium Risk' || risk.score >= 40) {
                allocCap = 0.75;
                flowStatus = 'Capped Allocation';
            } else if (risk.label === 'Limited History') {
                allocCap = 0.6;
                flowStatus = 'Capped Allocation';
            }

            // 2. Find Stock Affinity (Top ordered products)
            const [topProducts] = await pool.query(`
                SELECT p.name, SUM(oi.quantity) as total_qty
                FROM order_items oi
                JOIN orders o ON oi.order_id = o.id
                JOIN products p ON oi.product_id = p.id
                WHERE o.retailer_id = ?
                GROUP BY p.name
                ORDER BY total_qty DESC
                LIMIT 3
            `, [r.id]);

            // 3. Calculate dynamic delivery priority logic based on health
            const affinityList = topProducts.map(prod => {
                const requested = Math.round(parseInt(prod.total_qty) * 0.2); // Simulating current queue based on 20% of total past
                const finalAllocated = Math.round(requested * allocCap);
                
                return {
                    product_name: prod.name,
                    requested_qty: requested > 0 ? requested : 10,
                    allocated_qty: finalAllocated > 0 ? finalAllocated : Math.ceil(10 * allocCap)
                };
            });

            // If no affinity found (new retailer), seed some dummy targets for UI
            if (affinityList.length === 0) {
                affinityList.push(
                    { product_name: 'Milo 400g', requested_qty: 50, allocated_qty: Math.round(50 * allocCap) },
                    { product_name: 'Nescafe 200g', requested_qty: 30, allocated_qty: Math.round(30 * allocCap) }
                );
            }

            matrixData.push({
                id: r.id,
                store_name: r.store_name,
                health_score: healthScore,
                risk_label: risk.label,
                flow_status: flowStatus,
                allocation_cap_pct: allocCap * 100,
                affinity: affinityList
            });
        }

        res.json(matrixData);

    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// ============================================================
// PREDICTIVE ONE-CLICK REPLENISHMENT (MAGIC CART)
// ============================================================
app.get('/api/retailer/predictive-basket', authenticateToken, requireRetailerRole, async (req, res) => {
    try {
        const retailerId = req.user.id;

        // 1. Identify the MOST RECENT Order placed by this retailer
        const [[lastOrderRow]] = await pool.query(
            "SELECT id FROM orders WHERE retailer_id = ? ORDER BY order_date DESC, id DESC LIMIT 1",
            [retailerId]
        );
        
        if (!lastOrderRow) {
            // Genuinely new account with zero history
            return res.json([]); 
        }

        const lastOrderId = lastOrderRow.id;

        // 2. Fetch standard basket based on their immediate previous order content
        const [predictiveItems] = await pool.query(`
            SELECT 
                p.id as product_id,
                p.name,
                p.price,
                p.category,
                p.image_url,
                oi.quantity as suggested_qty
            FROM order_items oi
            JOIN products p ON oi.product_id = p.id
            WHERE oi.order_id = ?
        `, [lastOrderId]);

        res.json(predictiveItems);

    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error analyzing basket history' });
    }
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
