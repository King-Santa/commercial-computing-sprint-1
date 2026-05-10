<?php
$conn = new mysqli("localhost", "root", "", "nestle_creditguard");
echo "<pre>";
echo "=== Magic Cart Qualification Diagnostic ===\n\n";

// Get all available retailers with IDs and Names
$q = "SELECT id, store_name FROM retailers";
$res = $conn->query($q);

if(!$res) die("Query Failed: " . $conn->error);

while($ret = $res->fetch_assoc()) {
    $rid = $ret['id'];
    $name = $ret['store_name'];
    
    // Count total orders for this retailer
    $cntQ = $conn->query("SELECT COUNT(*) as c FROM orders WHERE retailer_id = $rid");
    $c = $cntQ->fetch_assoc()['c'];
    
    echo "Retailer ID #$rid: $name (Total Orders: $c)\n";
    
    if($c < 2) {
        echo "  -> STATUS: NOT ENOUGH HISTORY (<2 orders).\n\n";
        continue;
    }
    
    // Fetch items crossing the threshold
    $thresh = ceil($c * 0.75);
    
    $itemQ = $conn->query("SELECT p.name, COUNT(DISTINCT oi.order_id) as freq 
                           FROM order_items oi
                           JOIN orders o ON oi.order_id = o.id
                           JOIN products p ON oi.product_id = p.id
                           WHERE o.retailer_id = $rid
                           GROUP BY p.name
                           HAVING freq >= $thresh");
                           
    if(!$itemQ) {
         echo "  Query Error: " . $conn->error . "\n";
         continue;
    }
    
    $count = $itemQ->num_rows;
    
    while($it = $itemQ->fetch_assoc()){
        echo "  [+] MATCH: {$it['name']} ({$it['freq']}/$c times)\n";
    }
    
    if($count == 0) {
        echo "  -> STATUS: HIDDEN (Pattern does not hit 75% frequency).\n";
    } else {
        echo "  -> STATUS: ACTIVE! (WILL SHOW ON DASHBOARD!)\n";
    }
    echo "\n";
}

echo "</pre>";
?>
