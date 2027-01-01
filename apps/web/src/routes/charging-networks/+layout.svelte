<script lang="ts">
  import "../../app.css";
  let { children } = $props();
</script>

<header class="bg-[#103836] px-5 py-5 font-bold text-white">
  <nav class="mx-auto flex max-w-4xl flex-wrap gap-x-6 gap-y-2 text-sm">
    <a href="/" class="mr-auto text-[#cefa65]">← Evolve map</a>
    <a href="/charging-networks" class="underline">Networks</a>
    <a href="/charging-networks/methodology" class="underline">Methodology</a>
  </nav>
</header>
<main class="min-h-dvh bg-slate-50 p-4 sm:p-8">
  <div class="mx-auto max-w-4xl">{@render children()}</div>
</main>
