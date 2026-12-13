<script lang="ts">
	import type { SubmitFunction } from '$app/forms';
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import CityPicker from '#lib/CityPicker.svelte';
	import HourlyChart from '#lib/HourlyChart.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let activeDay = $state(0);
	let dayCards = $state<HTMLDivElement>();
	const b = $derived(data.week[activeDay] ?? data.briefing);
	function stopReading() {
		if (speechAvailable) speechSynthesis.cancel();
		speaking = false;
	}
	function selectDay(index: number) {
		stopReading();
		activeDay = index;
		dayCards?.scrollTo({ left: index * ((dayCards?.clientWidth ?? 0) + 14), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
	}
	function onDayScroll() {
		if (!dayCards) return;
		const index = Math.max(0, Math.min(data.week.length - 1, Math.round(dayCards.scrollLeft / (dayCards.clientWidth + 14))));
		if (index !== activeDay) { stopReading(); activeDay = index; }
	}

	let speaking = $state(false);
	let changingCity = $state(false);
	let cityError = $state('');
	let fromNotification = $state(false);
	let installGuideOpen = $state(false);
	let installVideo = $state<HTMLVideoElement>();
	let installPlaying = $state(false);
	let installLoading = $state(false);
	let installError = $state('');
	$effect(() => { if (!installGuideOpen) { installPlaying = false; installError = ''; } });
	async function toggleInstallVideo() {
		if (!installVideo) return;
		installError = '';
		if (!installVideo.paused) { installVideo.pause(); return; }
		installLoading = true;
		try { await installVideo.play(); }
		catch { installError = 'Could not play the guide. Try again or open the video below.'; }
		finally { installLoading = false; }
	}

	let voices = $state<SpeechSynthesisVoice[]>([]);
	let voiceURI = $state('');
	let voiceRate = $state('1');
	let speechAvailable = $state(false);
	let voiceMessage = $state('');

	function saveVoice() {
		try {
			localStorage.setItem('wr-voice', voiceURI);
			localStorage.setItem('wr-voice-rate', String(voiceRate));
			voiceMessage = 'Voice saved.';
		} catch {
			voiceMessage = 'Voice selected for this visit. Device storage is unavailable.';
		}
	}

	function speak(text = b?.spoken) {
		if (!text || !speechAvailable) return;
		const u = new SpeechSynthesisUtterance(text);
		const voice = voices.find((v) => v.voiceURI === voiceURI);
		if (voice) u.voice = voice;
		u.lang = voice?.lang ?? 'en-AU';
		u.rate = Number(voiceRate);
		u.onstart = () => {
			speaking = true;
			fromNotification = false;
		};
		u.onend = () => (speaking = false);
		u.onerror = (event) => {
			speaking = false;
			if (event.error !== 'canceled' && event.error !== 'interrupted') voiceMessage = 'Could not play speech. Try another voice or tap Play again.';
		};
		speechSynthesis.cancel();
		speechSynthesis.speak(u);
	}

	onMount(() => {
		speechAvailable = 'speechSynthesis' in window;
		if (!speechAvailable) return;
		try {
			voiceURI = localStorage.getItem('wr-voice') ?? '';
			const savedRate = localStorage.getItem('wr-voice-rate');
			if (savedRate && ['0.8', '0.9', '1', '1.1', '1.2'].includes(savedRate)) voiceRate = savedRate;
		} catch { /* Keep device defaults when storage is unavailable. */ }
		const loadVoices = () => {
			voices = speechSynthesis.getVoices().sort((a, b) =>
				Number(b.lang.startsWith('en')) - Number(a.lang.startsWith('en')) || a.name.localeCompare(b.name));
		};
		loadVoices();
		speechSynthesis.addEventListener('voiceschanged', loadVoices);
		return () => {
			speechSynthesis.removeEventListener('voiceschanged', loadVoices);
			speechSynthesis.cancel();
		};
	});

	function toggleSpeech() {
		if (speaking) {
			speechSynthesis.cancel();
			speaking = false;
		} else speak();
	}

	// ---------- Notifications ----------
	type PushState = 'loading' | 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on';
	let push = $state<PushState>('loading');
	let pushBusy = $state(false);
	let pushMessage = $state('');

	const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
	const isStandalone = () =>
		matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

	function urlBase64ToUint8Array(base64: string) {
		const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
		return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
	}

	async function postPush(body: object) {
		const res = await fetch('/api/push', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
		if (!res.ok) throw new Error((await res.text()) || res.statusText);
	}

	async function enablePush() {
		pushBusy = true;
		pushMessage = '';
		try {
			const permission = await Notification.requestPermission();
			if (permission !== 'granted') {
				push = permission === 'denied' ? 'denied' : 'off';
				return;
			}
			const reg = await navigator.serviceWorker.ready;
			const { publicKey } = await (await fetch('/api/push')).json();
			const sub =
				(await reg.pushManager.getSubscription()) ??
				(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) }));
			await postPush({ action: 'subscribe', subscription: sub.toJSON(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
			push = 'on';
			pushMessage = 'Morning notifications are on.';
		} catch (e) {
			pushMessage = `Couldn't turn on notifications: ${(e as Error).message}`;
		} finally {
			pushBusy = false;
		}
	}

	async function disablePush() {
		pushBusy = true;
		try {
			const reg = await navigator.serviceWorker.ready;
			const sub = await reg.pushManager.getSubscription();
			await postPush({ action: 'unsubscribe', endpoint: sub?.endpoint });
			await sub?.unsubscribe();
			push = 'off';
			pushMessage = '';
		} catch (e) {
			pushMessage = `Couldn't turn off notifications: ${e instanceof Error ? e.message : 'Please try again.'}`;
		} finally {
			pushBusy = false;
		}
	}

	async function testPush() {
		pushBusy = true;
		pushMessage = '';
		try {
			await postPush({ action: 'test' });
			pushMessage = 'Sent. It should arrive in a few seconds.';
		} catch (e) {
			pushMessage = `Test failed: ${(e as Error).message}`;
		} finally {
			pushBusy = false;
		}
	}

	onMount(async () => {
		// Opened by tapping the morning notification: try to start speaking straight away.
		const url = new URL(location.href);
		if (url.searchParams.get('play') === '1') {
			fromNotification = true;
			url.searchParams.delete('play');
			history.replaceState(history.state, '', url);
			// Voices load asynchronously on first use.
			if ('speechSynthesis' in window) speak();
		}

		if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
			push = isIos() && !isStandalone() ? 'needs-install' : 'unsupported';
			return;
		}
		if (Notification.permission === 'denied') {
			push = 'denied';
			return;
		}
		try {
			const reg = await navigator.serviceWorker.ready;
			const sub = await reg.pushManager.getSubscription();
			if (sub) await postPush({ action: 'subscribe', subscription: sub.toJSON(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
			push = sub ? 'on' : 'off';
		} catch {
			push = 'off';
			pushMessage = 'Could not check notifications. Try turning them on again.';
		}
	});

	const changeCity: SubmitFunction<{ settings: PageProps['data']['settings']; briefing: NonNullable<PageProps['data']['briefing']>; week: PageProps['data']['week'] }, { message: string }> = () => {
		changingCity = true;
		cityError = '';
		return async ({ result }) => {
			changingCity = false;
			if (result.type === 'success' && result.data && 'briefing' in result.data && 'settings' in result.data) {
				if (speechAvailable) speechSynthesis.cancel();
				speaking = false;
				activeDay = 0;
				data = { ...data, settings: result.data.settings, briefing: result.data.briefing, week: result.data.week, error: null };
				if (dayCards) dayCards.scrollTo({ left: 0, behavior: 'instant' });
			} else {
				cityError = result.type === 'failure' && result.data && 'message' in result.data ? result.data.message : 'Could not change city. Please try again.';
			}
		};
	};

</script>

<svelte:head>
	<title>{b ? `${b.min}–${b.max}° · ${b.place}` : 'Weather report'}</title>
</svelte:head>

<main>
	<form class="location-form" method="POST" action="?/location" aria-busy={changingCity} use:enhance={changeCity}>
		<CityPicker place={data.settings.place} busy={changingCity} />
		{#if cityError}<p class="error" role="alert">{cityError}</p>{/if}
	</form>
	{#if data.error || !b}
		<p class="error">{data.error}</p>
	{:else}
		<nav class="day-picker" aria-label="Forecast day">
			{#each data.week as day, index (day.date)}
				<button class:current={index === activeDay} aria-current={index === activeDay ? 'date' : undefined} onclick={() => selectDay(index)}>
					<span>{index < 2 ? day.dayLabel : new Intl.DateTimeFormat('en-AU', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${day.date}T12:00:00Z`))}</span>
					<small>{day.min}°–{day.max}°</small>
				</button>
			{/each}
		</nav>
		<div class="day-controls">
			<button class="secondary" disabled={activeDay === 0} onclick={() => selectDay(activeDay - 1)} aria-label="Previous day">←</button>
			<p aria-live="polite">{b.dayLabel} · {activeDay + 1} of {data.week.length}</p>
			<button class="secondary" disabled={activeDay === data.week.length - 1} onclick={() => selectDay(activeDay + 1)} aria-label="Next day">→</button>
		</div>
		{#key data.settings.place}
		<div class="day-cards" bind:this={dayCards} onscroll={onDayScroll}>
		{#each data.week as day, index (day.date)}
			<article class="forecast-day" aria-label={`${day.dayLabel} forecast`} aria-roledescription="slide" inert={index !== activeDay} aria-hidden={index !== activeDay}>
		<header>
			<h1><span class="range">{day.min}°–{day.max}°</span> <span class="cond">{day.conditions}</span></h1>
		</header>

		<section class="tiles" aria-label="Commute">
			<div class="tile">
				<p class="tile-label">Leave · {day.leave.label}</p>
				<p class="tile-value">{day.leave.temp}°</p>
				<p class="tile-sub">feels {day.leave.feels}° · UV {day.leave.uv} · rain {day.leave.rain}%</p>
			</div>
			<div class="tile">
				<p class="tile-label">Home · {day.home.label}</p>
				<p class="tile-value">{day.home.temp}°</p>
				<p class="tile-sub">feels {day.home.feels}° · UV {day.home.uv} · rain {day.home.rain}%</p>
			</div>
		</section>

		<section class="card sun" class:needed={day.uv.from !== null} aria-label="Sunscreen">
			<p class="card-title">
				<span aria-hidden="true">{day.uv.from !== null ? '☀︎' : '☁︎'}</span>
				{#if day.uv.from}Sunscreen from {day.uv.from} to {day.uv.until}{:else}No sunscreen needed{/if}
			</p>
			<p>{day.uv.advice}</p>
			<p class="uv-note">Sun protection is recommended at UV 3 or above. — <a href="https://www.cancer.org.au/cancer-information/causes-and-prevention/sun-safety/uv-index" target="_blank" rel="noopener noreferrer">Cancer Council</a></p>
		</section>

		<section class="card" aria-label="Rain outlook">
			<p class="card-title">Rain for the day</p>
			<p>{day.rainSummary}</p>
		</section>

		<section class="card" aria-label="What to wear">
			<p class="card-title">What to wear</p>
			<ul>
				{#each day.outfit as line (line)}<li>{line}</li>{/each}
			</ul>
		</section>

		<button class="play" class:pulse={fromNotification && !speaking && index === activeDay} onclick={toggleSpeech} disabled={!speechAvailable} aria-pressed={speaking}>
			{speaking ? '■ Stop' : '▶ Play briefing'}
		</button>

		<section class="card" aria-label="Hourly forecast">
			<HourlyChart hours={day.hours} leave={data.settings.leave} home={data.settings.home} />
		</section>
			</article>
		{/each}
		</div>
		{/key}
	{/if}

	<details class="card install-guide" bind:open={installGuideOpen}>
		<summary>Install on your iPhone</summary>
		<ol>
			<li>Open this website in Safari and tap Share.</li>
			<li>Choose <strong>Add to Home Screen</strong>, keep <strong>Open as Web App</strong> on, then tap <strong>Add</strong>.</li>
			<li>Open Weather from your Home Screen. Under Notifications, tap <strong>Turn on notifications</strong> and allow them.</li>
		</ol>
		{#if installGuideOpen}
			<button type="button" class="installation-play" onclick={toggleInstallVideo} disabled={installLoading}>{installLoading ? 'Loading video…' : installPlaying ? 'Pause installation guide' : 'Play installation guide'}</button>
			<div class="installation-frame">
			<video bind:this={installVideo} width="720" height="1564" controls playsinline preload="metadata" onplaying={() => { installPlaying = true; }} onpause={() => { installPlaying = false; }} onended={() => { installPlaying = false; }} poster="/guides/install-iphone.jpg" aria-label="Video showing how to install Weather on an iPhone">
				<source src="/guides/install-iphone.mp4" type="video/mp4" />
				<track kind="captions" src="/guides/install-iphone.vtt" srclang="en" label="English instructions" />
				<a href="/guides/install-iphone.mp4">Watch the installation video</a>
			</video>
			</div>
			{#if installError}<p class="error" role="alert">{installError}</p>{/if}
			<p class="video-link"><a href="/guides/install-iphone.mp4" target="_blank" rel="noopener noreferrer">Open video separately</a></p>
		{/if}
	</details>

	<section class="card preferences" aria-label="Daily preferences">
		<form method="POST" action="?/settings" use:enhance>
			<input type="hidden" name="query" value={data.settings.place} />
			<section class="settings-group" aria-label="Commute times">
				<h2>Leave and home times</h2>
				<div class="row">
					<label>Leave home at <input id="leave-time" type="time" name="leave" value={data.settings.leave} /></label>
					<label>Head home at <input id="home-time" type="time" name="home" value={data.settings.home} /></label>
				</div>
			</section>
			<section class="settings-group" aria-label="Notifications">
				<h2>Notifications</h2>
		{#if push === 'loading'}
			<p class="muted">Checking…</p>
		{:else if push === 'needs-install'}
			<p class="muted">
				On iPhone, add this app to your Home Screen first: tap Share, then <strong>Add to Home Screen</strong>, and open
				it from there.
			</p>
		{:else if push === 'unsupported'}
			<p class="muted">This browser doesn't support push notifications.</p>
		{:else if push === 'denied'}
			<p class="muted">Notifications are blocked. Turn them on for this app in Settings → Notifications.</p>
		{:else if push === 'off'}
			<p class="muted">Daily weather briefing.</p>
			<button type="button" onclick={enablePush} disabled={pushBusy}>Turn on notifications</button>
		{:else}
			<p class="muted">Enabled</p>
			<div class="row">
				<button type="button" onclick={testPush} disabled={pushBusy}>Send test</button>
				<button type="button" class="secondary" onclick={disablePush} disabled={pushBusy}>Turn off</button>
			</div>
		{/if}
		{#if pushMessage}<p class="muted" role="status">{pushMessage}</p>{/if}
				<label>Send at <input type="time" name="notifyAt" value={data.settings.notifyAt} /></label>
			</section>

			{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
			{#if form && 'saved' in form && form.saved}<p class="muted" role="status">Saved.</p>{/if}
			<button type="submit">Save</button>
		</form>
		<section class="settings-group voice-settings" aria-label="Read aloud">
			<h2>Read aloud</h2>
			{#if speechAvailable}
				<label>Voice
					<select bind:value={voiceURI} onchange={saveVoice}>
						<option value="">Phone default</option>
						{#if voiceURI && !voices.some((v) => v.voiceURI === voiceURI)}<option value={voiceURI}>Saved voice unavailable</option>{/if}
						{#each voices.filter((voice) => voice.lang.startsWith('en') || voice.voiceURI === voiceURI) as voice (voice.voiceURI)}
							<option value={voice.voiceURI}>{voice.name} · {voice.lang}</option>
						{/each}
					</select>
				</label>
				<label>Speed · {Number(voiceRate).toFixed(1)}×
					<input type="range" min="0.8" max="1.2" step="0.1" bind:value={voiceRate} onchange={saveVoice} />
				</label>
				<button type="button" class="secondary" disabled={!b} onclick={() => speak()}>Try voice</button>
			{:else}<p class="muted">Speech is unavailable in this browser.</p>{/if}
			{#if voiceMessage}<p class="muted" role="status">{voiceMessage}</p>{/if}
		</section>
	</section>

	<footer>
		Forecast from <a href="https://open-meteo.com/">Open-Meteo</a> ·
		City data adapted from <a href="https://www.geonames.org/">GeoNames</a>
		(<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>)
	</footer>
</main>

<style>
	.day-picker { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 4px; }
	.day-picker button { flex: 0 0 auto; min-width: 74px; padding: 10px 9px; display: grid; gap: 4px; color: var(--text-secondary); background: var(--surface-2); border: 1px solid var(--grid); }
	.day-picker button.current { color: var(--text-primary); border-color: var(--accent); box-shadow: inset 0 -3px var(--accent); }
	.day-picker small { font-size: 12px; font-weight: 400; }
	.day-controls { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
	.day-controls button { min-width: 44px; min-height: 44px; padding: 8px; }
	.day-controls p { margin: 0; font-size: 14px; color: var(--text-secondary); }
	.day-cards { display: flex; gap: 14px; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; align-items: flex-start; }
	.day-cards::-webkit-scrollbar { display: none; }
	.forecast-day { flex: 0 0 100%; min-width: 0; box-sizing: border-box; scroll-snap-align: start; scroll-snap-stop: always; display: grid; gap: 14px; }
	.install-guide summary { cursor: pointer; font-weight: 600; min-height: 24px; }
	.install-guide ol { padding-left: 20px; font-size: 14px; line-height: 1.5; }
	.install-guide li + li { margin-top: 8px; }
	.installation-play { display: block; width: 100%; margin: 12px 0; min-height: 44px; }
	.installation-frame { width: min(100%, 280px, 29.9vh); aspect-ratio: 720 / 1564; margin: 0 auto; overflow: hidden; border-radius: 10px; background: #000; }
	.installation-frame video { display: block; width: 100%; height: 100%; object-fit: contain; }
	.video-link { margin-top: 10px !important; text-align: center; font-size: 13px; }
	.video-link a { color: var(--text-secondary); }
	main {
		max-width: 560px;
		margin: 0 auto;
		padding: max(16px, env(safe-area-inset-top)) 16px max(24px, env(safe-area-inset-bottom));
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 14px;
	}
	.tile,
	.card {
		min-width: 0;
	}

	h1 {
		margin: 2px 0 0;
		font-size: 40px;
		font-weight: 700;
		letter-spacing: -0.02em;
		font-variant-numeric: tabular-nums;
	}
	.cond {
		font-size: 18px;
		font-weight: 500;
		color: var(--text-secondary);
		letter-spacing: 0;
	}
	.tiles {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
	}
	.tile,
	.card {
		background: var(--surface-2);
		border: 1px solid var(--grid);
		border-radius: 14px;
		padding: 12px 14px;
	}
	.tile p,
	.card p {
		margin: 0;
	}
	.tile-label,
	.card-title {
		font-size: 13px;
		font-weight: 600;
		color: var(--text-secondary);
	}
	.card-title {
		margin-bottom: 6px !important;
		font-size: 15px;
		color: var(--text-primary);
	}
	.tile-value {
		font-size: 32px;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.tile-sub {
		font-size: 13px;
		color: var(--text-secondary);
	}
	.uv-note { margin-top: 8px !important; font-size: 12px; color: var(--text-secondary); }
	.uv-note a { color: inherit; text-underline-offset: 2px; }
	.sun.needed {
		border-color: var(--series-uv);
		box-shadow: inset 4px 0 0 var(--series-uv);
	}
	ul {
		margin: 0;
		padding-left: 18px;
		display: grid;
		gap: 4px;
	}
	button {
		font: inherit;
		border-radius: 12px;
		border: 0;
		padding: 12px 16px;
		background: var(--accent);
		color: white;
		font-weight: 600;
		cursor: pointer;
	}
	.play {
		font-size: 17px;
		padding: 14px;
	}

	.settings-group { display: grid; gap: 10px; }
	.settings-group h2 { font-size: 15px; margin: 0; }
	input[type="range"] { padding: 0; accent-color: var(--accent); }
	.location-form { margin-top: 0; }
	form {
		display: grid;
		gap: 12px;
		margin-top: 12px;
	}
	label {
		display: grid;
		gap: 4px;
		font-size: 13px;
		color: var(--text-secondary);
	}
	.voice-settings { display: grid; gap: 12px; margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--grid); }
	input, select {
		min-width: 0;
		max-width: 100%;
		font: inherit;
		font-size: 16px; /* stops iOS zooming on focus */
		padding: 8px 10px;
		border-radius: 10px;
		border: 1px solid var(--grid);
		background: var(--surface-1);
		color: var(--text-primary);
	}
	.row {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
	}
	.error {
		color: var(--critical);
	}
	.muted {
		color: var(--text-secondary);
		font-size: 14px;
		margin-bottom: 10px !important;
	}
	button.secondary {
		background: none;
		color: var(--accent);
		border: 1px solid var(--accent);
	}
	button:disabled {
		opacity: 0.6;
	}
	.pulse {
		animation: pulse 1.6s ease-in-out infinite;
	}
	@keyframes pulse {
		50% {
			box-shadow: 0 0 0 8px color-mix(in srgb, var(--accent) 25%, transparent);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.pulse {
			animation: none;
			outline: 3px solid var(--accent);
		}
	}
	footer {
		text-align: center;
		font-size: 12px;
		color: var(--text-muted);
	}
	footer a {
		color: inherit;
	}
</style>
