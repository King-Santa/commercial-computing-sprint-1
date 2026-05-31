<?php
$conn = new mysqli("localhost", "root", "", "nestle_creditguard");
if ($conn->connect_error) die("Connection failed: " . $conn->connect_error);

// ── GET DISTRIBUTOR IDs ──────────────────────────────────────────────────
$perera = $conn->query("SELECT id FROM users WHERE username='PereraD'")->fetch_assoc();
$fernando = $conn->query("SELECT id FROM users WHERE username='FernandoD'")->fetch_assoc();
if (!$perera || !$fernando) die("ERROR: PereraD or FernandoD not found in users table.");
$pId = $perera['id'];
$fId = $fernando['id'];

// ── GET PRODUCT LIST ─────────────────────────────────────────────────────
$products = $conn->query("SELECT id, price FROM products")->fetch_all(MYSQLI_ASSOC);
if (empty($products)) die("ERROR: No products found.");

// ── SRI LANKAN RETAILER DATA ─────────────────────────────────────────────
$pereraRetailers = [
    ['SilvaR',      'Kamal Silva',      'Colombo',    90000,  85],
    ['JayasingheR', 'Nimal Jayasinghe', 'Kandy',     150000,  70],
    ['WijesekaraR', 'Sunil Wijesekara', 'Galle',      75000,  60],
    ['RanasingheR', 'Priya Ranasinghe', 'Negombo',   120000,  90],
    ['GunawardenaR','Ravi Gunawardena', 'Matara',     200000,  50],
];
$fernandoRetailers = [
    ['AbeywickramaR','Chandra Abeywickrama', 'Jaffna',   180000,  80],
    ['MendisR',      'Lasith Mendis',        'Colombo',  110000,  65],
    ['BandaR',       'Sanjeewa Banda',       'Galle',    130000,  75],
    ['HewawitharanaR','Dilshan Hewawitharana','Kandy',     95000,  55],
    ['PathiranaR',   'Tharushi Pathirana',   'Negombo',  160000,  45],
];

$districts = ['Colombo','Kandy','Galle','Jaffna','Matara','Negombo'];
$addedCount = 0;

function addRetailer($conn, $distId, $retailerData, $products, &$addedCount) {
    [$username, $owner, $district, $creditLimit, $outstanding_pct] = $retailerData;
    $outstanding = round($creditLimit * ($outstanding_pct / 100), 2);
    $storeName = "Sri Lanka Store - " . $username;

    // 1. Create user account
    $pw = strtolower(str_replace('R', '', $username)) . "123";
    $conn->query("INSERT IGNORE INTO users (username, password, role) VALUES ('$username', '$pw', 'retailer')");
    $userId = $conn->insert_id;
    if ($userId == 0) {
        $r = $conn->query("SELECT id FROM users WHERE username='$username'");
        $userId = $r->fetch_assoc()['id'];
    }

    // 2. Create retailer record
    $conn->query("INSERT IGNORE INTO retailers (user_id, distributor_id, store_name, owner_name, district, credit_limit, outstanding_balance, payment_due_days) 
                  VALUES ($userId, $distId, '$storeName', '$owner', '$district', $creditLimit, $outstanding, 30)");
    $retailerId = $conn->insert_id;
    if ($retailerId == 0) {
        $r = $conn->query("SELECT id FROM retailers WHERE store_name='$storeName'");
        $retailerId = $r->fetch_assoc()['id'];
    }

    // 3. Add 4–8 months of payment history (random delays)
    $numPayments = rand(4, 8);
    for ($p = 0; $p < $numPayments; $p++) {
        $daysAgoDue = ($p + 1) * 30;
        $daysLate   = [0, 0, 0, 10, 20, 45][array_rand([0, 0, 0, 10, 20, 45])];
        $daysAgoPaid = max(0, $daysAgoDue - $daysLate);
        $status = $daysLate > 0 ? 'late' : 'on_time';
        $amount = rand(8000, 20000);
        $conn->query("INSERT INTO payments (retailer_id, amount, due_date, payment_date, status) 
                      VALUES ($retailerId, $amount, DATE_SUB(NOW(), INTERVAL $daysAgoDue DAY), DATE_SUB(NOW(), INTERVAL $daysAgoPaid DAY), '$status')");
    }

    // 4. Add 3–6 historical orders with random items & quantities
    $numOrders = rand(3, 6);
    for ($o = 0; $o < $numOrders; $o++) {
        $daysAgo = rand(10, 180);
        $orderCode = strtoupper(substr($username, 0, 4)) . '-' . rand(1000, 9999);
        $numItems = rand(1, min(5, count($products)));
        $shuffledProducts = $products;
        shuffle($shuffledProducts);
        $selectedProducts = array_slice($shuffledProducts, 0, $numItems);

        $totalAmount = 0;
        $lineItems = [];
        foreach ($selectedProducts as $prod) {
            $qty = rand(5, 50);
            $subtotal = $prod['price'] * $qty;
            $totalAmount += $subtotal;
            $lineItems[] = ['product_id' => $prod['id'], 'qty' => $qty, 'price' => $prod['price'], 'subtotal' => $subtotal];
        }

        $paidPct = [0, 0.5, 1][array_rand([0, 0.5, 1])];
        $paidAmount = round($totalAmount * $paidPct, 2);
        $statuses = ['unpaid', 'partial', 'paid'];
        $status = $paidPct == 0 ? 'unpaid' : ($paidPct == 1 ? 'paid' : 'partial');

        $conn->query("INSERT INTO orders (order_code, retailer_id, total_amount, paid_amount, order_date, due_date, status) 
                      VALUES ('$orderCode', $retailerId, $totalAmount, $paidAmount, DATE_SUB(NOW(), INTERVAL $daysAgo DAY), DATE_ADD(DATE_SUB(NOW(), INTERVAL $daysAgo DAY), INTERVAL 30 DAY), '$status')");
        $orderId = $conn->insert_id;

        foreach ($lineItems as $item) {
            $conn->query("INSERT INTO order_items (order_id, product_id, quantity, unit_price, subtotal) 
                          VALUES ($orderId, {$item['product_id']}, {$item['qty']}, {$item['price']}, {$item['subtotal']})");
        }
    }

    $addedCount++;
    echo "✅ Added: <b>$username</b> | Store: $storeName | Credit: LKR " . number_format($creditLimit) . " | Orders: $numOrders | Payments: $numPayments<br>";
}

echo "<h3>Adding Retailers for PereraD...</h3>";
foreach ($pereraRetailers as $r) {
    addRetailer($conn, $pId, $r, $products, $addedCount);
}

echo "<h3>Adding Retailers for FernandoD...</h3>";
foreach ($fernandoRetailers as $r) {
    addRetailer($conn, $fId, $r, $products, $addedCount);
}

echo "<br><hr><strong>🎉 Done! $addedCount retailers added successfully!</strong>";
$conn->close();
?>
