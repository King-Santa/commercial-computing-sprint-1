DROP DATABASE IF EXISTS nestle_creditguard;
CREATE DATABASE IF NOT EXISTS nestle_creditguard;
USE nestle_creditguard;

-- ============================================================
-- USERS: supports hq, distributor, retailer roles
-- ============================================================
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    role ENUM('hq', 'distributor', 'retailer') DEFAULT 'distributor',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- RETAILERS: linked to a user account for login
-- ============================================================
CREATE TABLE IF NOT EXISTS retailers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,                          -- FK to users for retailer login
    distributor_id INT,
    store_name VARCHAR(100) NOT NULL,
    owner_name VARCHAR(100),
    district VARCHAR(50) DEFAULT 'Colombo',
    credit_limit DECIMAL(10, 2) DEFAULT 0.00,
    outstanding_balance DECIMAL(10, 2) DEFAULT 0.00,
    payment_due_days INT DEFAULT 30,           -- Distributor-configurable due days per retailer
    status ENUM('active', 'suspended') DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (distributor_id) REFERENCES users(id),
    FOREIGN KEY (user_id) REFERENCES users(id)
);

-- ============================================================
-- PRODUCTS: managed by HQ Admin
-- ============================================================
CREATE TABLE IF NOT EXISTS products (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    price DECIMAL(10, 2) NOT NULL,
    stock INT DEFAULT 0,
    image_url VARCHAR(255),
    category VARCHAR(50) DEFAULT 'General',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================
-- ORDERS: placed by retailers on credit
-- ============================================================
CREATE TABLE IF NOT EXISTS orders (
    id INT AUTO_INCREMENT PRIMARY KEY,
    order_code VARCHAR(20) UNIQUE,
    retailer_id INT NOT NULL,
    total_amount DECIMAL(10, 2) NOT NULL,
    paid_amount DECIMAL(10, 2) DEFAULT 0.00,
    order_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    due_date TIMESTAMP NULL,               -- calculated from retailer's payment_due_days
    status ENUM('unpaid', 'partial', 'paid', 'overdue') DEFAULT 'unpaid',
    notes TEXT,
    FOREIGN KEY (retailer_id) REFERENCES retailers(id) ON DELETE CASCADE
);

-- ============================================================
-- ORDER ITEMS: line items for each order
-- ============================================================
CREATE TABLE IF NOT EXISTS order_items (
    id INT AUTO_INCREMENT PRIMARY KEY,
    order_id INT NOT NULL,
    product_id INT NOT NULL,
    quantity INT NOT NULL DEFAULT 1,
    unit_price DECIMAL(10, 2) NOT NULL,
    subtotal DECIMAL(10, 2) NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id)
);

-- ============================================================
-- PAYMENTS: now linked to orders for clear tracking
-- ============================================================
CREATE TABLE IF NOT EXISTS payments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    retailer_id INT,
    order_id INT NULL,                         -- NULL = legacy payment, INT = order-linked payment
    amount DECIMAL(10, 2) NOT NULL,
    due_date TIMESTAMP NOT NULL,
    status ENUM('on_time', 'late') DEFAULT 'on_time',
    payment_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (retailer_id) REFERENCES retailers(id) ON DELETE CASCADE,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
);

-- ============================================================
-- PAYMENT ALLOCATIONS: maps a payment to specific orders
-- ============================================================
CREATE TABLE IF NOT EXISTS payment_allocations (
    id INT AUTO_INCREMENT PRIMARY KEY,
    payment_id INT NOT NULL,
    order_id INT NOT NULL,
    allocated_amount DECIMAL(10,2) NOT NULL,
    allocation_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE CASCADE,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
);

-- ============================================================
-- PAYMENT DECLARATIONS: ad-hoc payments reported by retailers
-- ============================================================
CREATE TABLE IF NOT EXISTS payment_declarations (
    id INT AUTO_INCREMENT PRIMARY KEY,
    retailer_id INT NOT NULL,
    amount DECIMAL(10, 2) NOT NULL,
    status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
    declared_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (retailer_id) REFERENCES retailers(id) ON DELETE CASCADE
);

-- ============================================================
-- CREDIT REQUESTS
-- ============================================================
CREATE TABLE IF NOT EXISTS credit_requests (
    id INT AUTO_INCREMENT PRIMARY KEY,
    retailer_id INT,
    requested_amount DECIMAL(10, 2) NOT NULL,
    status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending',
    request_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (retailer_id) REFERENCES retailers(id) ON DELETE CASCADE
);

