<?php
echo "<pre>";
echo "Debugging Allocation Matrix Endpoint...\n\n";

// 1. Get a valid Distributor User via SQL
$conn = new mysqli("localhost", "root", "", "nestle_creditguard");
$res = $conn->query("SELECT username, password FROM users WHERE role = 'distributor' LIMIT 1");
$u = $res->fetch_assoc();
if(!$u) die("No distributor found to test.");
$username = $u['username'];
$password = $u['password'];
echo "Attempting test login for: $username\n";

// 2. Perform Login via cURL to get real token
$ch = curl_init('http://localhost:5000/api/login');
curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch, CURLOPT_POST, true);
curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode(['username'=>$username, 'password'=>$password]));
curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
$resp = curl_exec($ch);
$loginInfo = json_decode($resp, true);

if(!isset($loginInfo['token'])) {
    die("Login failed. Response: $resp\n");
}
$token = $loginInfo['token'];
echo "Login successful. Token obtained.\n\n";

// 3. Hit the Matrix Endpoint
echo "Querying /api/warehouse/allocation-matrix...\n";
$ch2 = curl_init('http://localhost:5000/api/warehouse/allocation-matrix');
curl_setopt($ch2, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch2, CURLOPT_HTTPHEADER, ["Authorization: Bearer $token"]);
$matrixResp = curl_exec($ch2);
$status = curl_getinfo($ch2, CURLINFO_HTTP_CODE);

echo "HTTP STATUS RETURNED: $status\n";
echo "RAW SERVER RESPONSE:\n";
echo "--------------------------------\n";
echo $matrixResp;
echo "\n--------------------------------\n";

if($status == 404) {
    echo "\n[DIAGNOSIS]: 404 Not Found. The Node server has NOT been restarted yet, so it doesn't know about the new code.";
} else if ($status == 500) {
    echo "\n[DIAGNOSIS]: 500 Server Error. There is a bug/typo in the new query code logic.";
} else if ($status == 200) {
    echo "\n[DIAGNOSIS]: 200 OK. The server logic works! The user's issue is likely local authentication cache or frontend related.";
}

echo "</pre>";
?>
