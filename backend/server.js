const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('./db');

// Load env vars
dotenv.config();

const app = express();
const PORT = process.env.PORT || 8080;

app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
    res.json({ status: 'OK', message: 'Nestle CreditGuard API is running' });
});

// Auth Route
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    
    try {
        const [rows] = await pool.query('SELECT * FROM users WHERE username = ?', [username]);
        if (rows.length === 0) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }
        
        const user = rows[0];
        
        // Support both plaintext testing passwords and bcrypt hashes
        let isMatch = false;
        if (user.password === password) {
            isMatch = true; // Plaintext match
        } else {
            isMatch = await bcrypt.compare(password, user.password);
        }
        
        if (!isMatch) {
            return res.status(401).json({ message: 'Invalid credentials' });
        }
        
        const token = jwt.sign(
            { id: user.id, username: user.username, role: user.role },
            process.env.JWT_SECRET || 'secret',
            { expiresIn: '1h' }
        );
        
        res.json({ message: 'Login successful', token, role: user.role });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// Middleware
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    
    if (token == null) return res.sendStatus(401);
    
    jwt.verify(token, process.env.JWT_SECRET || 'secret', (err, user) => {
        if (err) return res.sendStatus(403);
        req.user = user;
        next();
    });
};

// --- RISK SCORE ENGINE ---
const calculateRiskScore = (retailer, payments) => {
    let score = 0; // Baseline: 0 is completely risk-free
    
    // Evaluate payment history (High points = High Risk!)
    for (let p of payments) {
        const due = new Date(p.due_date);
        const paid = new Date(p.payment_date);
        const daysLate = Math.ceil((paid - due) / (1000 * 60 * 60 * 24));
        
        if (daysLate > 25) {
            score += 40; // Critical delay
        } else if (daysLate > 0) {
            score += 15; // Medium delay
        } else {
            score -= 5;  // On-time or early
        }
    }
    
    // Evaluate utilization (e.g. maxing out credit lines is risky)
    if (retailer.credit_limit > 0) {
        let utilization = retailer.outstanding_balance / retailer.credit_limit;
        if (utilization > 0.8) {
            score += 30; // Very close to max limit increases risk
        } else if (utilization < 0.3) {
            score -= 10;
        }
    }
    
    // Cap score mathematically to exactly a 0-100 range logically
    if (score < 0) score = 0;
    if (score > 100) score = 100;
    
    let label = 'Low Risk';
    if (score >= 40 && score < 70) label = 'Medium Risk';
    if (score >= 70) label = 'High Risk';
    
    return { score, label };
};

