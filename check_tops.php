<?php
$conn = new mysqli("localhost", "root", "", "nestle_creditguard");
echo "<pre>";

// Fetch all retailers that are NOT high risk, order by their past volume or high credit limit
$res = $conn->query("SELECT r.store_name, r.credit_limit, r.outstanding_balance, u.username as dist
                     FROM retailers r
                     JOIN users u ON r.distributor_id = u.id
                     ORDER BY (r.credit_limit - r.outstanding_balance) DESC
                     LIMIT 5");

echo "TOP PARTNERS READY FOR EXCESS SUPPLY:\n";
echo "====================================\n";
while($r = $res->fetch_assoc()){
    $avail = number_format($r['credit_limit'] - $r['outstanding_balance'], 2);
    echo "- {$r['store_name']} (Dist: {$r['dist']}) - Available Credit: LKR $avail\n";
}
echo "</pre>";
?>
