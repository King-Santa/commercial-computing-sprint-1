<?php
$conn = new mysqli("localhost", "root", "", "nestle_creditguard");
if ($conn->connect_error) die("DB error: " . $conn->connect_error);

$res = $conn->query("SELECT id, username, role FROM users ORDER BY id LIMIT 50");
echo "<pre>";
while ($row = $res->fetch_assoc()) {
    echo $row['id'] . " | " . $row['role'] . " | " . $row['username'] . "\n";
}
echo "</pre>";
$conn->close();
?>
