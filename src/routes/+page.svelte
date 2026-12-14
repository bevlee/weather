<script lang="ts">
	import type { SubmitFunction } from '$app/forms';
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import Button from '#lib/ui/Button.svelte';
	import Card from '#lib/ui/Card.svelte';
	import CityPicker from '#lib/CityPicker.svelte';
	import { dayName, weatherKind } from '#lib/planner.ts';
	import IphoneSetup from '#lib/IphoneSetup.svelte';
	import WeatherIcon from '#lib/WeatherIcon.svelte';
	import HourlyChart from '#lib/HourlyChart.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let activeDay = $state(0);
	let now = $state(Date.now());

	onMount(() => {
		let timer: ReturnType<typeof setTimeout>;
		function updateClock() {
			clearTimeout(timer);
			now = Date.now();
			timer = setTimeout(updateClock, 60_000 - now % 60_000);
		}
		updateClock();
		document.addEventListener('visibilitychange', updateClock);
		return () => {
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', updateClock);
		};
	});

	let forecastHeader = $state<HTMLElement>();
	let editTimes = $state(false);
	let timeForm = $state<HTMLFormElement>();
	const activities = ['Leave home', 'Lunch', 'Head home'];

	async function openTimes(index = 0) {
		timeError = '';
		editTimes = true;
		await tick();
		timeForm?.querySelectorAll<HTMLInputElement>('input[type=time]')[index]?.focus();
	}

	let savingTimes = $state(false);
	let timeError = $state('');
	let voiceOpen = $state(false);
	let iphoneSetup = $state<ReturnType<typeof IphoneSetup>>();
	const b = $derived(data.week[activeDay] ?? data.briefing);
	const plan = $derived(b?.plan);
	const otherItems = $derived(plan?.pack.filter(item => item !== 'Umbrella') ?? []);
	let utterance: SpeechSynthesisUtterance | undefined;
	let speechTimeout: ReturnType<typeof setTimeout> | undefined;
	const dateFormat = new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
	const saveTimes: SubmitFunction = () => {
		timeError = '';
		savingTimes = true;
		return async ({ result, update }) => {
			try {
				if (result.type === 'error') {
					timeError = 'Could not save times. Check your connection and try again.';
					return;
				}
				await update({ reset: false });
				if (result.type === 'success') {
					stopReading();
					editTimes = false;
				}
			} finally {
				savingTimes = false;
			}
		};
	};
	function stopReading() {
		clearTimeout(speechTimeout);
		utterance = undefined;
		if (speechAvailable) speechSynthesis.cancel();
		speaking = false;
	}
	function selectDay(index: number) {
		stopReading();
		activeDay = index;
		if (forecastHeader && forecastHeader.getBoundingClientRect().top < 0) {
			forecastHeader.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
		}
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
		stopReading();
		utterance = u;
		speaking = true;
		voiceMessage = '';
		const failed = () => {
			if (utterance !== u) return;
			stopReading();
			voiceMessage = 'Audio unavailable. Try Listen again or choose a different voice.';
		};
		u.onstart = () => {
			if (utterance !== u) return;
			clearTimeout(speechTimeout);
			fromNotification = false;
		};
		u.onend = () => {
			if (utterance !== u) return;
			clearTimeout(speechTimeout);
			utterance = undefined;
			speaking = false;
		};
		u.onerror = failed;
		speechTimeout = setTimeout(failed, 8000);
		try {
			speechSynthesis.speak(u);
		} catch {
			failed();
		}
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
			stopReading();
		};
	});

	function toggleSpeech() {
		if (speaking) stopReading();
		else speak();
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
				stopReading();
				activeDay = 0;
				data = { ...data, settings: result.data.settings, briefing: result.data.briefing, week: result.data.week, error: null };
				editTimes = false;
			} else {
				cityError = result.type === 'failure' && result.data && 'message' in result.data ? result.data.message : 'Could not change city. Please try again.';
			}
		};
	};

</script>

<svelte:head>
	<title>{b ? `${b.min}–${b.max}° · ${b.place}` : 'Weather report'}</title>
</svelte:head>

