<script lang="ts">
	// Adapted from shadcn-svelte's Card with scoped CSS.
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: HTMLAttributes<HTMLDivElement> & { ref?: HTMLDivElement | null } = $props();
</script>

<div bind:this={ref} data-slot="card" class={className} {...restProps}>
	{@render children?.()}
</div>

<style>
	div {
		min-width: 0; border: 1px solid var(--grid); border-radius: 16px;
		background: var(--surface-2); padding: clamp(14px, 2vw, 20px);
		box-shadow: 0 2px 4px #102c2406;
	}
</style>
