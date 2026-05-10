// Using built-in fetch

(async () => {
    try {
        // 1. Login to get token
        const loginRes = await fetch('http://localhost:5000/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'distributor1', password: 'distributor1' })
        });
        const loginData = await loginRes.json();
        const token = loginData.token;

        if (!token) {
            console.error('Failed to get token');
            process.exit(1);
        }

        // 2. Create Retailer
        const payload = {
            store_name: 'Test Debug Store ' + Date.now(),
            owner_name: 'Debug Owner',
            district: 'Colombo',
            tier: 'new',
            history: []
        };

        console.log('Sending Payload:', payload);

        const res = await fetch('http://localhost:5000/api/retailers', {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(payload)
        });

        const data = await res.json();
        console.log('Response Status:', res.status);
        console.log('Response Data:', data);

        process.exit(0);
    } catch (err) {
        console.error('Error:', err.message);
        process.exit(1);
    }
})();
