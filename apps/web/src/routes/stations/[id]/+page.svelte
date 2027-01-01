<script lang="ts">
  import "../../../app.css";
  import Details from "../../../lib/Details.svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
  let station = $derived(data.station);
</script>

<svelte:head>
  <title>{station?.name ?? "Station unavailable"} · Evolve</title>
</svelte:head>
<main class="min-h-dvh bg-slate-50">
  <header class="bg-[#103836] text-white p-5">
    <a class="font-bold underline" href="/">← Evolve charger map</a>
  </header>
  <div class="mx-auto mt-8 max-w-3xl rounded-xl bg-white p-4 shadow-sm">
    {#if station}
      <h1 class="px-5 font-bold">
        {station.source === "fixture" ? "Demo data" : "Fast charger"}
      </h1>
      <Details selected={station} />
      <a
        class="mx-5 inline-block rounded-xl bg-teal-800 px-5 py-3 font-bold text-white"
        data-sveltekit-reload
        href={`/stations/${station.id}/reports`}
      >
        My private reports
      </a>
    {:else}
      <h1 class="text-2xl font-bold">Station unavailable</h1>
      <p class="my-4">
        This station is missing from the current dataset. It may have closed or
        changed listings.
      </p>
      <a href="/" class="underline">Find another charger</a>
    {/if}
  </div>
</main>
