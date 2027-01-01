<script lang="ts">
  import { onMount } from "svelte";
  import type { Map as StationMap, Marker } from "maplibre-gl";
  import Supercluster from "supercluster";
  import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
  import "maplibre-gl/dist/maplibre-gl.css";
  import "../app.css";

  type Station = {
    externalId: string;
    name: string;
    network: string;
    address: string;
    ports: number;
    power: number | null;
    ccs: number;
    chademo: number;
    j3400: number;
    mcs: number;
    source: string;
    dataDate: string;
  };
  let container: HTMLDivElement;
  let map: StationMap;
  let markers: Marker[] = [];
  let source = $state<string>();
  let selected = $state<Station>();
  let status = $state("Loading stations…");
  let failed = $state(false);
  let tileError = $state(false);
  let request: AbortController | undefined;

  function select(station?: Station) {
    selected = station;
    for (const marker of markers) {
      const el = marker.getElement();
      if (el.dataset.id)
        el.setAttribute(
          "aria-pressed",
          String(el.dataset.id === station?.externalId),
        );
    }
  }
  function reset() {
    select();
    map.fitBounds(
      [
        [-104.9, 30.2],
        [-95.9, 39.7],
      ],
      { padding: { top: 90, left: 44, right: 76, bottom: 92 }, duration: 0 },
    );
  }

  async function refresh() {
    const { Marker } = await import("maplibre-gl");
    request?.abort();
    const controller = (request = new AbortController());
    failed = false;
    status = "Loading stations…";
    const b = map.getBounds();
    const bbox: [number, number, number, number] = [
      Math.max(-180, b.getWest()),
      Math.max(-90, b.getSouth()),
      Math.min(180, b.getEast()),
      Math.min(90, b.getNorth()),
    ];
    try {
      const response = await fetch("/api/stations?bbox=" + bbox.join(","), {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (source !== data.source) select();
      source = data.source;
      markers.forEach((m) => m.remove());
      markers = [];
      const index = new Supercluster<Station>({ radius: 62 }).load(
        data.features,
      );
      for (const point of index.getClusters(bbox, Math.floor(map.getZoom()))) {
        const props = point.properties;
        const center = point.geometry.coordinates as [number, number];
        const button = document.createElement("button");
        button.className = "pin";
        if ("cluster" in props) {
          button.classList.add("cluster");
          button.textContent = String(props.point_count);
          button.ariaLabel = "Zoom to " + props.point_count + " stations";
          button.onclick = () =>
            map.easeTo({
              center,
              zoom: index.getClusterExpansionZoom(props.cluster_id) + 0.5,
            });
        } else {
          button.dataset.id = props.externalId;
          button.ariaLabel = props.name || "Station " + props.externalId;
          button.innerHTML =
            '<svg aria-hidden="true" width="25" height="25" viewBox="0 0 24 24" fill="currentColor"><path d="M14 1 3 14h8l-1 9 11-14h-8z"/></svg>';
          button.onclick = () => select(props);
        }
        markers.push(
          new Marker({ element: button }).setLngLat(center).addTo(map),
        );
      }
      select(selected);
      const count = data.features.length;
      status = data.truncated
        ? "Showing first " + count + " · Zoom in for more"
        : count
          ? count + " station" + (count === 1 ? "" : "s") + " in view"
          : "No stations in view";
    } catch {
      if (controller.signal.aborted) return;
      markers.forEach((m) => m.remove());
      markers = [];
      failed = true;
      status = "Couldn’t load stations";
    }
  }

  onMount(() => {
    let disposed = false;
    let observer: ResizeObserver;
    import("maplibre-gl")
      .then(({ Map, NavigationControl, setWorkerUrl }) => {
        if (disposed) return;
        setWorkerUrl(workerUrl);
        map = new Map({
          container,
          renderWorldCopies: false,
          attributionControl: false,
          maxZoom: 18,
          style: {
            version: 8,
            sources: {
              osm: {
                type: "raster",
                tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
                tileSize: 256,
                maxzoom: 19,
              },
            },
            layers: [
              {
                id: "streets",
                type: "raster",
                source: "osm",
                paint: {
                  "raster-saturation": -0.55,
                  "raster-fade-duration": 0,
                },
              },
            ],
          },
        });
        map.addControl(
          new NavigationControl({ showCompass: false }),
          "top-right",
        );
        map.on("error", () => (tileError = true));
        map.on("moveend", refresh);
        map.on("dragstart", () => select());
        reset();
        observer = new ResizeObserver(() => map.resize());
        observer.observe(container);
      })
      .catch(() => {
        status = "Map unavailable · Check WebGL and reload";
      });
    return () => {
      disposed = true;
      observer?.disconnect();
      request?.abort();
      map?.remove();
    };
  });
</script>

<svelte:head><title>Evolve · Fast chargers</title></svelte:head>
<svelte:window
  onkeydown={(e) => {
    if (e.key === "Escape") select();
  }}
/>
<main class="flex h-dvh flex-col bg-white">
  <header
    class="flex items-center gap-3 bg-[#103836] px-4 py-4 text-white sm:px-7"
  >
    <div class="flex items-center gap-1 text-2xl font-black tracking-tight">
      <svg
        width="26"
        height="28"
        viewBox="0 0 26 28"
        fill="#cefa65"
        aria-hidden="true"
      >
        <path d="M8 2h18l-4 6H4zm-5 9h18l-4 6H0zm1 9h12l-4 6H0z" />
      </svg>Evolve
    </div>
    <h1 class="border-l border-white/30 pl-3 text-sm font-medium sm:text-base">
      Fast chargers
    </h1>
    <span
      class="ml-auto rounded-full bg-[#cefa65] px-3 py-1 text-xs font-bold text-[#103836]"
    >
      {source === "nlr" ? "NLR" : source === "fixture" ? "Demo data" : "—"}
    </span>
  </header>
  <div class="relative min-h-0 flex-1 bg-[#e6ede8]">
    <div bind:this={container} class="h-full w-full"></div>
    <div
      class="absolute top-3 left-3 rounded-xl bg-white px-4 text-sm font-semibold shadow-md"
    >
      <span role="status">{status}</span>
      {#if failed}<button class="ml-3 h-11 underline" onclick={refresh}>
          Retry
        </button>
      {:else}<button
          class="ml-3 h-11 text-teal-800 underline"
          onclick={() => map && reset()}
        >
          {source === "nlr" ? "Reset view" : "Show all"}
        </button>{/if}
      {#if tileError}<p class="pb-2 text-xs">Some map tiles unavailable</p>{/if}
    </div>
    <a
      class="absolute right-0 bottom-0 bg-white/95 px-2 py-1 text-xs underline"
      href="https://www.openstreetmap.org/copyright"
    >
      © OpenStreetMap contributors
    </a>
  </div>
  {#if selected}
    <section
      aria-live="polite"
      class="max-h-[48dvh] overflow-auto border-t border-slate-200"
    >
      <div
        class="mx-auto flex max-w-5xl flex-wrap items-center gap-x-12 gap-y-3 px-5 py-4"
      >
        <div class="flex-1">
          <p class="text-sm font-bold text-teal-700">{selected.network}</p>
          <h2 class="text-2xl font-bold tracking-tight">
            {selected.name || "Station " + selected.externalId}
          </h2>
          <p class="text-sm text-slate-600">{selected.address}</p>
        </div>
        <button
          class="size-11 self-start rounded-full bg-slate-100 text-2xl md:order-3"
          aria-label="Close details"
          onclick={() => select()}
        >
          ×
        </button>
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
    </section>
  {:else}
    <p class="p-4 text-center text-sm font-medium">
      Select a charger for details or a number to zoom in.
    </p>
  {/if}
</main>
