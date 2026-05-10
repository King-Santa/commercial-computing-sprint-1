<?php
$conn = new mysqli("localhost", "root", "", "nestle_creditguard");
echo "<pre>";

// 1. Find Avinash ID
$res = $conn->query("SELECT id FROM users WHERE username = 'avinash'");
$distId = $res->fetch_assoc()['id'] ?? 0;

if(!$distId) {
    die("Distributor 'avinash' not found.");
}

// 2. Ensure Inventory exists for Avinash
// Let's fetch existing inventory
$res = $conn->query("SELECT i.id, p.name, i.stock_on_hand, i.daily_demand FROM inventory i JOIN products p ON i.product_id = p.id WHERE i.distributor_id = $distId LIMIT 1");

if ($res->num_rows == 0) {
    echo "No inventory records found for distributor $distId. Seeding inventory now...\n";
    
    // Grab product list
    $prods = $conn->query("SELECT id FROM products");
    while($p = $prods->fetch_assoc()){
        $pid = $p['id'];
        // default valid entry
        $conn->query("INSERT IGNORE INTO inventory (product_id, distributor_id, stock_on_hand, daily_demand, batch_expiry) VALUES ($pid, $distId, 100, 5.00, '2026-12-31')");
    }
    
    // Refetch
    $res = $conn->query("SELECT i.id, p.name, i.stock_on_hand, i.daily_demand FROM inventory i JOIN products p ON i.product_id = p.id WHERE i.distributor_id = $distId LIMIT 1");
}

$invItem = $res->fetch_assoc();
$invId = $invItem['id'];
$prodName = $invItem['name'];

echo "Setting product '$prodName' (Inventory ID: $invId) to UNHEALTHY / CRITICAL.\n";

// Set to critical: stock must be < 7 * daily_demand
// Let's set stock to 5 and demand to 20. Result cover = 5/20 = 0.25 days. Very critical.
$conn->query("UPDATE inventory SET stock_on_hand = 5, daily_demand = 20 WHERE id = $invId");

echo "--- UPDATE COMPLETE ---\n";
echo "Product '$prodName' now has 5 units on hand vs 20/day demand.\n";
echo "Days of Cover = 0.25 (Threshold for Critical is < 7)\n";
echo "</pre>";
?>
