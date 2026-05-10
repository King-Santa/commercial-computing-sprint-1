<?php
$conn = new mysqli("localhost", "root", "", "nestle_creditguard");
echo "<pre>";
echo "Running FRESH API Check...\n";

// Find a valid retailer, just pick the first one with ANY orders
$q = "SELECT u.username, u.password, r.id, r.store_name 
      FROM users u JOIN retailers r ON u.id = r.id 
      WHERE u.role = 'retailer' 
      AND EXISTS (SELECT 1 FROM orders WHERE retailer_id = r.id) LIMIT 1";
$res = $conn->query($q);
$r = $res->fetch_assoc();
if (!$r) die("No retailers with orders found!");

$user = $r['username'];
$pass = $r['password'];
echo "Attempting login for Retailer Store: {$r['store_name']} | User: $user\n";

// CURL LOGIN
$ch = curl_init("http://localhost:5000/api/login");
curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch, CURLOPT_POST, true);
curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode(['username'=>$user, 'password'=>$pass]));
curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
$tok = json_decode(curl_exec($ch), true)['token'];

if (!$tok) die("Login Failed.");
echo "Login Success!\nFetch /api/retailer/predictive-basket\n";

// CURL ENDPOINT
$ch2 = curl_init("http://localhost:5000/api/retailer/predictive-basket");
curl_setopt($ch2, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch2, CURLOPT_HTTPHEADER, ["Authorization: Bearer $tok"]);
$resp = curl_exec($ch2);

echo "\nJSON DATA RECEIVED:\n---------------------------------\n";
echo $resp;
echo "\n---------------------------------\n";
echo "</pre>";
?>
