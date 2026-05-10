const bcrypt = require('bcryptjs');

async function test() {
    const hash = '$2a$10$/s/LIYgqnWOmVgZazpOkFeJ5FCu6yK8ONFnhCSSmKWllUhf5wHOga';
    console.log('hq_admin:', await bcrypt.compare('hq_admin', hash));
    console.log('admin123:', await bcrypt.compare('admin123', hash));
    console.log('password:', await bcrypt.compare('password', hash));
    process.exit(0);
}
test();
