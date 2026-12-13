<script lang="ts">
	import type { WeatherKind } from './planner';
	let { kind, size = 32 }: { kind: WeatherKind; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
	{#if kind === 'Clear' || kind === 'Partly cloudy'}
		<g transform={kind === 'Clear' ? 'translate(32 32) scale(1.1)' : 'translate(22 22) scale(.83)'}>
			{#each Array(8) as _, i}
				<path d="M0 -18V-23" transform={'rotate(' + i * 45 + ')'} stroke="#eca022" stroke-width="3.6" stroke-linecap="round"/>
			{/each}
			<circle r="14" fill="#ffb62e"/><circle r="12.5" cy="-1.5" fill="#ffd461"/>
		</g>
	{/if}
	{#if kind !== 'Clear'}
		<g transform={kind === 'Partly cloudy' ? 'translate(7 12) scale(.89)' : ''}>
			<path d="M15 47a11 11 0 0 1-1-22 17 17 0 0 1 32-2 12 12 0 0 1 1 24Z" fill={kind === 'Storms' ? '#7884b3' : '#9cb7d2'}/>
			<path d="M15 43a10 10 0 1 1 1-20 16 16 0 0 1 30-1 11 11 0 0 1 1 21Z" fill={kind === 'Storms' ? '#a8b5db' : '#d5e6f6'}/>
			<path d="M16 23Q29 24 31 36Q38 24 49 27L57 30Q55 23 46 22Q41 10 31 11Q20 11 16 23" fill="white" opacity=".55"/>
		</g>
	{/if}
	{#if kind === 'Showers' || kind === 'Storms'}
		<path d="M18 51l-3 7M47 51l-3 7M32 51l-3 7" stroke="#409dfa" stroke-width="4" stroke-linecap="round"/>
		{#if kind === 'Storms'}<path d="M30 37h12l-8 11h6L24 64l5-13h-6Z" fill="#ffc548"/>{/if}
	{:else if kind === 'Snow'}
		{#each [16,32,48] as x}<circle cx={x} cy="55" r="4" fill="#8ab9e3"/>{/each}
	{:else if kind === 'Fog'}
		<path d="M8 49h44M16 56h40" stroke="#91aabb" stroke-width="4" stroke-linecap="round"/>
	{/if}
</svg>

<style>svg { flex-shrink: 0; }</style>
