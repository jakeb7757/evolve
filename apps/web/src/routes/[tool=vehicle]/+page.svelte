<script lang="ts">
  import { onMount } from "svelte";
  import "../../app.css";
  import { fields, tools } from "../../lib/vehicles";
  import type { PageProps } from "./$types";
  let ready = $state(false);
  onMount(() => {
    ready = true;
  });
  let copyStatus = $state("");
  async function copyReport() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      copyStatus = "Link copied";
    } catch {
      copyStatus = "Copy the URL from your address bar.";
    }
  }
  let { data, form }: PageProps = $props();
  let tool = $derived(data.tool);
  let values = $derived(form?.values ?? data.values);
  let response = $derived(form ?? data);
  let result = $derived("result" in response ? response.result : null);
  let year = $derived(values.model_year ?? "");
  let make = $derived(values.manufacturer ?? "");
  let id = $derived(values.vehicle_id ?? "");
  let cars = $derived(data.cars.filter((c) => String(c.year) === year));
  let fit = $derived(tool === "fit-report");
</script>

<svelte:head><title>{tools[tool]} · Evolve</title></svelte:head>
<header class="bg-[#103836] text-white">
  <nav
    class="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-5 text-sm font-bold"
  >
    <a class="mr-auto text-[#cefa65]" href="/">← Evolve map</a>
    {#each Object.entries(tools) as [key, title]}
      <a
        href={"/" + key}
        aria-current={tool === key ? "page" : undefined}
        class="aria-current:underline underline-offset-4"
      >
        {title}
      </a>
    {/each}
  </nav>
</header>
<main class="min-h-dvh bg-slate-50">
  <div class="mx-auto max-w-5xl px-4 py-6">
    <h1 class="text-3xl font-black tracking-tight">{tools[tool]}</h1>
    <p class="mb-5 mt-2 text-sm">
      {data.cars[0]?.demo ? "Demo vehicles · " : ""}Based on FuelEconomy.gov
      combined electricity use. Actual consumption varies with weather and
      driving.
    </p>
    {#if !data.cars.length}
      <p>No active EVs available. Try again after the next vehicle import.</p>
    {:else}
      <div class="grid items-start gap-5 md:grid-cols-2">
        <section
          class="rounded-2xl bg-[#103836] p-5 text-white md:order-last"
          aria-live="polite"
        >
          {#if result}
            {let { car, cost, charging, range, coverage } = $derived(result)}
            <p class="text-sm">
              {car.year}
              {car.make}
              {car.label} · EPA #{car.id}
            </p>
            <h2 class="my-2 text-2xl font-black text-[#cefa65]">
              {result.verdict ??
                (cost
                  ? "Annual savings $" + cost.annual
                  : charging?.oneFits
                    ? "Standard outlet is sufficient"
                    : "Level 2 charger recommended")}
            </h2>
            <p>
              {car.efficiency} kWh/100 mi · {car.range
                ? car.range + " mi EPA range"
                : "EPA range unavailable"}
            </p>
            {#if cost}
              <h3>Fuel costs</h3>
              <p>Gas ${cost.gas} · Electricity ${cost.electric} per year</p>
              <p>{cost.energy} kWh/year</p>
              <p>
                Savings · ${cost.monthly}/mo · ${cost.annual}/yr · ${cost.five} over
                5 years
              </p>
              {#if cost.annual.startsWith("-")}<p>
                  Negative savings mean electricity costs more.
                </p>{/if}
            {/if}
            {#if charging}
              <h3>Home charging · {charging.daily} kWh/day</h3>
              <p>Level 1 (120 V, 1.4 kW) · {charging.one} h</p>
              <p>Level 2 (240 V, 7.2 kW) · {charging.two} h</p>
              <p>
                {charging.oneFits
                  ? "Level 1 keeps up."
                  : charging.twoFits
                    ? "Level 2 keeps up."
                    : "Even Level 2 needs more time."}
              </p>
            {/if}
            {#if fit}
              <h3>Daily range · {values.reserve_percent}% reserve</h3>
              {#if range}
                <p>{range.usable} mi usable · {range.days} days</p>
                <p>{range.margin} mi remaining after a typical day</p>
              {:else}<p>
                  Confirm range separately before relying on this fit.
                </p>{/if}
              <h3>Fast charging near {values.location}</h3>
              {#if coverage}
                <p>
                  {coverage.source === "fixture" ? "Demo" : "NLR"} · {coverage.count}
                  station{coverage.count === 1 ? "" : "s"} at 80+ kW across {coverage
                    .networks.length} network{coverage.networks.length === 1
                    ? ""
                    : "s"}
                </p>
                <p>{coverage.networks.join(", ")}</p>
                <p class="text-sm mt-2">
                  Within 25 miles of the average mapped station position in the
                  city or ZIP.
                </p>
              {:else}<p>
                  Coverage unavailable. Try a ZIP or city and state with mapped
                  stations.
                </p>{/if}
              <a
                class="inline-block mt-2 underline"
                href={"/?q=" +
                  encodeURIComponent(values.location) +
                  "&minPower=80"}
              >
                Search this area on the map →
              </a>
              <div class="flex gap-4 items-center flex-wrap pt-3 print:hidden">
                <button
                  class="rounded-lg bg-[#cefa65] px-3 py-2 font-bold text-[#103836]"
                  onclick={copyReport}
                >
                  Copy report link
                </button>
                <button class="underline p-2" onclick={() => window.print()}>
                  Print
                </button>
                <span role="status">{copyStatus}</span>
              </div>
            {/if}
          {:else}
            <h2 class="text-xl font-bold text-[#cefa65]">
              {fit
                ? "Will this EV fit your routine?"
                : tool === "calculator"
                  ? "Compare gas and electricity"
                  : "Can you recharge overnight?"}
            </h2>
            <p class="mt-2">
              {fit
                ? "Check fuel costs, daily range, home charging and nearby fast chargers."
                : tool === "calculator"
                  ? "Compare annual miles at today’s prices. Purchase and maintenance costs are excluded."
                  : "Compare the time needed to replace a day’s driving at 1.4 and 7.2 kW."}
            </p>
          {/if}
        </section>
        <form
          inert={!ready}
          method={fit ? "GET" : "POST"}
          class="grid min-w-0 grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm"
        >
          {#if "message" in response && response.message}<p
              role="alert"
              class="col-span-2 text-red-800"
            >
              {response.message}
            </p>{/if}
          <label>
            Year<select
              required
              name="model_year"
              disabled={!ready}
              bind:value={year}
              onchange={() => {
                make = "";
                id = "";
              }}
            >
              <option value="">Select year</option>
              {#each [...new Set(data.cars.map((c) => c.year))] as y}<option
                  value={String(y)}
                >
                  {y}
                </option>{/each}
            </select>
          </label>
          <label>
            Make<select
              required
              name="manufacturer"
              disabled={!year}
              bind:value={make}
              onchange={() => (id = "")}
            >
              <option value="">Select make</option>
              {#each [...new Set(cars.map((c) => c.make))] as m}<option>
                  {m}
                </option>{/each}
            </select>
          </label>
          <label class="col-span-2 min-w-0">
            Model<select
              required
              name="vehicle_id"
              disabled={!make}
              bind:value={id}
            >
              <option value="">Select model</option>
              {#each cars.filter((c) => c.make === make) as c}<option
                  value={String(c.id)}
                >
                  {c.label} · EPA #{c.id}
                </option>{/each}
            </select>
          </label>
          {#each fields(tool) as f}
            <label class="min-w-0">
              {f.label}<input
                type="number"
                required
                name={f.name}
                min={f.min}
                max={f.max}
                step={f.step}
                value={values[f.name] ??
                  (f.name === "reserve_percent" ? 20 : "")}
              />
            </label>
          {/each}
          {#if fit}
            <label>
              ZIP or city, state<input
                name="location"
                required
                maxlength="100"
                placeholder="Example City, OK"
                value={values.location ?? ""}
              />
            </label>
            <p class="col-span-2 text-slate-600">
              Your location and inputs appear in the shareable report URL.
            </p>
          {/if}
          <button class="col-span-2 rounded-xl bg-[#cefa65] p-3 font-bold">
            {fit ? "Build fit report" : "Calculate"}
          </button>
        </form>
      </div>
    {/if}
  </div>
</main>

<style>
  @media print {
    header,
    form,
    section a {
      display: none;
    }
    section,
    section h2 {
      color: black;
      background: white;
    }
  }
  h3 {
    font-weight: 700;
    border-top: 1px solid #ffffff40;
    padding-top: 0.7rem;
    margin-top: 0.7rem;
  }
  section {
    overflow-wrap: anywhere;
  }
  label {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 0.25rem;
  }
</style>
