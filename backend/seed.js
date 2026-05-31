const fs = require('fs');
const path = require('path');

let sql = `DROP DATABASE IF EXISTS nestle_creditguard;
CREATE DATABASE IF NOT EXISTS nestle_creditguard;
USE nestle_creditguard;

CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    role VARCHAR(20) DEFAULT 'distributor',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS retailers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    distributor_id INT,
    store_name VARCHAR(100) NOT NULL,
    owner_name VARCHAR(100),
    district VARCHAR(50) DEFAULT 'Colombo',
    credit_limit DECIMAL(10, 2) DEFAULT 0.00,
    outstanding_balance DECIMAL(10, 2) DEFAULT 0.00,
    status ENUM('active', 'suspended') DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (distributor_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS payments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    retailer_id INT,
    amount DECIMAL(10, 2) NOT NULL,
    due_date TIMESTAMP NOT NULL,
    status ENUM('on_time', 'late') DEFAULT 'on_time',
    payment_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (retailer_id) REFERENCES retailers(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS credit_requests (
    id INT AUTO_INCREMENT PRIMARY KEY,
    retailer_id INT,
    requested_amount DECIMAL(10, 2) NOT NULL,
    status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
    request_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (retailer_id) REFERENCES retailers(id) ON DELETE CASCADE
);

-- Insert HQ Admin
INSERT IGNORE INTO users (id, username, password, role) VALUES
(1, 'hq_admin', '$2a$10$/s/LIYgqnWOmVgZazpOkFeJ5FCu6yK8ONFnhCSSmKWllUhf5wHOga', 'hq');

-- Insert 6 Distributors & 2 Sri Lankan Distributors
INSERT IGNORE INTO users (id, username, password, role) VALUES 
(2, 'distributor1', 'distributor1', 'distributor'),
(3, 'distributor2', 'distributor2', 'distributor'),
(4, 'distributor3', 'distributor3', 'distributor'),
(5, 'distributor4', 'distributor4', 'distributor'),
(6, 'distributor5', 'distributor5', 'distributor'),
(7, 'distributor6', 'distributor6', 'distributor'),
(8, 'PereraD', 'PereraD', 'distributor'),
(9, 'FernandoD', 'FernandoD', 'distributor');
`;

let retailerId = 1;
const districts = ['Colombo', 'Kandy', 'Galle', 'Jaffna', 'Matara', 'Negombo'];

const profiles = [
    // --- PLAYWRIGHT TEST PROFILES (Do not delete, required for passing tests) ---
    { type: 'TC-R01 (Limited History)', tenure: 1, delays: [0], util: 0.333333333 }, // Index 0 -> Limited
    { type: 'TC-R02 (Severity Scoring)', tenure: 3, delays: [50, 0, 0], util: 0.5 }, // Index 1 -> Low Risk
    { type: 'TC-R03 (Temporary Risk Flag)', tenure: 12, delays: [40, 40, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], util: 0.2 }, // Index 2 -> Temporary
    { type: 'TC-R04 (Consistency Reward)', tenure: 3, delays: [0, 0, 0], util: 0.1 }, // Index 3 -> Low Risk
    { type: 'TC-R05 (Tenure Boost)', tenure: 6, delays: [20, 20, 0, 0, 0, 0], util: 0.4 }, // Index 4 -> Low Risk
    
    // --- DEMONSTRATION PROFILES (To make the charts beautifully colorful) ---
    { type: 'High Risk (Defaults)', tenure: 12, delays: [60, 60, 60, 60, 60, 60, 60, 0, 0, 0, 0, 0], util: 0.95 }, // Index 5 -> High Risk
    // Score math for 4 months: 40(>25) + 15(>0) - 5(0) - 5(0) = 45. (Medium Risk is 40-69)
    { type: 'Medium Risk (Struggling)', tenure: 4, delays: [40, 20, 0, 0], util: 0.6 }, // Index 6 -> Exactly Medium Risk!
    { type: 'High Risk (New Failure)', tenure: 4, delays: [50, 50, 50, 50], util: 0.9 }, // Index 7 -> High Risk
    // Score math for 5 months: 40(>25) + 15(>0) + 15(>0) - 5(0) - 5(0) = 60. (Medium Risk is 40-69)
    { type: 'Medium Risk (Steady)', tenure: 5, delays: [30, 20, 20, 0, 0], util: 0.5 }, // Index 8 -> Exactly Medium Risk!
    { type: 'Low Risk (Perfect)', tenure: 12, delays: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], util: 0.15 } // Index 9 -> Low Risk
];

