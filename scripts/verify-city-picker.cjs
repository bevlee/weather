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
		assert.deepEqual(await page.locator('.views button').allTextContents(), ['Favourites', 'All cities']);
		assert.equal(await button('All cities').getAttribute('aria-pressed'), 'true');
		assert.equal(await country.inputValue(), 'China');
		const nations = await country.locator('option').allTextContents();
		assert.ok(!nations.includes('World') && nations.includes('Brazil') && nations.includes('United Kingdom'));
		assert.deepEqual(nations, [...nations].sort((a, b) => a.localeCompare(b, 'en')));
		const range = page.getByRole('combobox', { name: 'City range' });
		async function findChoice(city) {
			for (let i = 0; i < await range.locator('option').count(); i++) {
				if (await button(city).count()) break;
				await range.selectOption({ index: i });
			}
			await button(city).waitFor();
		}
		const search = page.getByRole('searchbox', { name: 'Search cities or countries' });
		await search.fill('xyzzyxyzzy');
		await page.getByText('No matching cities or countries.').waitFor();
		await search.fill('Singapore');
		await button('Singapore').waitFor();
		await button('Singapore Country ›').waitFor();
		await search.press('Enter');
		assert.equal(submissions.length, 0);
		await search.fill('sao paulo');
		await button('São Paulo, Brazil').waitFor();
		await search.fill('Brazil');
		await button('Brazil Country ›').tap();
		assert.equal(await country.inputValue(), 'Brazil');
		assert.equal(await search.inputValue(), '');
		assert.equal(await page.locator('.panel select').count(), 2);
		await findChoice('São Paulo, Brazil');
		await country.selectOption('China');
		const province = page.getByRole('combobox', { name: 'Province or region' });
		await province.selectOption({ label: 'Shanghai' });
		await findChoice('Shanghai, China');
		await button('Favourite Shanghai, China').tap();
		assert.equal(await button('Favourite Shanghai, China').getAttribute('aria-pressed'), 'true');
		assert.equal(submissions.length, 0);
		assert.equal(workers, 1);
		assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('wr-favourite-cities'))), ['1796236']);
		await page.evaluate(() => localStorage.removeItem('wr-favourite-labels'));
		await field.tap();
		await field.tap();
		assert.equal(await button('Favourites').getAttribute('aria-pressed'), 'true');
		await search.fill('Peking');
		await button('Beijing, China').waitFor();
		await search.press('Escape');
		assert.equal(await button('Favourites').getAttribute('aria-pressed'), 'true');
		await search.fill('北京');
		await button('Beijing, China').waitFor();
		await photo('search');
		await button('Beijing, China').tap();
		await expectCity('Beijing, China');
		await photo('beijing');
		assert.equal(submissions.length, 1);
		console.log('PASS country list, picker defaults, China device time zone and tap selection');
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
		assert.equal(workers, 1);
		await button('Remove current city from favourites').tap();
		assert.equal(await button('All cities').getAttribute('aria-pressed'), 'true');
		await country.waitFor();
		assert.equal(submissions.length, 2);
		assert.equal(workers, 2);
		await field.tap();
		console.log('PASS saved favourites load without a new worker and last removal opens All cities');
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
		await page.getByRole('combobox', { name: 'State or territory' }).selectOption({ label: 'New South Wales' });
		await findChoice('Sydney, NSW');
		await button('Sydney, NSW').tap();
		await expectCity('Sydney, NSW');
		await page.evaluate(() => window.finishLookup());
		await page.waitForTimeout(100);
		assert.equal(submissions.length, 3);
		console.log('PASS poor match, denied permission and manual choice overrides a late position');
		await page.route('**/?/location', route => route.abort());
		await field.tap();
		await country.selectOption('Japan');
		await page.getByRole('combobox', { name: 'Prefecture' }).selectOption({ label: 'Tokyo' });
		await findChoice('Tokyo, Japan');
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
		await findChoice('Ubud, Bali, Indonesia');
		await button('Favourite Ubud, Bali, Indonesia').tap();
		assert.equal(submissions.length, 4);
		assert.equal(workers, 2);
		await page.reload({ waitUntil: 'networkidle' });
		await field.tap();
		await button('Ubud, Bali, Indonesia').tap();
		await expectCity('Ubud, Bali, Indonesia');
		assert.equal(workers, 2);
		assert.equal(submissions.length, 5);
		assert.match(submissions[4], /1622846/);
		await page.setViewportSize({ width: 320, height: 680 });
		await page.getByRole('link', { name: 'Why I made this' }).tap();
		await page.waitForURL('**/#why-i-made-this');
		await page.waitForFunction(() => document.querySelector('#why-i-made-this').getBoundingClientRect().bottom <= innerHeight);
		await page.getByRole('link', { name: 'Back to My day' }).tap();
		await page.waitForURL('**/#my-day');
		await page.waitForFunction(() => document.querySelector('#my-day').getBoundingClientRect().top >= 0);
		await expectCity('Ubud, Bali, Indonesia');
		const fields = page.locator('.times input[type=time]');
		await button('Edit times').tap();
		await button('Cancel').tap();
		await page.getByRole('button', { name: /Edit Lunch time/ }).tap();
		assert.ok(await fields.nth(1).evaluate(el => el === document.activeElement));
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
