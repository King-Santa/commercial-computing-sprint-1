const http = require('http');
http.get('http://localhost/ccc%20web/index.html', r => {
    let d='';
    r.on('data',c=>d+=c);
    r.on('end',()=>console.log('STATUS:',r.statusCode,'BODY:',d.substring(0, 500)));
}).on('error', console.error);
