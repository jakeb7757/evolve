<script lang="ts">
  import "../../../app.css";
  import Details from "../../../lib/Details.svelte";
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
  let stats = $derived(data.community);
  const labels: Record<string, string> = {
    success: "Charged",
    failed: "Failed attempt",
    busy: "Busy",
    queued: "Queued",
    untried: "Did not try",
  };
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
      {#if stats}
        <section class="mx-2 mb-5 rounded-xl bg-teal-50 p-4">
          <p class="text-xs font-bold uppercase tracking-wider text-teal-800">
            Community · Last 30 days
          </p>
          <h2 class="my-1 text-xl font-bold">
            {stats.rate === null
              ? "No reported attempts"
              : stats.rate + "% reported success"}
          </h2>
          <p class="text-sm">
            {stats.successes} successful / {stats.attempts} attempts · {stats.reports}
            public {stats.reports === 1 ? "report" : "reports"}
          </p>
          {#if stats.reports}
            <h3 class="mt-4 mb-1 text-sm font-bold">Latest reports</h3>
            <ul class="text-sm">
              {#each stats.recent as item}
                <li
                  class="flex flex-wrap justify-between gap-x-2 border-t border-teal-900/15 py-2"
                >
                  <span>
                    {labels[item.outcome]}{item.wait != null
                      ? " · " + item.wait + " min wait"
                      : ""}
                  </span>
                  <span>
                    {item.days === 0
                      ? "Within 24h"
                      : item.days === 1
                        ? "1 day ago"
                        : item.days + " days ago"}
                  </span>
                </li>
              {/each}
            </ul>
          {/if}
          <p class="mt-3 text-sm text-slate-700">
            Only successful and failed attempts count toward the rate. Age comes
            from the public post. Drivers choose what to share, so these reports
            can’t measure uptime.
          </p>
          <a
            class="mt-2 inline-block font-bold underline text-sm"
            href="/charging-networks/methodology"
          >
            How we count reports
          </a>
        </section>
      {/if}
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
