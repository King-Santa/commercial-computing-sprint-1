const fetch = require('node-fetch');

(async () => {
    try {
        const response = await fetch('http://localhost:5000/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'hq_admin', password: 'hq_admin' })
        });
        const data = await response.json();
        console.log('STATUS:', response.status);
        console.log('DATA:', data);
    } catch (e) {
        console.error('ERROR:', e.message);
    }
})();
