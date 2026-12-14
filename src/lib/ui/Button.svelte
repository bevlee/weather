<script lang="ts">
	// Adapted from shadcn-svelte's Button for native buttons and scoped CSS.
	import type { HTMLButtonAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		variant = 'default',
		type = 'button',
		children,
		...restProps
	}: HTMLButtonAttributes & {
		ref?: HTMLButtonElement | null;
		variant?: 'default' | 'outline' | 'ghost';
	} = $props();
</script>

<button bind:this={ref} data-slot="button" data-variant={variant} class={className} {type} {...restProps}>
	{@render children?.()}
</button>

<style>
	button {
		display: inline-flex; align-items: center; justify-content: center; gap: 8px;
		box-sizing: border-box; min-width: 0; min-height: 44px; padding: 8px 14px;
		font: inherit; font-weight: 600; line-height: 1.25; cursor: pointer;
		border: 1px solid transparent; border-radius: 10px;
		background: var(--accent); color: var(--surface-2);
		transition: background-color .15s, border-color .15s;
	}
	button :global(svg) { flex-shrink: 0; pointer-events: none; }
	button:disabled { opacity: .55; cursor: default; }
	button:enabled:hover { background: color-mix(in srgb, var(--accent), var(--text-primary) 28%); }
	[data-variant="outline"] {
		background: var(--surface-2); color: var(--text-primary); border-color: var(--grid);
		box-shadow: 0 1px 2px #102c2410;
	}
	[data-variant="ghost"] { background: transparent; color: var(--accent); }
	button[data-variant="outline"]:enabled:hover, button[data-variant="ghost"]:enabled:hover { background: var(--mint); }
</style>
