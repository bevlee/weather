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
		const field = page.getByRole('combobox', { name: 'Forecast city' });
		const locate = page.getByRole('button', { name: 'Use my location' });
		const heart = page.getByRole('button', { name: /^Favourite / });
		const groups = page.getByRole('group', { name: 'Popular cities' });
		const savedIds = () => page.evaluate(() => JSON.parse(localStorage.getItem('wr-favourite-cities')));
		const toggleHeart = async saved => {
			const count = submissions.length;
			await heart.tap();
			assert.equal(await heart.getAttribute('aria-pressed'), String(saved));
			assert.equal(submissions.length, count);
		};
		const expectCity = async place => {
			await page.waitForFunction(city => document.querySelector('#city-search')?.value === city &&
				document.title.includes(city) && !document.querySelector('#city-search').disabled, place);
		};
		const showTomorrow = async () => {
			await page.getByRole('button', { name: 'Next day' }).tap();
			await page.waitForFunction(() => {
				const cards = document.querySelectorAll('.forecast-day');
				return document.querySelector('.day-controls')?.textContent.includes('Tomorrow') &&
					Math.abs(cards[1].getBoundingClientRect().left - cards[1].parentElement.getBoundingClientRect().left) < 1;
			});
		};
		const photo = async name => {
			if (process.env.SCREENSHOTS) await page.screenshot({ path: process.env.SCREENSHOTS + '/' + engine.name() + '-' + name + '.png' });
		};
		await page.goto(base, { waitUntil: 'networkidle' });
		assert.equal(submissions.length, 0);
		await toggleHeart(true);
		assert.deepEqual(await savedIds(), ['sydney']);
		await toggleHeart(false);
		assert.deepEqual(await savedIds(), []);
		await field.tap();
		await photo('suggestions');
		assert.equal(await page.getByRole('button', { name: /China/ }).getAttribute('aria-pressed'), 'true');
		await page.getByRole('button', { name: 'Australia' }).tap();
		await page.getByRole('option', { name: /Sydney/ }).waitFor();
		assert.match(await page.getByRole('option').first().innerText(), /Sydney/);
		await page.getByRole('button', { name: 'World', exact: true }).tap();
		await page.getByRole('option', { name: /London/ }).waitFor();
		await page.getByRole('button', { name: /China/ }).tap();
		await page.getByRole('option', { name: /Beijing/ }).tap();
		await expectCity('Beijing, China');
		await photo('beijing');
		assert.equal(submissions.length, 1);
		console.log('PASS quick picks, China device time zone and tap selection');
		await showTomorrow();
		await locate.tap();
		await expectCity('Shanghai, China');
		await photo('located');
		assert.ok((await page.locator('.day-controls').innerText()).includes('Today'));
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
		await field.fill('guang');
		await page.getByRole('button', { name: 'Clear search' }).tap();
		await page.getByRole('button', { name: 'Clear search' }).waitFor({ state: 'hidden' });
		assert.equal(await field.inputValue(), '');
		await field.fill('深圳');
		await photo('han');
		await field.press('Enter');
		await expectCity('Shenzhen, China');
		await field.tap();
		await page.waitForFunction(() => document.querySelector('#city-search').selectionStart === 0 &&
			document.querySelector('#city-search').selectionEnd > 0);
		await page.keyboard.type('CAN');
		assert.equal(await field.inputValue(), 'CAN');
		await field.press('ArrowDown');
		await field.press('Enter');
		await expectCity('Canberra, ACT');
		await field.tap();
		await field.fill('Sao Paulo');
		await page.getByRole('option', { name: /São Paulo/ }).tap();
		await expectCity('São Paulo, Brazil');
		await field.tap();
		await field.fill('no-such-place-9876');
		await page.getByText(/No match/).waitFor();
		await field.press('Escape');
		assert.equal(await field.inputValue(), 'São Paulo, Brazil');
		assert.equal(submissions.length, 5);
		assert.equal(documents, 2);
		console.log('PASS Chinese input, clear, replace, keyboard, international lookup and cancel');
		await context.setGeolocation({ latitude: 0, longitude: 0, accuracy: 500 });
		await locate.tap();
		await page.getByText(/No reliable/).waitFor();
		assert.equal(await field.inputValue(), 'São Paulo, Brazil');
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
		await field.fill('SYD');
		await field.press('Enter');
		await expectCity('Sydney, NSW');
		await page.evaluate(() => window.finishLookup());
		await page.waitForTimeout(100);
		assert.equal(submissions.length, 6);
		assert.equal(await field.inputValue(), 'Sydney, NSW');
		console.log('PASS poor match, denied permission and manual choice overrides a late position');
		await toggleHeart(true);
		await page.route('**/?/location', route => route.abort());
		await field.tap();
		await field.fill('SHA');
		await field.press('Enter');
		await page.getByText(/Could not change city/).waitFor();
		assert.equal(await field.inputValue(), 'Sydney, NSW');
		assert.equal(await heart.getAttribute('aria-pressed'), 'true');
		await photo('network-error');
		await page.unroute('**/?/location');
		await field.tap();
		await field.fill('Shanghai');
		await field.press('Enter');
		await expectCity('Shanghai, China');
		assert.equal(submissions.length, 8);
		assert.equal(await heart.getAttribute('aria-pressed'), 'false');
		console.log('PASS offline recovery, previous forecast and favourite retained, retry');

		await showTomorrow();
		await toggleHeart(true);
		assert.match(await page.locator('.day-controls').innerText(), /Tomorrow/);
		for (const [query, place] of [['Sao Paulo', 'São Paulo, Brazil'], ['Newcastle, NSW', 'Newcastle, NSW'], ['Bathurst', 'Bathurst, NSW']]) {
			await field.tap();
			await field.fill(query);
			await field.press('Enter');
			await expectCity(place);
			await toggleHeart(true);
		}
		assert.deepEqual(await savedIds(), ['2176632', 'newcastle', '3448439', '1796236', 'sydney']);
		assert.equal(submissions.length, 11);
		assert.equal(documents, 2);
		await page.reload({ waitUntil: 'networkidle' });
		await expectCity('Bathurst, NSW');
		assert.equal(await heart.getAttribute('aria-pressed'), 'true');
		await photo('saved');
		await field.tap();
		const options = page.getByRole('option');
		const ids = () => options.evaluateAll(rows => rows.map(row => row.id));
		assert.deepEqual((await ids()).slice(0, 4), ['city-2176632', 'city-newcastle', 'city-sydney', 'city-melbourne']);
		assert.equal((await ids()).filter(id => id === 'city-sydney').length, 1);
		await photo('favourites');
		await groups.getByRole('button', { name: /China/ }).tap();
		assert.deepEqual((await ids()).slice(0, 2), ['city-1796236', 'city-1816670']);
		await photo('china');
		await groups.getByRole('button', { name: 'World' }).tap();
		assert.match(await options.first().innerText(), /São Paulo/);
		await options.first().tap();
		await expectCity('São Paulo, Brazil');
		await toggleHeart(false);
		await page.reload({ waitUntil: 'networkidle' });
		await expectCity('São Paulo, Brazil');
		assert.equal(await heart.getAttribute('aria-pressed'), 'false');
		await field.tap();
		assert.ok(!(await ids()).includes('city-3448439'));
		await groups.getByRole('button', { name: 'Australia' }).tap();
		await field.press('ArrowDown');
		await field.press('Enter');
		await expectCity('Bathurst, NSW');
		assert.equal(await heart.getAttribute('aria-pressed'), 'true');
		assert.equal(submissions.length, 13);
		console.log('PASS favourites across groups, reload, removal, touch and keyboard selection, no extra requests');

		await page.evaluate(() => localStorage.setItem('wr-favourite-cities', 'malformed'));
		await page.reload({ waitUntil: 'networkidle' });
		assert.equal(await heart.getAttribute('aria-pressed'), 'false');
		await page.evaluate(() => {
			Storage.prototype.setItem = () => { throw new DOMException('Storage unavailable', 'QuotaExceededError'); };
		});
		await toggleHeart(true);
		await page.getByText(/only available for this visit/).waitFor();
		await field.tap();
		assert.match(await options.first().innerText(), /Bathurst/);
		assert.deepEqual(external, []);
		assert.deepEqual(errors, []);
		console.log('PASS corrupt or unavailable storage, no external location requests');
	} finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
