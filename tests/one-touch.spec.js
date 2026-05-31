const { test, expect } = require('@playwright/test');

test.describe('One-Touch Features Verification', () => {

    test('TC-Auto-01: Verify Magic Cart UI Renders and Expands for Retailer', async ({ page }) => {
        // 1. Access and Login
        await page.goto('index.html');
        await page.selectOption('#roleSelect', 'retailer');
        await page.fill('#username', 'retailer_r01');
        await page.fill('#password', 'retailer123');
        await page.click('#btnSignIn');
        
        // 2. Verify Dashboard Arrival
        await expect(page).toHaveURL(/.*retailer_dashboard\.html/);
        
        // 3. Wait for dynamically injected banner
        const banner = page.locator('#magicCartBanner');
        await expect(banner).toBeVisible({ timeout: 5000 });
        
        // 4. Perform Expand Action
        await page.click('button:has-text("View Details")');
        
        // 5. Validate internal content tray became visible
        const listContainer = page.locator('#magicHistoryList');
        await expect(listContainer).toBeVisible();
        
        // Confirm items actually generated in the container
        const rows = listContainer.locator('div[style*="flex-direction:column"] > div');
        const count = await rows.count();
        expect(count).toBeGreaterThan(0);
    });

    test('TC-Auto-02: Verify Warehouse Dynamic Allocation Flow', async ({ page }) => {
        // 1. Login as Distributor
        await page.goto('index.html');
        await page.selectOption('#roleSelect', 'distributor'); // Fix: Enforce role-specific login
        await page.fill('#username', 'distributor1');
        await page.fill('#password', 'distributor1');
        await page.click('#btnSignIn');
        
        // 2. Navigate to Warehouse Console
        const warehouseBtn = page.locator('#warehouseBtn');
        await expect(warehouseBtn).toBeVisible({ timeout: 5000 });
        await warehouseBtn.click();
        await expect(page).toHaveURL(/.*warehouse\.html/);
        
        // 3. Validate "Finishing First" Container presence
        const alertList = page.locator('#alertList');
        await expect(alertList).toBeVisible();

        // 4. Trigger Smart Allocate
        const allocateBtn = page.locator('#allocateBtn');
        await expect(allocateBtn).toBeEnabled();
        await allocateBtn.click();
        
        // 5. Assert Result Modal is visible (Smart Allocate results now show in modal)
        const modal = page.locator('#resultModalOverlay');
        await expect(modal).toBeVisible({ timeout: 5000 });
    });

});