// Distribute the profiles heavily towards High and Medium Risk!
const distMixes = {
    2: [0, 1, 2, 3, 4], // Dist 1: Required for Playwright tests (Keep unchanged)
    3: [5, 6, 8, 7, 6], // Dist 2: Catastrophic (Mixed High and Medium Risk)
    4: [6, 8, 6, 5, 8], // Dist 3: Very Bad (Mostly Medium Risk Yellow)
    5: [5, 7, 5, 8, 5], // Dist 4: Critical (Mostly Red, some Yellow)
    6: [8, 6, 8, 6, 8], // Dist 5: Warning (100% Medium Risk Yellow)
    7: [7, 5, 6, 8, 5]  // Dist 6: Bad (Mixed Red and Yellow)
};

for (let d = 2; d <= 7; d++) {
    sql += `\n-- ==========================================\n-- DISTRIBUTOR ${d-1}\n-- ==========================================\n`;
    const district = districts[d-2];
    const mix = distMixes[d];
    
    for (let r = 0; r < 5; r++) {
        const profIndex = mix[r];
        const prof = profiles[profIndex];
        const storeName = `Store ${d-1}-${r+1} (${prof.type}, ${prof.tenure}M)`;
        const ownerName = `Owner ${d-1}-${r+1}`;
        let limit = 150000.00;
        
        // Explicitly set limits as requested by tests
        if (prof.type.includes('TC-R01')) limit = 50000.00;
        else if (prof.type.includes('TC-R03')) limit = 400000.00;

        const outBal = limit * prof.util;
        
        sql += `INSERT INTO retailers (id, distributor_id, store_name, owner_name, district, credit_limit, outstanding_balance) VALUES (${retailerId}, ${d}, '${storeName}', '${ownerName}', '${district}', ${limit.toFixed(2)}, ${outBal.toFixed(2)});\n`;
        
        for (let p = 0; p < prof.tenure; p++) {
            const amount = 10000.00;
            const daysAgoDue = (p + 1) * 30; 
            const daysLate = prof.delays[p]; // Strict fixed amounts
            
            const daysAgoPaid = daysAgoDue - daysLate;
            const status = daysLate > 0 ? 'late' : 'on_time';
            
            sql += `INSERT INTO payments (retailer_id, amount, due_date, payment_date, status) VALUES (${retailerId}, ${amount.toFixed(2)}, DATE_SUB(NOW(), INTERVAL ${daysAgoDue} DAY), DATE_SUB(NOW(), INTERVAL ${daysAgoPaid} DAY), '${status}');\n`;
        }
        retailerId++;
        sql += '\n';
    }
}

sql += `
-- =========================================
-- SPRINT 2: COUNTRY-WIDE EXPOSURE SUMMARY 
-- =========================================
CREATE TABLE IF NOT EXISTS national_exposure_history (
    id INT AUTO_INCREMENT PRIMARY KEY,
    record_date DATE NOT NULL,
    total_credit_limit DECIMAL(15, 2) NOT NULL,
    total_outstanding DECIMAL(15, 2) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO national_exposure_history (record_date, total_credit_limit, total_outstanding) VALUES
(DATE_SUB(CURRENT_DATE, INTERVAL 5 MONTH), 3000000.00, 1100000.00),
(DATE_SUB(CURRENT_DATE, INTERVAL 4 MONTH), 3500000.00, 1300000.00),
(DATE_SUB(CURRENT_DATE, INTERVAL 3 MONTH), 3900000.00, 1450000.00),
(DATE_SUB(CURRENT_DATE, INTERVAL 2 MONTH), 4200000.00, 1600000.00),
(DATE_SUB(CURRENT_DATE, INTERVAL 1 MONTH), 4400000.00, 1900000.00),
(CURRENT_DATE, 4645000.00, 2195000.00);
`;

fs.writeFileSync(path.join(__dirname, '..', 'database.sql'), sql);
console.log('Database generated with Distributor Variance!');
