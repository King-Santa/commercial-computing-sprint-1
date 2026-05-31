const { test, expect } = require('@playwright/test');

test.describe('Visual Dashboards', () => {

    test('TC-V01: Doughnut Chart renders for HQ', async ({ page }) => {
        await page.goto('index.html');
        await page.selectOption('#roleSelect', 'hq');
        await page.fill('#username', 'hq_admin');
        await page.fill('#password', 'hq_admin');
        await page.click('#btnSignIn');
        await expect(page).toHaveURL(/.*dashboard\.html/);

        // Check if chart element is visible
        const canvas = page.locator('#hqDashboardCanvas');
        await expect(canvas).toBeVisible();
    });

    test('TC-V02: Scatter Plot renders for Distributor Ranking', async ({ page }) => {
        await page.goto('index.html');
        await page.selectOption('#roleSelect', 'hq');
        await page.fill('#username', 'hq_admin');
        await page.fill('#password', 'hq_admin');
        await page.click('#btnSignIn');
        
        await page.click('#rankingBtn');
        await expect(page).toHaveURL(/.*distributor_ranking\.html/);

        // Check if chart element is visible
        const canvas = page.locator('#scatterChart');
        await expect(canvas).toBeVisible();
    });

    test('TC-V03: Line Graph renders for National Exposure', async ({ page }) => {
        await page.goto('index.html');
        await page.selectOption('#roleSelect', 'hq');
        await page.fill('#username', 'hq_admin');
        await page.fill('#password', 'hq_admin');
        await page.click('#btnSignIn');
        
        await page.click('#exposureBtn');
        await expect(page).toHaveURL(/.*national_exposure\.html/);

        // Check if chart element is visible
        const canvas = page.locator('#exposureLineChart');
        await expect(canvas).toBeVisible();
    });

    test('TC-V04: Bar Chart renders for Inventory Health', async ({ page }) => {
        await page.goto('index.html');
        await page.selectOption('#roleSelect', 'hq');
        await page.fill('#username', 'hq_admin');
        await page.fill('#password', 'hq_admin');
        await page.click('#btnSignIn');
        
        await page.click('#inventoryBtn');
        await expect(page).toHaveURL(/.*inventory_health\.html/);

        // Check if chart element is visible
        const canvas = page.locator('#inventoryBarChart');
        await expect(canvas).toBeVisible();
    });

    test('TC-V05: Doughnut Chart Distributor View only shows own retailers', async ({ page }) => {
        await page.goto('index.html');
        await page.selectOption('#roleSelect', 'distributor');
        await page.fill('#username', 'distributor1');
        await page.fill('#password', 'distributor1');
        await page.click('#btnSignIn');
        await expect(page).toHaveURL(/.*dashboard\.html/);

        // HQ canvas should be hidden
        await expect(page.locator('#hqDashboardCanvas')).toBeHidden();
        
        // Wait for table to load and ensure no more than 5 retailers load for a single distributor
        await page.waitForSelector('#retailersTable tr td');
        const rows = await page.locator('#retailersTable tr').count();
        expect(rows).toBeLessThanOrEqual(6); // 5 data rows + 1 header row (if included in count, though typically tbody only has data)
    });

});