// GET Dashboard Retailers
app.get('/api/retailers', authenticateToken, async (req, res) => {
    try {
        const [retailers] = await pool.query('SELECT * FROM retailers WHERE distributor_id = ?', [req.user.id]);
        
        // Compute risk for each retailer on the fly!
        for (let r of retailers) {
            const [payments] = await pool.query('SELECT * FROM payments WHERE retailer_id = ? ORDER BY payment_date DESC LIMIT 10', [r.id]);
            r.risk = calculateRiskScore(r, payments);
        }
        res.json(retailers);
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// GET single retailer profile
app.get('/api/retailers/:id', authenticateToken, async (req, res) => {
    try {
        const [retailers] = await pool.query('SELECT * FROM retailers WHERE id = ? AND distributor_id = ?', [req.params.id, req.user.id]);
        if (retailers.length === 0) return res.status(404).json({ message: 'Retailer not found' });
        
        const retailer = retailers[0];
        const [payments] = await pool.query('SELECT * FROM payments WHERE retailer_id = ? ORDER BY payment_date DESC', [retailer.id]);
        const [requests] = await pool.query('SELECT * FROM credit_requests WHERE retailer_id = ? ORDER BY request_date DESC', [retailer.id]);
        
        retailer.risk = calculateRiskScore(retailer, payments);
        
        res.json({ retailer, payments, requests });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// POST Create Retailer (Automated AI Decision)
app.post('/api/retailers', authenticateToken, async (req, res) => {
    const { store_name, owner_name, district, history } = req.body;
    try {
        // Calculate Risk based on exact history
        let extremeLateCount = 0;
        let onTimeCount = 0;
        let mediumLateCount = 0;
        
        history.forEach(p => {
            const daysLate = p.days_late;
            
            if (daysLate > 25) extremeLateCount++;
            else if (daysLate > 0) mediumLateCount++;
            else onTimeCount++;
        });
        
        // Decide AI Limit (in LKR!)
        let ai_limit = 0;
        if (extremeLateCount >= 2) {
            ai_limit = 0; // Auto decline if >25 days late more than once!
        } else if (extremeLateCount === 1) {
            ai_limit = 50000; // Small probationary limit for a single 25+ days late offense
        } else if (onTimeCount === 3) {
            ai_limit = 1000000; // Low risk, 1 Million LKR limit!
        } else if (onTimeCount === 2) {
            ai_limit = 500000;  // Medium risk, 500,000 LKR limit!
        } else {
            ai_limit = 250000;       
        }

        // 1. Create the retailer
        const [result] = await pool.query('INSERT INTO retailers (distributor_id, store_name, owner_name, district, credit_limit, outstanding_balance) VALUES (?, ?, ?, ?, ?, 0.00)', 
            [req.user.id, store_name, owner_name, district || 'Colombo', ai_limit]);
            
        const newRetailerId = result.insertId;
        
        // 2. Secretly log their 3-month history so the Risk Engine Dashboard sees it immediately!
        let monthOffset = 3;
        for (let p of history) {
             const due_date = new Date();
             due_date.setMonth(due_date.getMonth() - monthOffset); 
             
             const paid_date = new Date(due_date);
             paid_date.setDate(paid_date.getDate() + p.days_late);
             
             await pool.query('INSERT INTO payments (retailer_id, amount, due_date, payment_date) VALUES (?, 0, ?, ?)', 
                 [newRetailerId, due_date, paid_date]);
                 
             monthOffset--;
        }
        
        res.json({ message: 'Retailer configured successfully!', assigned_limit: ai_limit });
    } catch (err) {
        console.error(err);
        res.status(500).json({ message: 'Server error' });
    }
});

// POST Add Payment History
app.post('/api/retailers/:id/payments', authenticateToken, async (req, res) => {
    const { amount, due_date, paid_date } = req.body;
    try {
        await pool.query('INSERT INTO payments (retailer_id, amount, due_date, payment_date) VALUES (?, ?, ?, ?)', 
            [req.params.id, amount, due_date, paid_date]);
        // Reduce their outstanding balance by the payment amount!
        await pool.query('UPDATE retailers SET outstanding_balance = outstanding_balance - ? WHERE id = ?', [amount, req.params.id]);
        res.json({ message: 'Payment recorded dynamically' });
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// POST Credit Decision Request
app.post('/api/retailers/:id/credit-requests', authenticateToken, async (req, res) => {
    const { requested_amount } = req.body;
    try {
        await pool.query('INSERT INTO credit_requests (retailer_id, requested_amount, status) VALUES (?, ?, "pending")', [req.params.id, requested_amount]);
        res.json({ message: 'Request submitted for review' });
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// PUT Approve/Reject Credit Request
app.put('/api/credit-requests/:request_id', authenticateToken, async (req, res) => {
    const { status, new_limit } = req.body; // 'approved' or 'rejected'
    try {
        const [reqs] = await pool.query('SELECT * FROM credit_requests WHERE id = ?', [req.params.request_id]);
        if (reqs.length === 0) return res.status(404).json({ message: 'Request not found' });
        
        const request = reqs[0];
        
        // Update request status
        await pool.query('UPDATE credit_requests SET status = ? WHERE id = ?', [status, req.params.request_id]);
        
        // If approved by the distributor, formally expand their credit line!
        if (status === 'approved') {
            await pool.query('UPDATE retailers SET credit_limit = ? WHERE id = ?', [new_limit || request.requested_amount, request.retailer_id]);
        }
        res.json({ message: `Request successfully ${status}` });
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
