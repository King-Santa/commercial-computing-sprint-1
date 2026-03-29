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

-- Insert a test distributor user:
-- password is 'password123' hashed with bcrypt
INSERT IGNORE INTO users (username, password, role) VALUES 
('distributor1', '$2a$10$PjJWe3h45b20i5R7Q0qT1OTz.5n3n2qQh3b1v4vjZ9eUoH1m./k5C', 'distributor');

-- Insert some dummy retailers for the distributor
INSERT INTO retailers (distributor_id, store_name, owner_name, district, credit_limit, outstanding_balance) VALUES
(1, 'Saman Stores', 'Kamal Perera', 'Colombo', 50000.00, 15000.00),
(1, 'Nuwan Traders', 'Saman Kumara', 'Galle', 30000.00, 28000.00),
(1, 'Prabath Supermart', 'Ruwan Fernando', 'Kandy', 100000.00, 5000.00);

CREATE TABLE IF NOT EXISTS payments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    retailer_id INT,
    amount DECIMAL(10, 2) NOT NULL,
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

-- Insert dummy payments to test the Risk Engine
-- Retailer 1 (Quick Mart) - Great history
INSERT INTO payments (retailer_id, amount, status) VALUES (1, 5000.00, 'on_time'), (1, 10000.00, 'on_time');
-- Retailer 2 (Daily Fresh Traders) - Poor history
INSERT INTO payments (retailer_id, amount, status) VALUES (2, 2000.00, 'late'), (2, 1000.00, 'late'), (2, 500.00, 'on_time');

-- Insert a dummy credit request
INSERT INTO credit_requests (retailer_id, requested_amount, status) VALUES (2, 40000.00, 'pending');