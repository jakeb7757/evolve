<script lang="ts">
  import { onMount, tick } from "svelte";
  import type { Map as StationMap, Marker } from "maplibre-gl";
  import Supercluster from "supercluster";
  import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
  import "maplibre-gl/dist/maplibre-gl.css";
  import "../app.css";

  import type { Station } from "@evolve/database";
  import Details from "../lib/Details.svelte";
  import type { PageProps } from "./$types";
  let { data: page }: PageProps = $props();
  type Result = Station & { center: [number, number] };
  let results = $state<Result[]>([]);
  let panel = $state<HTMLElement>();
  async function showDetails(result: Result) {
    select(result);
    await tick();
    if (!panel) return;
    panel.focus({ preventScroll: true });
    panel.scrollTop = 0;
    const height = container.clientHeight;
    const visible = height - panel.offsetHeight;
    const clustered = !markers.some(
      (m) => m.getElement().dataset.id === result.externalId,
    );
    if (clustered || map.project(result.center).y > visible - 30) {
      map.easeTo({
        center: result.center,
        zoom: clustered ? Math.max(14, map.getZoom()) : map.getZoom(),
        offset: [0, Math.max(40, visible / 2 + 24) - height / 2],
        duration: 0,
      });
    }
  }
  let listOpen = $state(false);
  let locationStatus = $state("");
  let ready = $state(false);
  function locate() {
    const unavailable = () =>
      (locationStatus = "Location unavailable. Search or pan the map.");
    if (!navigator.geolocation) return unavailable();
    locationStatus = "Finding location…";
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!ready) return;
        locationStatus = "";
        listOpen = false;
        select();
        map.jumpTo({
          center: [
            Number(coords.longitude.toFixed(2)),
            Number(coords.latitude.toFixed(2)),
          ],
          zoom: 12,
        });
      },
      unavailable,
      { timeout: 10000 },
    );
  }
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
    if (station) listOpen = false;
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
    const bounds = page.bounds;
    if (bounds) {
      map.fitBounds(bounds, {
        padding: { top: 85, left: 45, right: 75, bottom: 48 },
        maxZoom: 13,
        duration: 0,
      });
      return;
    }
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
      const response = await fetch(
        "/api/stations?bbox=" + bbox.join(",") + "&" + page.query,
        {
          signal: controller.signal,
        },
      );
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (controller.signal.aborted) return;
      results = data.features.map(
        (f: {
          id: string;
          geometry: { coordinates: [number, number] };
          properties: Omit<Station, "id">;
        }) => ({
          ...f.properties,
          id: f.id,
          center: f.geometry.coordinates,
        }),
      );
      selected = results.find((r) => r.id === selected?.id);
      source = data.source;
      markers.forEach((m) => m.remove());
      markers = [];
      const index = new Supercluster<Omit<Station, "id">>({ radius: 62 }).load(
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
          button.onclick = () =>
            showDetails({ ...props, id: String(point.id), center });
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
      results = [];
      select();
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
        ready = true;
        reset();
        observer = new ResizeObserver(() => map.resize());
        observer.observe(container);
      })
      .catch(() => {
        status = "Map unavailable · Check WebGL and reload";
      });
    return () => {
      ready = false;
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
    if (e.key === "Escape") {
      select();
      listOpen = false;
    }
  }}
