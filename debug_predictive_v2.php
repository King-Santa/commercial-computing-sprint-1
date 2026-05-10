<?php
$conn = new mysqli("localhost", "root", "", "nestle_creditguard");
echo "<pre>";
echo "=== Magic Cart Diagnostic V2 ===\n\n";
$res = $conn->query("SELECT id, store_name FROM retailers");
while($ret = $res->fetch_assoc()) {
    $rid = $ret['id'];
    $name = $ret['store_name'];
    
    $cQ = $conn->query("SELECT COUNT(*) as c FROM orders WHERE retailer_id = $rid");
    $c = $cQ->fetch_assoc()['c'];
    echo "Store: $name (#$rid) | Orders: $c\n";
    
    if ($c >= 2) {
        $thr = ceil($c * 0.75);
        $itemsQ = $conn->query("SELECT p.name, COUNT(DISTINCT o.id) as freq
                               FROM order_items oi
                               JOIN orders o ON oi.order_id = o.id
                               JOIN products p ON oi.product_id = p.id
                               WHERE o.retailer_id = $rid
                               GROUP BY p.name
                               HAVING freq >= $thr");
        
        $matched = 0;
        while($it = $itemsQ->fetch_assoc()) {
            echo "  - MATCH: {$it['name']} ({$it['freq']} orders)\n";
            $matched++;
        }
        echo "  => " . ($matched > 0 ? "ACTIVE MAGIC CART" : "HIDDEN (No 75% item)") . "\n";
    } else {
        echo "  => HIDDEN (<2 orders)\n";
    }
    echo "\n";
}
echo "</pre>";
?>
