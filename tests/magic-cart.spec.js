const { test, expect } = require('@playwright/test');

test.describe('Magic Cart Predictive Suite', () => {

    test('TC-Magic-01: Complete Lifecycle Test', async ({ page }) => {
        // Step 1: Login to demo history account
        await page.goto('index.html');
        await page.selectOption('#roleSelect', 'retailer');
        await page.fill('#username', 'retailer_r01');
        await page.fill('#password', 'retailer123');
        await page.click('#btnSignIn');
        
        // Step 2: Confirm arrival at dashboard
        await expect(page).toHaveURL(/.*retailer_dashboard\.html/);
        
        // Step 3: Confirm Predictive Banner gracefully loads
        const banner = page.locator('#magicCartBanner');
        await expect(banner).toBeVisible({ timeout: 5000 });
        
        // Step 4: Test Discrete Drawer Logic
        await page.click('button:has-text("View Details")');
        const listContainer = page.locator('#magicHistoryList');
        await expect(listContainer).toBeVisible();
        
        // Step 5: Trigger the Automation Hydration
        await page.click('button:has-text("Add Basket")');
        
        // Step 6: Confirm visual update success (Toast or Opened Sidebar)
        const confirmElement = page.locator('.ph-shopping-cart-simple, .toast-success').first();
        await expect(confirmElement).toBeVisible();
    });

});
