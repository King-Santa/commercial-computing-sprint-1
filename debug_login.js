const { chromium } = require('@playwright/test');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('http://localhost/ccc%20web/index.html');
  await page.fill('#username', 'hq_admin');
  await page.fill('#password', 'hq_admin');
  await page.click('button[type="submit"]');
  
  // Wait a bit to see what happens
  await page.waitForTimeout(2000);
  
  const errorMsg = await page.textContent('#errorMsg');
  console.log('Error Message on Screen:', errorMsg);
  
  console.log('Current URL:', page.url());
  
  await browser.close();
})();
