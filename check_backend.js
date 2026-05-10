const http = require('http');
http.get('http://localhost:5000/api/health', (res) => {
    console.log('Backend is running, Status:', res.statusCode);
    process.exit(0);
}).on('error', (e) => {
    console.log('Backend is NOT running:', e.message);
    process.exit(1);
});
