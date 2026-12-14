// Run against a local test build. Pass the Playwright module path if installed outside this project.
const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.argv[2] || 'playwright');
const base = process.argv[3] || 'http://localhost:4178';
const engine = process.env.BROWSER === 'webkit' ? webkit : chromium;
const origin = new URL(base).origin;
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Use a local test server.');

(async () => {
	const browser = await engine.launch({ headless: true, executablePath: engine === chromium ? process.env.CHROME_PATH : undefined });
	try {
		const context = await browser.newContext({
			viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, colorScheme: 'dark',
			timezoneId: 'Asia/Shanghai', serviceWorkers: 'block',
			geolocation: { latitude: 31.230417, longitude: 121.473792, accuracy: 100 }, permissions: ['geolocation']
		});
		const page = await context.newPage();
		const errors = [];
		const submissions = [];
		const external = [];
		let documents = 0;
		page.setDefaultTimeout(7500);
		page.on('pageerror', error => errors.push(error.message));
		page.on('request', req => {
			const url = new URL(req.url());
			if (url.origin !== origin) external.push(url.origin);
			if (req.isNavigationRequest()) documents++;
			if (url.search === '?/location') submissions.push(req.postData());
		});
		const field = page.locator('#city-picker');
		const locate = page.getByRole('button', { name: 'Use my location' });
		const expectCity = async place => {
			await page.waitForFunction(city => document.querySelector('#city-picker strong')?.textContent.trim() === city &&
				document.title.includes(city) && !document.querySelector('#city-picker').disabled, place);
		};
		const photo = async name => {
			if (process.env.SCREENSHOTS) await page.screenshot({ path: process.env.SCREENSHOTS + '/' + engine.name() + '-' + name + '.png' });
		};
		const button = name => page.getByRole('button', { name, exact: true });
		const country = page.getByRole('combobox', { name: 'Country', exact: true });
		let workers = 0;
		page.on('worker', () => workers++);
		await page.goto(base, { waitUntil: 'networkidle' });
		assert.equal((await locate.innerText()).trim(), 'Use my location');
		assert.doesNotMatch(await field.innerText(), /Change city/);
		await field.tap();
		assert.equal(await country.inputValue(), 'China');
		for (const [nation, city] of [
			['Australia', 'Sydney, NSW'], ['Japan', 'Kyoto, Japan'], ['Indonesia', 'Denpasar, Indonesia'],
			['World', 'London, United Kingdom'], ['China', 'Beijing, China']
		]) {
			await country.selectOption(nation);
			await button(city).waitFor();
			assert.equal(await page.locator('.choice').count(), 8);
		}
		await button('Favourite Shanghai, China').tap();
		assert.equal(await button('Favourite Shanghai, China').getAttribute('aria-pressed'), 'true');
		assert.equal(submissions.length, 0);
		assert.equal(workers, 0);
		assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('wr-favourite-cities'))), ['1796236']);
		await page.evaluate(() => localStorage.removeItem('wr-favourite-labels'));
		await photo('popular');
		await button('Beijing, China').tap();
		await expectCity('Beijing, China');
		await photo('beijing');
		assert.equal(submissions.length, 1);
		console.log('PASS quick picks, China device time zone and tap selection');
		await page.locator('.day').nth(1).tap();
		await page.waitForFunction(() => document.querySelector('header')?.textContent.includes('Tomorrow'));
		await locate.tap();
		await expectCity('Shanghai, China');
		await photo('located');
		assert.ok((await page.locator('header').innerText()).includes('Today'));
		assert.equal(submissions.length, 2);
		assert.match(submissions[1], /1796236/);
		assert.doesNotMatch(submissions[1], /31\.230|121\.473|latitude|longitude|accuracy|query/);
		const saved = (await context.cookies()).find(cookie => cookie.name === 'wr-settings');
		assert.ok(saved, 'Expected the city cookie. Use localhost or HTTPS so the browser can save it.');
		const settings = JSON.parse(decodeURIComponent(saved.value));
		assert.equal(settings.place, 'Shanghai, China');
		assert.equal(settings.lat, 31.2222);
		assert.equal(settings.lon, 121.4581);
		assert.equal(documents, 1);
		await page.reload({ waitUntil: 'networkidle' });
		await expectCity('Shanghai, China');
		assert.equal(submissions.length, 2);
		console.log('PASS location permission, city-only submission, week reset and saved city after reload');
		await field.tap();
		assert.equal(await button('Favourites').getAttribute('aria-pressed'), 'true');
		assert.equal(await page.locator('.choice').count(), 1);
		assert.equal(await button('Remove current city from favourites').getAttribute('aria-pressed'), 'true');
		await button('Remove current city from favourites').tap();
		await page.getByText(/Tap the star/).waitFor();
		assert.equal(submissions.length, 2);
		assert.equal(workers, 0);
		await field.tap();
		console.log('PASS saved favourites, removal and no directory worker on quick picks');
		await context.setGeolocation({ latitude: 0, longitude: 0, accuracy: 500 });
		await locate.tap();
		await page.getByText(/No reliable/).waitFor();
		await expectCity('Shanghai, China');
		await page.evaluate(() => Object.defineProperty(navigator, 'geolocation', { configurable: true,
			value: { getCurrentPosition: (_, failure) => failure({ code: 1 }) } }));
		await locate.tap();
		await page.getByText(/Location access is off/).waitFor();
		await photo('denied');
		await page.evaluate(() => {
			navigator.geolocation.getCurrentPosition = ok => { window.finishLookup = () => ok({ coords: { latitude: 31.23, longitude: 121.47, accuracy: 100 } }); };
		});
		await locate.tap();
		await page.getByText(/Finding your city/).waitFor();
		await field.tap();
		await country.selectOption('Australia');
		await button('Sydney, NSW').tap();
		await expectCity('Sydney, NSW');
		await page.evaluate(() => window.finishLookup());
		await page.waitForTimeout(100);
		assert.equal(submissions.length, 3);
		console.log('PASS poor match, denied permission and manual choice overrides a late position');
		await page.route('**/?/location', route => route.abort());
		await field.tap();
		await country.selectOption('Japan');
		await button('Tokyo, Japan').tap();
		await page.getByText(/Could not change city/).waitFor();
		await expectCity('Sydney, NSW');
		await page.unroute('**/?/location');
		await field.tap();
		await button('All cities').tap();
		for (const [nation, label, region] of [
			['Australia', 'State or territory', 'New South Wales'],
			['China', 'Province or region', 'Guangdong'],
			['Japan', 'Prefecture', 'Hokkaido'],
			['World', 'Other countries', 'Brazil'],
			['Indonesia', 'Province', 'Bali']
		]) {
			await country.selectOption(nation);
			const division = page.getByRole('combobox', { name: label, exact: true });
			await division.waitFor();
			assert.equal(await division.inputValue(), '');
			await division.selectOption({ label: region });
			await page.locator('.choice').first().waitFor();
			assert.ok(await page.locator('.choice').count() <= 30);
		}
		const range = page.getByRole('combobox', { name: 'City range' });
		for (let i = 0; i < await range.locator('option').count(); i++) {
			await range.selectOption({ index: i });
			if (await button('Ubud, Bali, Indonesia').count()) break;
		}
		await button('Favourite Ubud, Bali, Indonesia').tap();
		assert.equal(submissions.length, 4);
		assert.equal(workers, 1);
		await page.reload({ waitUntil: 'networkidle' });
		await field.tap();
		await button('Ubud, Bali, Indonesia').tap();
		await expectCity('Ubud, Bali, Indonesia');
		assert.equal(workers, 1);
		assert.equal(submissions.length, 5);
		assert.match(submissions[4], /1622846/);
		await page.setViewportSize({ width: 320, height: 680 });
		await button('Edit times').tap();
		const fields = page.locator('.times input[type=time]');
		const boxes = await fields.evaluateAll(inputs => inputs.map(input => input.getBoundingClientRect().toJSON()));
		assert.equal(boxes.length, 3);
		for (const [index, box] of boxes.entries()) {
			assert.equal(box.x, boxes[0].x);
			assert.ok(box.height >= 44 && box.right <= 320);
			if (index) assert.ok(box.top > boxes[index - 1].bottom);
		}
		assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
		await fields.nth(1).fill('12:45');
		await button('Save times').tap();
		await button('Edit times').waitFor();
		await page.locator('.moment').getByText('12:45pm').waitFor();
		console.log('PASS mobile time editor layout and save');
		assert.deepEqual(external, []);
		assert.deepEqual(errors, []);
		console.log('PASS regional browsing, network recovery and choosing a saved regional city without reloading the directory');
	} finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
