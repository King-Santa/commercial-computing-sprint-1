<?php
$conn = new mysqli("localhost", "root", "", "nestle_creditguard");
if ($conn->connect_error) die("Connection failed: " . $conn->connect_error);

// ── GET DISTRIBUTOR IDs ───────────────────────────────────────────────────
$dist1 = $conn->query("SELECT id FROM users WHERE username='distributor1'")->fetch_assoc();
$dist2 = $conn->query("SELECT id FROM users WHERE username='avinash'")->fetch_assoc();
if (!$dist1 || !$dist2) die("ERROR: distributor1 or avinash not found in users table.");
$pId = $dist1['id'];
$fId = $dist2['id'];

// ── GET PRODUCT LIST ──────────────────────────────────────────────────────
$products = $conn->query("SELECT id, price FROM products")->fetch_all(MYSQLI_ASSOC);
if (empty($products)) die("ERROR: No products found.");

// ── 5 NEW RETAILERS — capital R suffix, random credit limits ─────────────
// Format: [username, owner_name, district, credit_limit, outstanding_pct, distributor_id]
$newRetailers = [
    ['KumaragamageR', 'Tharindu Kumaragamage', 'Kurunegala', rand(80000,  250000), rand(20, 95), $pId],
    ['DissanayakeR',  'Anusha Dissanayake',    'Badulla',    rand(50000,  200000), rand(15, 85), $pId],
    ['PereraGayanR',  'Gayan Perera',           'Ratnapura',  rand(100000, 300000), rand(30, 90), $fId],
    ['MadurawalaR',   'Roshan Madurawala',      'Hambantota', rand(60000,  180000), rand(10, 80), $fId],
    ['WijekoonR',     'Dilrukshi Wijekoon',     'Ampara',     rand(90000,  220000), rand(25, 88), $pId],
];

$addedCount = 0;

function addNewRetailer($conn, $retailerData, $products, &$addedCount) {
    [$username, $owner, $district, $creditLimit, $outstanding_pct, $distId] = $retailerData;
    $outstanding = round($creditLimit * ($outstanding_pct / 100), 2);
    $storeName   = "Sri Lanka Store - " . $username;

    // ── 1. User account ───────────────────────────────────────────────────
    $pw = strtolower(str_replace('R', '', $username)) . "123";
    $conn->query("INSERT IGNORE INTO users (username, password, role) VALUES ('$username', '$pw', 'retailer')");
    $userId = $conn->insert_id;
    if ($userId == 0) {
        $userId = $conn->query("SELECT id FROM users WHERE username='$username'")->fetch_assoc()['id'];
    }

    // ── 2. Retailer record ────────────────────────────────────────────────
    $conn->query("INSERT IGNORE INTO retailers
                    (user_id, distributor_id, store_name, owner_name, district, credit_limit, outstanding_balance, payment_due_days)
                  VALUES ($userId, $distId, '$storeName', '$owner', '$district', $creditLimit, $outstanding, 30)");
    $retailerId = $conn->insert_id;
    if ($retailerId == 0) {
        $retailerId = $conn->query("SELECT id FROM retailers WHERE store_name='$storeName'")->fetch_assoc()['id'];
    }

    // ── 3. Payment history (6–14 months) ─────────────────────────────────
    $numPayments = rand(6, 14);
    $lateOptions = [0, 0, 0, 5, 10, 20, 45];
    for ($p = 0; $p < $numPayments; $p++) {
        $daysAgoDue  = ($p + 1) * 30;
        $daysLate    = $lateOptions[array_rand($lateOptions)];
        $daysAgoPaid = max(0, $daysAgoDue - $daysLate);
        $status      = $daysLate > 0 ? 'late' : 'on_time';
        $amount      = rand(6000, 25000);
        $conn->query("INSERT INTO payments (retailer_id, amount, due_date, payment_date, status)
                      VALUES ($retailerId, $amount,
                              DATE_SUB(NOW(), INTERVAL $daysAgoDue DAY),
                              DATE_SUB(NOW(), INTERVAL $daysAgoPaid DAY),
                              '$status')");
    }

    // ── 4. Orders with random quantities ─────────────────────────────────
    $numOrders = rand(4, 8);
    for ($o = 0; $o < $numOrders; $o++) {
        $daysAgo   = rand(5, 200);
        $orderCode = strtoupper(substr($username, 0, 4)) . '-' . rand(1000, 9999);
        $numItems  = rand(1, min(6, count($products)));

        $shuffled = $products;
        shuffle($shuffled);
        $selected = array_slice($shuffled, 0, $numItems);

        $totalAmount = 0;
        $lineItems   = [];
        foreach ($selected as $prod) {
            $qty      = rand(1, 100);          // ← fully random quantity 1–100
            $subtotal = $prod['price'] * $qty;
            $totalAmount += $subtotal;
            $lineItems[] = [
                'product_id' => $prod['id'],
                'qty'        => $qty,
                'price'      => $prod['price'],
                'subtotal'   => $subtotal
            ];
        }

        $paidPct    = [0, 0.25, 0.5, 0.75, 1][array_rand([0, 0.25, 0.5, 0.75, 1])];
        $paidAmount = round($totalAmount * $paidPct, 2);
        $status     = $paidPct == 0 ? 'unpaid' : ($paidPct == 1 ? 'paid' : 'partial');

        $conn->query("INSERT INTO orders
                        (order_code, retailer_id, total_amount, paid_amount, order_date, due_date, status)
                      VALUES ('$orderCode', $retailerId, $totalAmount, $paidAmount,
                              DATE_SUB(NOW(), INTERVAL $daysAgo DAY),
                              DATE_ADD(DATE_SUB(NOW(), INTERVAL $daysAgo DAY), INTERVAL 30 DAY),
                              '$status')");
        $orderId = $conn->insert_id;

        foreach ($lineItems as $item) {
            $conn->query("INSERT INTO order_items (order_id, product_id, quantity, unit_price, subtotal)
                          VALUES ($orderId, {$item['product_id']}, {$item['qty']}, {$item['price']}, {$item['subtotal']})");
        }
    }

    $addedCount++;
    echo "✅ <b>$username</b> | District: $district | Credit Limit: LKR " . number_format($creditLimit)
        . " | Outstanding: " . $outstanding_pct . "% | Orders: $numOrders | Payments: $numPayments<br>";
}

echo "<h2>🏪 Adding 5 New Retailers...</h2>";
foreach ($newRetailers as $r) {
    addNewRetailer($conn, $r, $products, $addedCount);
}

echo "<br><hr><strong>🎉 Done! $addedCount retailers added with capital R, random credit limits, orders & quantities.</strong>";
$conn->close();
?>