/>
<main class="flex h-dvh flex-col bg-white">
  <header
    class="flex flex-wrap items-center gap-2 bg-[#103836] px-2 py-4 text-white sm:gap-3 sm:px-7"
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
    <h1
      class="hidden sm:block border-l border-white/30 pl-3 text-sm font-medium sm:text-base"
    >
      Fast chargers
    </h1>
    <a href="/fit-report" class="ml-auto py-2 text-sm font-bold underline">
      EV tools
    </a>
    <a href="/charging-networks" class="py-2 text-sm font-bold underline">
      Networks
    </a>
    <span
      class="rounded-full bg-[#cefa65] px-3 py-1 text-xs font-bold text-[#103836]"
    >
      {source === "nlr" ? "NLR" : source === "fixture" ? "Demo data" : "—"}
    </span>
  </header>
  <form
    method="GET"
    action="/"
    data-sveltekit-reload
    class="flex flex-wrap items-end gap-2 border-b border-slate-200 p-3 text-sm"
  >
    <label class="flex-1 min-w-40">
      City, ZIP or station
      <input
        type="search"
        name="q"
        maxlength="100"
        value={page.filters.q}
        placeholder="Search chargers"
      />
    </label>
    <button
      class="h-11 rounded-lg bg-teal-800 px-4 font-bold text-white md:order-last"
    >
      Search
    </button>
    <div class="flex w-full gap-2 md:w-auto">
      <label class="flex-1 min-w-0 md:w-48">
        Network
        <select name="network" value={page.filters.network}>
          <option value="">All networks</option>
          {#each page.options as network}<option value={network}>
              {network}
            </option>{/each}
          {#if page.filters.network && !page.options.includes(page.filters.network)}<option
              value={page.filters.network}
            >
              {page.filters.network}
            </option>{/if}
        </select>
      </label>
      <label class="w-26">
        Connector
        <select name="connector" value={page.filters.connector}>
          <option value="">Any</option><option value="ccs">CCS</option><option
            value="chademo"
          >
            CHAdeMO
          </option><option value="j3400">J3400</option><option value="mcs">
            MCS
          </option>
        </select>
      </label>
      <label class="w-20">
        Min kW
        <input
          name="minPower"
          type="number"
          min="0"
          max="9999"
          value={page.filters.minPower}
          placeholder="Any"
        />
      </label>
    </div>
    <div class="flex items-end gap-4">
      <label class="w-24">
        Radius
        <select name="radius" value={page.filters.radius}>
          {#each [5, 10, 25, 50, 100] as miles}
            <option value={miles}>{miles} mi</option>
          {/each}
        </select>
      </label>
      <label class="flex items-center gap-2 h-11 cursor-pointer">
        <input
          type="checkbox"
          class="size-5 accent-teal-800"
          name="hideDealers"
          value="true"
          checked={page.filters.hideDealers}
        />
        Hide dealerships
      </label>
    </div>
  </form>
  {#if page.filters.hideDealers && !page.hasFacilities}
    <p role="status" class="bg-amber-50 px-3 py-2 text-sm text-amber-950">
      Dealerships may still appear. This station import has no facility types.
    </p>
  {/if}
  <div class="flex items-center px-3 gap-3 text-sm">
    <a
      href="/"
      data-sveltekit-reload
      class="grid h-11 place-items-center underline"
    >
      Clear
    </a>
    <button
      class="h-11 font-semibold text-teal-800"
      disabled={!ready}
      onclick={locate}
    >
      Use my location
    </button>
    <span role="status" class="text-xs">{locationStatus}</span>
    <button
      class="ml-auto h-11 font-bold md:hidden"
      aria-expanded={listOpen}
      aria-controls="results"
      onclick={() => {
        select();
        listOpen = !listOpen;
      }}
    >
      {listOpen ? "Map" : "List (" + results.length + ")"}
    </button>
  </div>
  <div class="relative flex min-h-0 flex-1">
    <aside
      id="results"
      aria-label="Stations in view"
      class={[
        "absolute inset-0 z-40 overflow-auto bg-white md:static md:block md:w-80",
        listOpen ? "block" : "hidden",
      ]}
    >
      <h2 class="px-4 py-3 font-bold bg-slate-50">
        Stations in view · {results.length}
        {#if results[0]?.distanceMiles != null}
          <span class="block text-xs font-normal text-slate-600">
            Straight-line miles from {page.filters.q}
          </span>
        {/if}
      </h2>
      <ul>
        {#each results as station (station.id)}
          <li class="border-b border-slate-200">
            <button
              class="w-full p-4 text-left text-sm hover:bg-teal-50 aria-pressed:bg-lime-100"
              aria-pressed={selected?.id === station.id}
              onclick={() => showDetails(station)}
            >
              <span class="block text-xs font-semibold text-teal-800">
                {station.network}
                {#if station.distanceMiles != null}
                  <span class="float-right text-slate-700">
                    {station.distanceMiles.toFixed(1)} mi
                  </span>
                {/if}
              </span>
              <strong class="block text-base">
                {station.name || "Station " + station.externalId}
              </strong>
              <span class="block text-slate-600">
                {station.address ?? ""}
                {station.zip}
              </span>
              <span class="block mt-2 font-medium">
                {station.power === null
                  ? "Power unknown"
                  : station.power + " kW"} · {station.ports}
                {station.ports === 1 ? "port" : "ports"}
              </span>
            </button>
          </li>
        {/each}
      </ul>
    </aside>
    <div class="relative min-h-0 flex-1 bg-[#e6ede8]">
      <div bind:this={container} class="h-full w-full"></div>
      <div
        class="absolute top-3 left-3 max-w-[calc(100%_-_80px)] rounded-xl bg-white px-4 text-sm font-semibold shadow-md"
      >
        <span role="status">{status}</span>
        {#if failed}<button class="ml-3 h-11 underline" onclick={refresh}>
            Retry
          </button>
        {:else}<button
            class="ml-3 h-11 text-teal-800 underline"
            onclick={() => map && reset()}
          >
            {page.query || source === "nlr" ? "Reset view" : "Show all"}
          </button>{/if}
        {#if tileError}<p class="pb-2 text-xs">
            Some map tiles unavailable
          </p>{/if}
      </div>
      <a
        class="absolute right-0 bottom-0 z-30 bg-white/95 px-2 py-1 text-xs underline"
        href="https://www.openstreetmap.org/copyright"
      >
        © OpenStreetMap contributors
      </a>
    </div>
  </div>
  {#if selected}
    <section
      bind:this={panel}
      tabindex="-1"
      aria-label="Station details"
      aria-live="polite"
      class="absolute pb-6 bottom-0 left-0 md:left-80 right-0 z-20 max-h-[42dvh] bg-white shadow-xl overflow-auto border-t border-slate-200"
    >
      <Details {selected} close={() => select()} />
    </section>
  {/if}
</main>