-- ============================================================
-- NATIONAL EXPOSURE HISTORY
-- ============================================================
CREATE TABLE IF NOT EXISTS national_exposure_history (
    id INT AUTO_INCREMENT PRIMARY KEY,
    record_date DATE NOT NULL,
    total_credit_limit DECIMAL(15, 2) NOT NULL,
    total_outstanding DECIMAL(15, 2) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


-- ============================================================
-- SEED: HQ ADMIN
-- ============================================================
INSERT IGNORE INTO users (id, username, password, role) VALUES
(1, 'hq_admin', '$2a$10$/s/LIYgqnWOmVgZazpOkFeJ5FCu6yK8ONFnhCSSmKWllUhf5wHOga', 'hq');

-- ============================================================
-- SEED: 1 DISTRIBUTOR
-- ============================================================
INSERT IGNORE INTO users (id, username, password, role) VALUES 
(2, 'distributor1', 'distributor1', 'distributor');

-- ============================================================
-- SEED: RETAILER USER ACCOUNTS (for login)
-- retailer_r01, password: retailer123
-- ============================================================
INSERT IGNORE INTO users (id, username, password, role) VALUES
(8,  'retailer_r01', 'retailer123', 'retailer');

-- ============================================================
-- SEED: PRODUCTS (managed by HQ)
-- ============================================================
INSERT INTO products (name, description, price, stock, category) VALUES
('Milo 400g',        'Nutritious chocolate malt drink',           850.00,  500, 'Beverages'),
('Nescafe 200g',     'Premium instant coffee',                    1200.00, 300, 'Beverages'),
('KitKat 4-Finger',  'Crispy wafer chocolate bar',                 120.00, 1000, 'Confectionery'),
('Maggi Noodles',    '2-minute instant noodles',                    85.00, 2000, 'Food'),
('Milo 1kg',         'Large pack nutritious malt drink',          1800.00, 250, 'Beverages'),
('Nescafe 3in1',     'Convenient sachet coffee mix (10pk)',         350.00, 800, 'Beverages'),
('Smarties 45g',     'Colourful chocolate button candy',            95.00, 1500, 'Confectionery'),
('Maggi Tomato Sauce','Rich tomato sauce 400g',                    220.00, 600, 'Food'),
('Milkmaid 400g',    'Sweetened condensed milk',                   380.00, 400, 'Dairy'),
('Cerelac 400g',     'Infant cereal with milk',                    650.00, 300, 'Infant');

-- ============================================================
-- SEED: RETAILERS (with user_id linked, payment_due_days varies)
-- ============================================================

-- DISTRIBUTOR 1 (Colombo)
INSERT INTO retailers (id, user_id, distributor_id, store_name, owner_name, district, credit_limit, outstanding_balance, payment_due_days) VALUES
(1,  8,  2, 'Store 1-1 (TC-R01 Limited History, 1M)',   'Owner 1-1', 'Colombo', 50000.00,  16666.67, 30);

-- ============================================================
-- SEED: HISTORICAL PAYMENTS (all retained from original schema)
-- ============================================================

-- DISTRIBUTOR 1
INSERT INTO payments (retailer_id, amount, due_date, payment_date, status) VALUES (1, 10000.00, DATE_SUB(NOW(), INTERVAL 30 DAY), DATE_SUB(NOW(), INTERVAL 30 DAY), 'on_time');


-- ============================================================
-- NATIONAL EXPOSURE HISTORY
-- ============================================================
INSERT INTO national_exposure_history (record_date, total_credit_limit, total_outstanding) VALUES
(DATE_SUB(CURRENT_DATE, INTERVAL 5 MONTH), 3000000.00, 1100000.00),
(DATE_SUB(CURRENT_DATE, INTERVAL 4 MONTH), 3500000.00, 1300000.00),
(DATE_SUB(CURRENT_DATE, INTERVAL 3 MONTH), 3900000.00, 1450000.00),
(DATE_SUB(CURRENT_DATE, INTERVAL 2 MONTH), 4200000.00, 1600000.00),
(DATE_SUB(CURRENT_DATE, INTERVAL 1 MONTH), 4400000.00, 1900000.00),
(CURRENT_DATE, 4645000.00, 2195000.00);
