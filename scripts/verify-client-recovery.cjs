// Usage: node scripts/verify-client-recovery.cjs <playwright-module> [base-url]
// Run against a local production build with PUSH_SCHEDULER=off.
const assert = require('node:assert/strict');
const { chromium } = require(process.argv[2] || 'playwright');
const base = process.argv[3] || 'http://127.0.0.1:4190';
(async () => {
 const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
 try {
  for (const changed of [false, true]) {
   const page = await browser.newPage({ serviceWorkers: 'block' });
   let documents = 0;
   let blocked = 0;
   page.on('request', request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents++; });
   await page.route('**/_app/immutable/nodes/2.*.js', route => {
    if (documents === 1 || !changed) { blocked++; return route.fulfill({ status: 404, body: 'Not found' }); }
    return route.continue();
   });
   if (changed) await page.route('**/_app/version.json', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ version: 'simulated-next-build' }) }));
   const response = await page.goto(base);
   assert.equal(response.status(), 200);
   assert.ok(response.headers()['x-request-id']);
   if (changed) {
    for (let attempt = 0; documents < 2 && attempt < 100; attempt++) await page.waitForTimeout(100);
    await page.locator('#city-search').waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(documents, 2, 'One reload should recover an outdated client');
    assert.equal(await page.locator('h1').first().innerText().then(text => text.includes('500')), false);
    console.log('PASS: missing old module + new release => one reload and working app');
   } else {
    await page.getByText(/Could not open the app/).waitFor({ timeout: 15000 });
    await page.waitForTimeout(1000);
    assert.equal(documents, 1, 'No reload loop for same-release/network errors');
    console.log('PASS: missing current module => visible reference, no reload loop');
   }
   assert.ok(blocked > 0);
   await page.close();
  }
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
