<script lang="ts">
  import type { Station } from "@evolve/database";
  let { selected, close }: { selected: Station; close?: () => void } = $props();
</script>

<div
  class="mx-auto flex max-w-5xl flex-wrap items-center gap-x-12 gap-y-3 px-5 py-4"
>
  <div class="flex-1">
    <p class="text-sm font-bold text-teal-700">{selected.network}</p>
    <h2 class="text-2xl font-bold tracking-tight">
      {selected.name || "Station " + selected.externalId}
    </h2>
    <p class="text-sm text-slate-600">
      {selected.address ?? ""}
      {selected.zip}
    </p>
  </div>
  {#if close}<button
      class="size-11 self-start rounded-full bg-slate-100 text-2xl md:order-3"
      aria-label="Close details"
      onclick={close}
    >
      ×
    </button>{/if}
  <div class="flex w-full gap-8 md:w-auto">
    <div>
      <p class="text-xs text-slate-600">Advertised max</p>
      <strong class="text-xl">
        {selected.power === null ? "Unknown" : selected.power + " kW"}
      </strong>
    </div>
    <div>
      <p class="text-xs text-slate-600">DC fast ports</p>
      <strong class="text-xl">{selected.ports}</strong>
    </div>
  </div>
  <div class="w-full text-sm md:w-auto">
    <b>Connectors</b>
    <p>
      CCS {selected.ccs} · CHAdeMO {selected.chademo} · J3400 {selected.j3400}
      · MCS {selected.mcs}
    </p>
  </div>
  {#if close}<a
      class="font-bold text-teal-800 underline py-3"
      href={"/stations/" + selected.id}
    >
      Station page
    </a>{/if}
  <p
    class="order-last w-full border-t border-slate-200 pt-2 text-xs text-slate-600"
  >
    Source: {selected.source} #{selected.externalId} · {selected.source ===
    "nlr"
      ? "Dataset"
      : "Demo revision"}
    {selected.dataDate}
  </p>
</div>
