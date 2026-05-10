const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, 'tests');
const files = fs.readdirSync(dir);

files.forEach(file => {
    if (file.endsWith('.spec.js')) {
        const filePath = path.join(dir, file);
        let content = fs.readFileSync(filePath, 'utf8');
        content = content.replace(/page\.goto\('\//g, "page.goto('");
        fs.writeFileSync(filePath, content);
    }
});
console.log('Fixed relative paths in tests!');
