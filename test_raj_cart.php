<?php
echo "<pre>Running Direct API Check for 'raj stores'...\n\n";

// 1. Get auth token for retailer 'raj'
$payload = json_encode(['username' => 'raj', 'password' => 'retailer123']); // checking common creds
// Wait, let's just get the real creds from db
$conn = new mysqli("localhost", "root", "", "nestle_creditguard");
$r = $conn->query("SELECT u.username, u.password FROM users u JOIN retailers r ON u.id = r.id WHERE r.store_name LIKE '%raj%' AND u.role = 'retailer' LIMIT 1")->fetch_assoc();
$user = $r['username'];
$pass = $r['password']; // Assuming plaintext or known

echo "Attempting login as $user ...\n";

$ch = curl_init("http://localhost:5000/api/login");
curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch, CURLOPT_POST, true);
curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode(['username'=>$user, 'password'=>$pass]));
curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
$resp = curl_exec($ch);
$dat = json_decode($resp, true);

if(!isset($dat['token'])) {
    die("Login failed. Response: $resp");
}
$tok = $dat['token'];
echo "Login success. \n\nQuerying /api/retailer/predictive-basket ...\n";

$ch2 = curl_init("http://localhost:5000/api/retailer/predictive-basket");
curl_setopt($ch2, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch2, CURLOPT_HTTPHEADER, ["Authorization: Bearer $tok"]);
$res = curl_exec($ch2);

echo "RAW JSON RESPONSE:\n";
echo "------------------------------------\n";
echo $res;
echo "\n------------------------------------\n";

echo "</pre>";
?>
