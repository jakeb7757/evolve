<script lang="ts">
  import type { PageProps } from "./$types";
  let { data }: PageProps = $props();
  let board = $derived(data.board);
</script>

<svelte:head><title>Charging networks · Evolve</title></svelte:head>
<h1 class="text-3xl font-black tracking-tight">Charging networks</h1>
<p class="my-3 max-w-xl">
  The Infrastructure Score compares documented coverage and equipment. Driver
  reports and uptime play no part in the score.
</p>
{#if board?.leaderboard?.length}
  <div
    class="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm font-bold"
  >
    <span>
      {board.source === "fixture" ? "Demo data" : "NLR"} · {board.snapshot_date}
    </span>
    <a
      href="/charging-networks/export.csv"
      download
      class="rounded-lg bg-teal-800 px-4 py-3 text-white"
    >
      Download CSV
    </a>
  </div>
  <ol class="space-y-3">
    {#each board.leaderboard as row, i}
      <li class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-lg font-bold">
            {row.infrastructure_score !== null
              ? "#" + (i + 1) + " "
              : ""}{row.network_name}
          </h2>
          {#if row.infrastructure_score !== null}
            <strong
              class="whitespace-nowrap rounded-md bg-[#103836] px-3 py-1 text-[#cefa65]"
            >
              {row.infrastructure_score.toFixed(1)} / 100 · {row.infrastructure_grade}
            </strong>
          {:else}<span class="shrink-0 text-sm text-slate-600">
              Unranked
            </span>{/if}
        </div>
        <dl class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {#each [["Sites", row.site_count], ["DC fast ports", row.dc_fast_port_count], ["States incl. DC", row.states_covered], ["Power documented", Math.round(row.power_data_coverage) + "%"]] as [label, value]}
            <div>
              <dt class="text-sm text-slate-600">{label}</dt>
              <dd class="font-bold">{value}</dd>
            </div>
          {/each}
        </dl>
        {#if row.infrastructure_score === null}<p class="mt-2 text-sm">
            Ranking requires {row.minimum_scored_sites} sites.
          </p>{/if}
      </li>
    {/each}
  </ol>
{:else}<p class="my-5 font-bold">
    No network scores available for this dataset.
  </p>{/if}
<a
  class="inline-block py-5 font-bold underline"
  href="/charging-networks/methodology"
>
  How the score works →
</a>
