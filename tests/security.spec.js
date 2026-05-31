const { test, expect } = require('@playwright/test');

test.describe('Authentication & Security', () => {
    test('TC-S01: HQ Login with valid credentials', async ({ page }) => {
        await page.goto('index.html');
        await page.selectOption('#roleSelect', 'hq');
        await page.fill('#username', 'hq_admin');
        await page.fill('#password', 'hq_admin');
        await page.click('#btnSignIn');

        await expect(page).toHaveURL(/.*dashboard\.html/);
        await expect(page.locator('#hqDashboardCanvas')).toBeVisible();
    });

    test('TC-S02: Distributor blocked from /api/distributor-performance', async ({ request, page }) => {
        // Login as distributor to get token
        await page.goto('index.html');
        await page.selectOption('#roleSelect', 'distributor');
        await page.fill('#username', 'distributor1');
        await page.fill('#password', 'distributor1');
        await page.click('#btnSignIn');
        await expect(page).toHaveURL(/.*dashboard\.html/);

        const token = await page.evaluate(() => localStorage.getItem('token'));

        // Attempt API access directly
        const res = await request.get('http://localhost:5000/api/distributor-performance', {
            headers: { 'Authorization': `Bearer ${token}` }
        });

        expect(res.status()).toBe(403);
    });

    test('TC-S03: Direct URL Access Blocked (distributor_ranking.html)', async ({ page }) => {
        await page.goto('index.html');
        await page.selectOption('#roleSelect', 'distributor');
        await page.fill('#username', 'distributor1');
        await page.fill('#password', 'distributor1');
        await page.click('#btnSignIn');
        await expect(page).toHaveURL(/.*dashboard\.html/);

        // Force navigation to HQ-only page
        await page.goto('distributor_ranking.html');
        // Should redirect back to dashboard
        await expect(page).toHaveURL(/.*dashboard\.html/);
    });

    test('TC-S04: Direct URL Access Blocked (national_exposure.html)', async ({ page }) => {
        await page.goto('index.html');
        await page.selectOption('#roleSelect', 'distributor');
        await page.fill('#username', 'distributor1');
        await page.fill('#password', 'distributor1');
        await page.click('#btnSignIn');
        await expect(page).toHaveURL(/.*dashboard\.html/);

        // Force navigation to HQ-only page
        await page.goto('national_exposure.html');
        // Should redirect back to dashboard
        await expect(page).toHaveURL(/.*dashboard\.html/);
    });
});
