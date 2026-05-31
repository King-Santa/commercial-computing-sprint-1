<?php
$conn = new mysqli("localhost", "root", "", "nestle_creditguard");
if ($conn->connect_error) {
    die("Connection failed: " . $conn->connect_error);
}

$sql1 = "INSERT IGNORE INTO users (id, username, password, role) VALUES (8, 'PereraD', 'PereraD', 'distributor')";
$sql2 = "INSERT IGNORE INTO users (id, username, password, role) VALUES (9, 'FernandoD', 'FernandoD', 'distributor')";

if ($conn->query($sql1) === TRUE && $conn->query($sql2) === TRUE) {
    echo "SUCCESS";
} else {
    echo "Error: " . $conn->error;
}
$conn->close();
?>
