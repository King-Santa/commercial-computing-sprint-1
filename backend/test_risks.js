const pool = require('./db');

// --- RISK SCORE ENGINE ---
const calculateRiskScore = (retailer, payments) => {
    let score = 0; 
    const months = payments.length;
    
    if (months < 3) return { score: 50, label: 'Limited History' };
    
    if (months >= 12) {
        let recentBlips = 0;
        let oldGood = 0;
        payments.forEach((p, index) => {
            const due = new Date(p.due_date);
            const paid = new Date(p.payment_date);
            const daysLate = Math.ceil((paid - due) / (1000 * 60 * 60 * 24));
            
            if (index < 3 && daysLate > 0) recentBlips++;
            if (index >= 3 && daysLate <= 0) oldGood++;
        });
        
        if (recentBlips >= 2 && oldGood >= 6) {
            return { score: 75, label: 'High Risk' }; // Needs Attention Overwrite
        }
    }
    
    payments.forEach((p, index) => {
        const due = new Date(p.due_date);
        const paid = new Date(p.payment_date);
        const daysLate = Math.ceil((paid - due) / (1000 * 60 * 60 * 24));
        
        if (daysLate > 25) score += 40;
        else if (daysLate > 0) score += 15;
        else score -= 5;
    });

    if (months >= 6) score -= 20;
    if (months >= 12) score -= 30;

    const limit = parseFloat(retailer.credit_limit);
    const balance = parseFloat(retailer.outstanding_balance);
    if (limit > 0) {
        const utilization = balance / limit;
        if (utilization > 0.8) score += 30;
        else if (utilization > 0.5) score += 15;
    }

    score = Math.max(0, Math.min(100, score));
    if (score < 40) return { score, label: 'Low Risk' };
    if (score < 70) return { score, label: 'Medium Risk' };
    return { score, label: 'High Risk' };
};

async function test() {
    try {
        const [retailers] = await pool.query('SELECT r.*, u.username as distributor_username FROM retailers r LEFT JOIN users u ON r.distributor_id = u.id');
        let counts = { 'Low Risk': 0, 'Medium Risk': 0, 'High Risk': 0, 'Limited History': 0, 'Other': 0 };
        for (let r of retailers) {
            const [payments] = await pool.query('SELECT * FROM payments WHERE retailer_id = ? ORDER BY payment_date DESC LIMIT 12', [r.id]);
            r.risk = calculateRiskScore(r, payments);
            if (counts[r.risk.label] !== undefined) counts[r.risk.label]++;
            else counts['Other']++;
            
            // Console log if it was SUPPOSED to be medium
            if (r.store_name.includes('Medium Risk')) {
                console.log(`Expected Medium | Got: ${r.risk.label} (${r.risk.score}) | ${r.store_name} | Months: ${payments.length}`);
            }
        }
        console.log(counts);
        process.exit(0);
    } catch(e) {
        console.error(e);
        process.exit(1);
    }
}
test();
