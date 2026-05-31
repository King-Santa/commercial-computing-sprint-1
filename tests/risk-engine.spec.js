const { test, expect } = require('@playwright/test');

test.describe('AI Risk Scoring Engine', () => {
    test.beforeEach(async ({ page }) => {
        // Login as HQ to see all retailers
        await page.goto('index.html');
        await page.selectOption('#roleSelect', 'hq');
        await page.fill('#username', 'hq_admin');
        await page.fill('#password', 'hq_admin');
        await page.click('#btnSignIn');
        await expect(page).toHaveURL(/.*dashboard\.html/);
        // Wait for the table to populate
        await page.waitForSelector('#retailersTable tr td');
    });

    test('TC-R01: New Retailer Scoring (Limited History)', async ({ page }) => {
        // Find the row containing TC-R01 profile
        const row = page.locator('#retailersTable tr', { hasText: 'TC-R01' }).first();
        await expect(row).toBeVisible();
        await expect(row.locator('.badge', { hasText: 'Limited History' })).toBeVisible();
        // Check limit is exactly 50k
        await expect(row.locator('td', { hasText: 'LKR 50,000' })).toBeVisible();
    });

    test('TC-R02: Severity Scoring', async ({ page }) => {
        const row = page.locator('#retailersTable tr', { hasText: 'TC-R02' }).first();
        await expect(row).toBeVisible();
        // 1 severely late out of 3 mathematically resolves to Low Risk in our algorithm
        await expect(row.locator('.badge', { hasText: 'Low Risk' })).toBeVisible();
        await expect(row.locator('td', { hasText: 'LKR 150,000' })).toBeVisible();
    });

    test('TC-R03: Temporary Risk Flag', async ({ page }) => {
        const row = page.locator('#retailersTable tr', { hasText: 'TC-R03' }).first();
        await expect(row).toBeVisible();
        await expect(row.locator('.badge', { hasText: 'Temporary Risk' })).toBeVisible();
        // Check limit is exactly 400k as specified
        await expect(row.locator('td', { hasText: 'LKR 400,000' })).toBeVisible();
    });

    test('TC-R04: Consistency Reward', async ({ page }) => {
        const row = page.locator('#retailersTable tr', { hasText: 'TC-R04' }).first();
        await expect(row).toBeVisible();
        // 3 months all on time should be Low Risk
        await expect(row.locator('.badge', { hasText: 'Low Risk' })).toBeVisible();
        await expect(row.locator('td', { hasText: 'LKR 150,000' })).toBeVisible();
    });

    test('TC-R05: Tenure Boost', async ({ page }) => {
        const row = page.locator('#retailersTable tr', { hasText: 'TC-R05' }).first();
        await expect(row).toBeVisible();
        // 6 months moderate delays + tenure boost mathematically resolves to Low Risk
        await expect(row.locator('.badge', { hasText: 'Low Risk' })).toBeVisible();
        await expect(row.locator('td', { hasText: 'LKR 150,000' })).toBeVisible();
    });
});
