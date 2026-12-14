<script lang="ts">
	import { page } from '$app/state';
	import type { Settings } from './briefing';
	import { iphoneSetup } from './iphone';

	let { settings }: { settings: Settings } = $props();
	const setup = $derived(iphoneSetup(page.url.origin, settings));
	let tab = $state<'shortcut' | 'widget'>('shortcut');
	let copied = $state('');
	let manual = $state(false);
	let field = $state<HTMLTextAreaElement>();

	let panel: HTMLDetailsElement;
	export function showVoice() {
		tab = 'shortcut';
		panel.open = true;
		panel.querySelector('summary')?.focus();
		panel.scrollIntoView({ block: 'start' });
	}

	async function copy() {
		const value = setup[tab];
		try {
			await navigator.clipboard.writeText(value);
			copied = value;
		} catch {
			manual = true;
		}
	}
</script>

<details class="iphone-setup" bind:this={panel}>
	<summary>iPhone setup <small>Voice &amp; widgets</small></summary>
	<div class="choices">
		<button type="button" aria-pressed={tab === 'shortcut'} onclick={() => tab = 'shortcut'}>Morning voice</button>
		<button type="button" aria-pressed={tab === 'widget'} onclick={() => tab = 'widget'}>Widgets</button>
	</div>
	<p class="place">{settings.place} · {settings.leave} / {settings.lunch ?? '12:00'} / {settings.home}</p>
	{#if tab === 'shortcut'}
		<ol>
			<li>Copy the link. In Shortcuts, create <b>My Weather</b>.</li>
			<li>Add <b>Get Contents of URL</b>, paste the link, then add <b>Speak Text</b> using the result. Run once to test.</li>
			<li>Say “Siri, My Weather”. For automatic playback, choose Automation → Alarm → Is Stopped. Pick your wake-up alarm, select Run Immediately and run My Weather.</li>
		</ol>
	{:else}
		<ol>
			<li>Install <a href="https://apps.apple.com/app/scriptable/id1405459188">Scriptable</a>. Tap Copy widget script.</li>
			<li>Create a script called <b>My Weather</b>, paste and run it. Allow the forecast request to see a preview.</li>
			<li>Add a Scriptable widget to your Home Screen (medium) or Lock Screen (rectangle). Edit the widget and choose My Weather.</li>
		</ol>
		<p>iOS controls refresh timing. Check the day shown before heading out.</p>
	{/if}
	<button type="button" class="copy" onclick={copy}>{tab === 'shortcut' ? 'Copy forecast link' : 'Copy widget script'}</button>
	<span role="status">{copied === setup[tab] ? 'Copied' : ''}</span>
	{#if manual}
		<p>Select and copy this {tab === 'shortcut' ? 'link' : 'script'} manually.</p>
		<textarea readonly aria-label="Copy manually" bind:this={field} value={setup[tab]} onfocus={() => field?.select()}></textarea>
	{/if}
	<p class="note">Includes your city coordinates and times. Replace the link or script after changes. Both switch to tomorrow after your trip home.</p>
</details>

<style>
	details { border-top: 1px solid var(--grid); min-width: 0; margin-top: -14px; }
	summary { display: flex; align-items: center; padding: 0 4px; font-weight: 600; cursor: pointer; min-height: 50px; gap: 9px; }
	summary::-webkit-details-marker { display: none; }
	summary::after { content: ''; width: 7px; height: 7px; border-right: 1.5px solid; border-bottom: 1.5px solid; transform: rotate(45deg); margin: 0 4px 4px 0; }
	details[open] summary::after { transform: rotate(225deg); }
	small { margin-left: auto; font-weight: 400; }
	.choices { display: flex; gap: 6px; }
	button { color: var(--accent); background: var(--mint); font: inherit; font-weight: 600; min-height: 44px; padding: 7px 12px; border: none; border-radius: 10px; cursor: pointer; }
	button[aria-pressed="true"], .copy { background: var(--accent); color: var(--surface-2); }
	.place { overflow-wrap: anywhere; }
	ol { padding-left: 22px; }
	li + li { margin-top: 8px; }
	textarea { width: 100%; box-sizing: border-box; min-height: 95px; }
	a { color: var(--accent); }
	.note { font-size: 13px; color: var(--text-secondary); }
	@media(max-width:680px) { details { margin-top: -12px; } }
</style>