{#snippet aboutLink()}
	<a class="help" href="#why-i-made-this">
		<span aria-hidden="true">?</span> Why I made this
	</a>
{/snippet}

<main>
	<form method="POST" action="?/location" aria-busy={changingCity} use:enhance={changeCity}>
		<CityPicker place={data.settings.place} busy={changingCity} />
		{#if cityError}<p class="error" role="alert">{cityError}</p>{/if}
	</form>
	{#if data.error || !b || !plan}
		{@render aboutLink()}
		<p class="error">{data.error ?? 'Forecast unavailable.'}</p>
	{:else}
		<header bind:this={forecastHeader} aria-live="polite">
			<div class="report">
				<div>
					<div class="date">{b.dayLabel}{#if activeDay < 2}<span>{dateFormat.format(new Date(b.date))}</span>{/if}</div>
					<h1>{plan.headline}</h1>
				</div>
				<WeatherIcon kind={plan.kind} size={112}/>
			</div>
			<div class="umbrella" class:bring={plan.pack.includes('Umbrella')}>
				<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M2 12a10 10 0 0 1 20 0Q17 9 12 12Q7 9 2 12ZM12 12v7q0 5 4 2M12 2V1"/>
				</svg>
				{plan.umbrella}
			</div>
			<div class="metrics">
				<span>High <b>{b.max}°</b></span>
				<span>Low <b>{b.min}°</b></span>
				<span>Rain <b>{b.rainChance}%</b></span>
			</div>
			{#if plan.change !== `Low ${b.min}° · High ${b.max}°`}<p>{plan.change}</p>{/if}
			{#if activeDay !== 0}
				<button class="today" type="button" onclick={() => selectDay(0)}>Back to today</button>
			{/if}
			{#if otherItems.length || speechAvailable}
				<div class="extras">
					{#if otherItems.length}
						<div class="pack"><b>Pack</b>
							{#each otherItems as item}
								<span>
									<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
										{#if item === 'Sunscreen'}
											<path d="M5 2h14l-2 16H7ZM8 18v4h8v-4"/><circle cx="12" cy="9" r="3"/>
										{:else}
											<path d="M8 3l-5 4-2 13h4l2-9v10h10V11l2 9h4L21 7l-5-4-4 4ZM8 3h8M12 7v14"/>
										{/if}
									</svg>{item}
								</span>
							{/each}
						</div>
					{/if}
					{#if speechAvailable}
						<div class="audio">
							<button type="button" class:pulse={fromNotification && !speaking} onclick={toggleSpeech} aria-pressed={speaking}>
								{speaking ? '■ Stop' : activeDay === 0 ? '▶ Listen to my day' : '▶ Listen to forecast'}
							</button>
							<button type="button" class="voice" aria-expanded={voiceOpen} onclick={() => voiceOpen = !voiceOpen}>Voice {voiceOpen ? '⌃' : '⌄'}</button>
						</div>
					{/if}
				</div>
			{/if}
		</header>
		{#if voiceOpen && speechAvailable}
			<section class="card controls" aria-label="Read aloud">
				<label>Voice
					<select bind:value={voiceURI} onchange={saveVoice}>
						<option value="">Device default</option>
						{#if voiceURI && !voices.some(v => v.voiceURI === voiceURI)}<option value={voiceURI}>Saved voice unavailable</option>{/if}
						{#each voices.filter(v => v.lang.startsWith('en') || v.voiceURI === voiceURI) as voice (voice.voiceURI)}
							<option value={voice.voiceURI}>{voice.name} · {voice.lang}</option>
						{/each}
					</select>
				</label>
				<label>Speed · {Number(voiceRate).toFixed(1)}×
					<input type="range" min="0.8" max="1.2" step="0.1" bind:value={voiceRate} onchange={saveVoice} />
				</label>
				<button type="button" class="secondary" onclick={() => speak('This is your weather forecast.')}>Try voice</button>
				{#if iphoneSetup}
					<button type="button" class="link" onclick={() => iphoneSetup?.showVoice()}>Set up Siri or alarm</button>
				{/if}
			</section>
		{/if}
		{#if voiceMessage}<p role="status">{voiceMessage}</p>{/if}

		<div class="overview">
			<Card>
				<div class="line routine">
					<h2 id="my-day" tabindex="-1">{activeDay === 0 ? 'My day' : b.dayLabel}</h2>
					{@render aboutLink()}
					<Button variant="ghost" aria-expanded={editTimes} onclick={() => {
						if (editTimes) editTimes = false;
						else void openTimes();
					}}>{editTimes ? 'Cancel' : 'Edit times'}</Button>
				</div>
				{#if editTimes}
					<form bind:this={timeForm} class="controls times" action="?/settings" method="POST" use:enhance={saveTimes}>
						<input type="hidden" name="query" value={data.settings.place}/>
						<label>Leave home<input type="time" required name="leave" value={data.settings.leave}/></label>
						<label>Lunch<input type="time" required name="lunch" value={data.settings.lunch ?? '12:00'}/></label>
						<label>Head home<input type="time" required name="home" value={data.settings.home}/></label>
						<Button type="submit" disabled={savingTimes}>{savingTimes ? 'Saving…' : 'Save times'}</Button>
						{#if timeError}<p class="error" role="alert">{timeError}</p>{/if}
					</form>
				{:else}
					<div class="moment key"><span>When</span><span></span><span>Feels like</span><span>Rain</span><span>UV</span></div>
					{#each [b.leave, b.lunch, b.home] as moment, i}
						<div class="moment" class:past={now >= moment.scheduledAt + 60_000}>
							<button type="button" class="edit-moment" aria-label={`Edit ${activities[i]} time, ${moment.label}`} onclick={() => openTimes(i)}>
								<b>{moment.label}</b>
								<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
									<path d="m15 5 4 4M4 16 17 3a2.83 2.83 0 0 1 4 4L8 20l-5 1Z"/>
								</svg>
								<small>{activities[i]}</small>
							</button>
							<span class="condition" role="img" aria-label={weatherKind(moment.code)}><WeatherIcon kind={weatherKind(moment.code)}/></span>
							<strong>{moment.feels}°</strong>
							<span class="rain">{moment.rain}%</span>
							<b>{moment.uv}</b>
						</div>
					{/each}
				{/if}
				<div class="uv">
					<b>Peak UV {b.uv.peak} · {b.uv.category}</b>
					{#if b.uv.peak > 0}<span>{' at ' + b.uv.peakAt}</span>{/if}
					{#if b.uv.from}<span class="window">Sun protection {b.uv.from}–{b.uv.until}</span>{/if}
				</div>
			</Card>

			<section class="week" aria-label="Weekly forecast">
				<div class="line"><h2>{data.week.length === 7 ? 'Next 7 days' : 'Forecast'}</h2><small>Rain · Low / High</small></div>
				{#each data.week as day, i (day.date)}
					{@const kind = day.plan.kind}
					<button type="button" class="day" aria-label={`${day.dayLabel}, ${kind}, ${day.rainChance}% rain, low ${day.min}°, high ${day.max}°`} aria-pressed={i === activeDay} onclick={() => selectDay(i)}>
						<b>{dayName(day)}</b><WeatherIcon {kind} size={30}/><span>{kind}</span>
						<span class="rain">{day.rainChance}%</span>
						<span class="low">{day.min}°</span>
						<b>{day.max}°</b>
					</button>
				{/each}
			</section>
		</div>

		<details>
			<summary>Hourly forecast <small>{dayName(b)}</small></summary>
			{#key b.date}
				<HourlyChart hours={b.hours} leave={data.settings.leave} home={data.settings.home} />
			{/key}
		</details>
		<details>
			<summary>Sun protection <small>{b.uv.from ? b.uv.from + '–' + b.uv.until : 'Low UV'}</small></summary>
			<p>{b.uv.advice}</p>
			<p class="muted">Uses clear-sky UV. <a href="https://www.cancer.org.au/cancer-information/causes-and-prevention/sun-safety/uv-index" target="_blank" rel="noopener noreferrer">Cancer Council guidance</a></p>
		</details>
		<details>
			<summary>Rain &amp; clothing <small>{dayName(b)}</small></summary>
			<p>{b.rainSummary}</p>
			<ul>{#each b.outfit as item}<li>{item}</li>{/each}</ul>
		</details>
	{/if}
	{#if form?.message}<p class="error" role="alert">{form.message}</p>
	{:else if form?.saved}<p role="status">Saved.</p>{/if}

	<details>
		<summary>Daily forecast alert <small>{push === 'on' ? data.settings.notifyAt : push === 'loading' ? 'Checking…' : 'Off'}</small></summary>
		<form action="?/settings" method="POST" use:enhance>
			<input type="hidden" name="query" value={data.settings.place}/>
			<div class="alerts">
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
					<div class="alerts">
						<button type="button" onclick={testPush} disabled={pushBusy}>Send test</button>
						<button type="button" class="secondary" onclick={disablePush} disabled={pushBusy}>Turn off</button>
					</div>
				{/if}
				{#if pushMessage}<p class="muted" role="status">{pushMessage}</p>{/if}
			</div>
			<div class="controls">
				<label>Send at <input type="time" name="notifyAt" value={data.settings.notifyAt} /></label>
				<button>Save alert time</button>
			</div>
		</form>
	</details>
	{#if data.settings.place !== 'your location'}
		{#key data.settings}
			<IphoneSetup bind:this={iphoneSetup} settings={data.settings}/>
		{/key}
	{/if}
	<details class="install-guide" bind:open={installGuideOpen}>
		<summary>Add app to Home Screen</summary>
		<ol>
			<li>Open this website in Safari and tap Share.</li>
			<li>Choose <strong>Add to Home Screen</strong>, keep <strong>Open as Web App</strong> on, then tap <strong>Add</strong>.</li>
			<li>Open Weather from your Home Screen. Under Daily forecast alert, tap <strong>Turn on notifications</strong> and allow them.</li>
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

	<section class="about" aria-labelledby="why-i-made-this">
		<h2 id="why-i-made-this" tabindex="-1">Why I made this</h2>
		<p>When I’m heading out the door, I want to know whether to grab an umbrella. If it’s sunny now but pouring when I head home, I still want to take it with me.</p>
		<p>That’s why I built the forecast around three moments in my day. How cold will it feel when I leave home? Will I need sunscreen at lunch? Will it rain on the way back?</p>
		<p>You can make it fit your routine, too. Choose your city, tap a time in <strong>My day</strong> and save the times you’re usually out.</p>
		{#if b && plan && !data.error}
			<a href="#my-day">Back to {activeDay === 0 ? 'My day' : b.dayLabel} <span aria-hidden="true">↑</span></a>
		{:else}
			<a href="#city-picker">Choose a city <span aria-hidden="true">↑</span></a>
		{/if}
	</section>

	<footer>
		Forecast from <a href="https://open-meteo.com/">Open-Meteo</a> ·
		City data adapted from <a href="https://www.geonames.org/">GeoNames</a>
		(<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>)
	</footer>
</main>

<style>
	.install-guide ol { padding-left: 20px; font-size: 14px; line-height: 1.5; }
	.install-guide li + li { margin-top: 8px; }
	.installation-play { display: block; width: 100%; margin: 12px 0; min-height: 44px; }
	.installation-frame { width: min(100%, 280px, 29.9vh); aspect-ratio: 720 / 1564; margin: 0 auto; overflow: hidden; border-radius: 10px; background: #000; }
	.installation-frame video { display: block; width: 100%; height: 100%; object-fit: contain; }
	.video-link { margin-top: 10px !important; text-align: center; font-size: 13px; }
	.video-link a { color: var(--text-secondary); }
	main {
		max-width: 960px; margin: 0 auto; padding: max(16px, env(safe-area-inset-top)) 18px max(24px, env(safe-area-inset-bottom));
		display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; font-size: 14px; line-height: 1.45;
		font-variant-numeric: tabular-nums;
	}
	main :global(.card) { border: 1px solid var(--grid); border-radius: 17px; background: var(--surface-2); padding: 15px; min-width: 0; }
	h1, main :global(h2), p { margin: 0; }
	h1 { font-size: clamp(32px, 5vw, 50px); line-height: 1.08; letter-spacing: -.045em; margin-top: 8px; text-wrap: balance; }
	main :global(h2) { font-size: 16px; letter-spacing: -.03em; }
	main :global(small), .muted { color: var(--text-secondary); font-size: 12px; }
	button {
		font: inherit; min-height: 44px; padding: 8px 14px; font-weight: 600; font-size: 13px;
		color: var(--surface-2); background: var(--accent); cursor: pointer; border: 0; border-radius: 11px;
	}
	button:disabled { opacity: .65; }
	button.secondary { color: var(--accent); background: var(--mint); }
	button.pulse { outline: 2px solid var(--gold); }
	button.link { background: none; color: var(--accent); text-decoration: underline; text-underline-offset: 3px; padding: 0; min-height: 44px; }
	header {
		padding: clamp(20px, 4vw, 36px); border-radius: 20px; color: white;
		background: radial-gradient(ellipse at 100% 0%, #48958d, transparent 55%), linear-gradient(110deg, #103e39, #185b55);
		scroll-margin-top: 12px;
	}
	.report, .date, .metrics, .extras, .audio, .line, .pack, .pack span, .controls, .alerts {
		display: flex; align-items: center; gap: 10px;
	}
	.report, .line, .extras { justify-content: space-between; }
	.date { font-size: 22px; font-weight: 650; letter-spacing: -.03em; flex-wrap: wrap; gap: 4px 12px; }
	.date span { font-size: 14px; color: #c3e5dc; font-weight: 500; letter-spacing: 0; }
	.umbrella {
		display: flex; align-items: center; gap: 9px; margin-top: 16px;
		width: fit-content; padding: 9px 12px; border-radius: 10px;
		background: #d9f4eb; color: #103e39; font-size: 16px; font-weight: 650; line-height: 1.35;
	}
	.umbrella svg { flex-shrink: 0; }
	.umbrella.bring { background: #ffe4a3; color: #47320a; }
	.metrics { gap: 24px; margin-top: 16px; color: #d4eee7; flex-wrap: wrap; }
	.metrics b { color: white; font-size: 22px; margin-left: 4px; letter-spacing: -.03em; }
	header p { margin-top: 8px; color: #e0f4ee; font-size: 15px; }
	.extras { margin-top: 22px; padding-top: 16px; border-top: 1px solid #ffffff38; flex-wrap: wrap; }
	.pack { flex-wrap: wrap; gap: 10px 18px; font-size: 14px; }
	.pack span { gap: 5px; }
	.audio { margin-left: auto; gap: 6px; }
	header button { background: #ffffff19; color: white; border: 1px solid #ffffff30; border-radius: 9px; }
	header button:hover { background: #ffffff30; }
	header button:focus-visible { outline-color: white; }
	.today { margin-top: 12px; }
	.uv { background: var(--warm); padding: 12px; border-radius: 10px; font-size: 13px; }
	.overview { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 24px; }
	.overview :global([data-slot="card"]) { container-type: inline-size; }
	.overview :global([data-slot="card"] h2) { font-size: 21px; }
	.moment { display: grid; grid-template-columns: 1fr 32px 64px 48px 30px; gap: 6px; align-items: center; text-align: right; min-height: 68px; }
	.moment.past, .moment.past .rain, .moment.past small { color: var(--text-muted); }
	.moment.past .condition { filter: saturate(.4); opacity: .7; }
	.moment.past b, .moment.past strong, .moment.past .rain { font-weight: 500; }
	.moment + .moment { border-top: 1px solid var(--grid); }
	.key span:first-child { text-align: left; }
	.edit-moment {
		background: transparent; color: inherit; font-size: 16px; line-height: 1.35;
		padding: 4px 0; text-align: left; border-radius: 6px;
	}
	.edit-moment svg { color: var(--text-secondary); margin-left: 3px; }
	.edit-moment small { font-weight: 400; }
	.edit-moment:hover b, .edit-moment:focus-visible b { text-decoration: underline; text-underline-offset: 3px; }
	.routine { flex-wrap: wrap; gap: 4px; }
	.routine :global(button[data-slot]) { margin-left: auto; padding-inline: 6px; font-size: 13px; }
	.help {
		display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 6px 8px;
		box-sizing: border-box; min-height: 44px; border-radius: 9px; justify-self: start;
		color: var(--accent); font-size: 13px; font-weight: 600; text-decoration: none;
	}
	.help span {
		display: grid; place-items: center; border: 1.5px solid; border-radius: 50%;
		width: 16px; height: 16px; font-size: 12px; line-height: 1;
	}
	.help:hover, .help:focus-visible { background: var(--mint); }
	.about {
		padding: clamp(18px, 4vw, 32px); border-radius: 16px; background: var(--mint);
		font-size: 15px; line-height: 1.6;
	}
	main .about h2 { font-size: 22px; }
	.about p { max-width: 65ch; margin-top: 10px; }
	.about a {
		display: inline-flex; align-items: center; gap: 6px; min-height: 44px; margin-top: 6px;
		color: var(--accent); font-weight: 600; text-underline-offset: 3px;
	}
	#my-day, #why-i-made-this { scroll-margin-top: max(32px, env(safe-area-inset-top)); }
	.moment small { display: block; }
	.moment strong { font-size: 17px; }
	.key { min-height: 33px; font-size: 12px; color: var(--text-secondary); }
	.rain { color: var(--series-rain); font-weight: 600; }
	.uv { margin-top: 10px; display: flex; align-items: baseline; flex-wrap: wrap; gap: 3px 5px; }
	.window { flex-basis: 100%; }
	.condition { display: grid; place-items: center; }
	.install-guide { margin-top: -14px; }
	@container (max-width: 300px) {
		.edit-moment { font-size: 14px; }
		.help { padding-inline: 3px; font-size: 12px; }
		.routine :global(button[data-slot]) { padding-inline: 2px; }
	}
	.week { min-width: 0; padding-block: clamp(14px, 2vw, 20px); }
	.week .line { min-height: 44px; margin: 0 6px 4px; }
	.day { width: 100%; display: grid; grid-template-columns: 46px 34px 1fr 42px 32px 32px; gap: 6px; align-items: center; text-align: right; background: none; color: inherit; font-weight: 400; padding: 5px; }
	.day > :first-child, .day > :nth-child(3) { text-align: left; }
	.day[aria-pressed="true"], .day:hover { background: var(--mint); }
	.low { color: var(--text-secondary); }
	.controls, .alerts { flex-wrap: wrap; margin: 10px 0; }
	.controls { align-items: end; }
	.controls label { flex: 1; display: grid; gap: 5px; font-size: 13px; min-width: 112px; }
	select, input { min-width: 0; box-sizing: border-box; width: 100%; min-height: 44px; font: inherit; font-size: 16px; border-radius: 9px; padding: 7px; border: 1px solid var(--grid); background: var(--surface-1); color: inherit; accent-color: var(--accent); }
	.times { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px 8px; }
	.times label { min-width: 0; }
	.times :global(button), .times p { grid-column: 1 / -1; }
	input[type="time"] { max-width: 100%; min-inline-size: 0; height: 46px; }
	.error { color: var(--critical); }
	details { border-top: 1px solid var(--grid); min-width: 0; }
	details + details { margin-top: -14px; }
	summary { min-height: 50px; cursor: pointer; display: flex; align-items: center; font-weight: 600; gap: 9px; padding: 0 4px; }
	summary::-webkit-details-marker { display: none; }
	summary::after { content: ''; width: 7px; height: 7px; border-right: 1.5px solid; border-bottom: 1.5px solid; transform: rotate(45deg); margin: 0 4px 4px 0; }
	summary small { font-weight: 400; margin-left: auto; }
	details[open] summary::after { transform: rotate(225deg); }
	details p { margin: 6px 0 12px; }
	a { color: inherit; }
	footer { text-align: center; font-size: 12px; color: var(--text-muted); }
	@media (min-width: 801px) and (max-width: 900px) {
		.day { grid-template-columns: 40px 30px 1fr 33px 28px 30px; padding: 4px; gap: 3px; font-size: 12px; }
	}
	@media (max-width: 800px) {
		.overview { grid-template-columns: 100%; gap: 12px; }
		.week { padding-block: 0; }
	}
	@media (max-width: 600px) {
		main { padding-inline: 12px; gap: 12px; }
		main :global(.card) { padding: 12px; }
		.moment { min-height: 60px; grid-template-columns: 1fr 30px 56px 37px 24px; gap: 5px; }
		.moment.key { min-height: 34px; }
		.day { grid-template-columns: 44px 31px 1fr 36px 30px 30px; gap: 3px; font-size: 12px; padding: 6px 3px; }
		.pack { font-size: 13px; gap: 8px; }
		.pack span { gap: 3px; }
		.report :global(svg) { width: 68px; height: 68px; }
		.date { font-size: 19px; }
		.date span { font-size: 13px; }
		h1 { font-size: clamp(26px, 7vw, 32px); }
		header { padding: 18px; border-radius: 16px; }
		header p { font-size: 14px; }
		.umbrella { font-size: 14px; width: auto; margin-top: 12px; }
		.metrics { justify-content: space-between; gap: 4px; font-size: 13px; }
		.metrics b { font-size: 18px; margin-left: 1px; }
		.extras { margin-top: 16px; padding-top: 12px; gap: 14px; }
		.audio { width: 100%; }
		.audio button:first-child { flex: 1; }
		details + details, .install-guide { margin-top: -12px; }
	}
	@container (max-width: 440px) {
		.times { grid-template-columns: 100%; gap: 12px; margin: 14px 0; }
		.times label { grid-template-columns: 1fr minmax(136px, 52%); align-items: center; font-size: 14px; font-weight: 500; }
	}
	@media (max-width: 360px) {
		.moment { font-size: 12px; grid-template-columns: 1fr 26px 54px 36px 20px; gap: 3px; }
		.moment.key { font-size: 11px; }
		.pack { font-size: 12px; }
	}
</style>
