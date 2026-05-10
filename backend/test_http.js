const http = require('http');
const jwt = require('jsonwebtoken');

const token = jwt.sign({ id: 1, username: 'hq_admin', role: 'hq' }, 'super_secret_nestle_key_2026', { expiresIn: '1h' });

const options = {
  hostname: 'localhost',
  port: 5000,
  path: '/api/inventory-health',
  method: 'GET',
  headers: {
    'Authorization': 'Bearer ' + token
  }
};

const req = http.request(options, res => {
  let data = '';
  res.on('data', chunk => { data += chunk; });
  res.on('end', () => {
    console.log('Status Code:', res.statusCode);
    if (res.statusCode >= 400) {
        console.error('Error Body:', data);
        process.exit(1);
    } else {
        console.log('Success Body:', data);
        process.exit(0);
    }
  });
});

req.on('error', error => {
  console.error('Request Error:', error);
  process.exit(1);
});

req.end();
