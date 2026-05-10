<?php
$conn = new mysqli("localhost", "root", "", "nestle_creditguard");
echo "<pre>";

echo "Updating Schema...\n";
$res = $conn->query("SHOW COLUMNS FROM orders LIKE 'is_fulfilled'");

if ($res->num_rows == 0) {
    $conn->query("ALTER TABLE orders ADD COLUMN is_fulfilled TINYINT(1) DEFAULT 0");
    echo "Successfully added 'is_fulfilled' flag to Orders table.\n";
} else {
    echo "Column 'is_fulfilled' already exists.\n";
}

echo "--- Done ---\n";
echo "</pre>";
?>
