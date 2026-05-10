<?php
$conn = new mysqli("localhost", "root", "", "nestle_creditguard");
echo "<pre>";
$q = "SELECT u.username, r.store_name 
      FROM users u 
      JOIN retailers r ON u.id = r.id 
      WHERE r.id IN (4,7,8,9) AND u.role='retailer'";
$res = $conn->query($q);
while($row = $res->fetch_assoc()){
    echo "Store: {$row['store_name']} | Username: {$row['username']}\n";
}
echo "</pre>";
?>
