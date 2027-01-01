<script lang="ts">
  import "../../../../app.css";
  import Share from "./Share.svelte";
  import { outcomes, units } from "./observation";
  import type { PageProps } from "./$types";
  let { data, form, params }: PageProps = $props();
  type Report = PageProps["data"]["reports"][number];
  const stamp = (date: Date) => date.toISOString().slice(0, 16);
</script>

<svelte:head><title>My private reports · Evolve</title></svelte:head>
{#snippet editor(report?: Report)}
  <form method="POST" action="?/save" class="grid grid-cols-2 gap-4 pt-4">
    <input type="hidden" name="account" value={data.did} /><input
      type="hidden"
      name="id"
      value={report?.id ?? ""}
    />
    <label class="col-span-2">
      Observed at (UTC)
      <input
        required
        type="datetime-local"
        name="observed"
        value={stamp(report?.observed ?? new Date())}
      />
    </label>
    <label class="col-span-2">
      What happened?
      <select name="outcome" required value={report?.outcome ?? ""}>
        <option disabled value="">Select an outcome</option>
        <optgroup label="Charging attempt">
          <option value="success">{outcomes.success}</option><option
            value="failed"
          >
            {outcomes.failed}
          </option>
        </optgroup><optgroup label="Observation only">
          <option value="busy">Busy</option><option value="queued">
            Queued
          </option><option value="untried">Didn’t try</option>
        </optgroup>
      </select>
    </label>
    <p class="col-span-2 border-t border-slate-200 pt-4 text-sm text-slate-600">
      Optional details
    </p>
    <label>
      Wait (min)<input
        name="wait"
        type="number"
        min="0"
        max="1440"
        value={report?.wait}
      />
    </label>
    <label>
      Peak (kW)<input
        name="peak"
        type="number"
        min="0.01"
        max="9999.99"
        step=".01"
        value={report?.peak}
      />
    </label>
    <label>
      Price<input
        name="price"
        type="number"
        min="0"
        max="999999.9999"
        step=".0001"
        value={report?.price}
      />
    </label>
    <label>
      Currency<input
        name="currency"
        placeholder="USD"
        maxlength="3"
        value={report?.currency}
      />
    </label>
    <label class="col-span-2">
      Billing unit<select name="unit" value={report?.unit ?? ""}>
        <option value="">No price</option>
        {#each units as unit}<option value={unit}>Per {unit}</option>{/each}
      </select>
    </label>
    <label class="col-span-2">
      Private notes<textarea
        name="notes"
        maxlength="1000"
        rows="3"
        class="block w-full rounded-lg border border-slate-300 p-2 font-normal"
        value={report?.notes ?? ""}></textarea>
    </label>
    <button
      class="col-span-full rounded-xl bg-teal-800 p-3 font-bold text-white"
    >
      {report ? "Save changes" : "Save private report"}
    </button>
  </form>
{/snippet}

<main class="min-h-dvh bg-slate-50 pb-12">
  <header class="bg-[#103836] text-white">
    <div class="mx-auto max-w-xl p-5">
      <a class="font-bold text-lime-200" href={`/stations/${params.id}`}>
        ← {data.station?.name ?? "Station page"}
      </a>
      <h1 class="mt-5 text-3xl font-bold tracking-tight">My private reports</h1>
      <p class="mt-2 text-sm">
        Only you can see these reports. Saving, editing or deleting a private
        report never changes a public check-in.
      </p>
    </div>
  </header>
  <div class="mx-auto max-w-xl px-4">
    {#if form?.message}<p role="alert" class="mt-4 rounded-xl bg-amber-100 p-4">
        {form.message}
      </p>{/if}
    {#if data.did}
      <form
        class="my-4 flex items-center justify-between gap-3 text-sm"
        method="POST"
        action="?/logout"
      >
        <span class="break-all">{data.did}</span><button
          class="shrink-0 p-2 font-bold underline"
        >
          Sign out
        </button>
      </form>
      {#if data.sharing}
        <section id="public">
          {#if data.status === "uncertain"}
            <p role="alert" class="rounded-xl bg-amber-100 p-4">
              We couldn’t confirm the change. Check the status below before
              retrying. If another app changed the record, review it with your
              provider.
            </p>
          {:else if data.status === "saved"}
            <p role="status" class="rounded-xl bg-teal-100 p-4">
              Public check-ins updated.
            </p>
          {/if}
          {#if data.publicCopies.length}
            <h2 class="my-4 text-xl font-bold">Public check-ins</h2>
            {#each data.publicCopies as copy (copy.key)}
              <article class="my-4 rounded-2xl bg-white p-5 shadow-sm">
                <p class="font-bold">
                  {copy.pending === "delete"
                    ? "Removal unconfirmed"
                    : copy.pending
                      ? "Publication unconfirmed"
                      : "Published"}
                </p>
                <p>
                  {outcomes[copy.record.outcome as keyof typeof outcomes]}
                  {copy.record.waitMinutes != null
                    ? `· Wait ${copy.record.waitMinutes} min`
                    : ""}
                </p>
                <p class="mt-2 break-all text-xs text-slate-600">{copy.uri}</p>
                {#if copy.pending === "put"}<Share {data} {copy} />{/if}
                <Share {data} {copy} remove />
              </article>
            {/each}
          {/if}
        </section>
      {/if}
      {#if data.station}<section
          class="my-5 rounded-2xl bg-white p-5 shadow-sm"
        >
          <h2 class="text-xl font-bold">New report</h2>
          {@render editor()}
        </section>{/if}
      <h2 class="my-5 text-xl font-bold">
        History at this station ({data.reports.length})
      </h2>
      {#each data.reports as report (report.id)}
        {const copy = $derived(
          data.publicCopies.find((item) => item.report === report.id),
        )}
        <section class="my-5 rounded-2xl bg-white p-5 shadow-sm">
          <h3 class="font-bold">
            {outcomes[report.outcome as keyof typeof outcomes]}
          </h3>
          <p>{stamp(report.observed).replace("T", " ")} UTC</p>
          {#if report.wait != null}<p>Wait {report.wait} min</p>{/if}
          {#if report.peak}<p>Peak {report.peak} kW</p>{/if}
          {#if report.price}<p>
              {report.price}
              {report.currency} per {report.unit}
            </p>{/if}
          <p class="my-2 whitespace-pre-wrap break-words">
            {report.notes ?? ""}
          </p>
          {#if data.sharing && data.station && !copy?.pending}
            <Share {data} {report} {copy} />
          {/if}
          <details>
            <summary class="cursor-pointer py-3 font-bold underline">
              Edit report
            </summary>{@render editor(report)}
          </details>
          <details>
            <summary class="cursor-pointer py-3 text-red-800">
              Delete report
            </summary>
            <form method="POST" action="?/remove">
              <input type="hidden" name="account" value={data.did} /><input
                type="hidden"
                name="id"
                value={report.id}
              /><button class="rounded-lg bg-red-800 p-3 font-bold text-white">
                Permanently delete
              </button>
            </form>
          </details>
        </section>
      {/each}
    {:else}
      <section class="my-5 rounded-2xl bg-white p-5 shadow-sm">
        <h2 class="text-xl font-bold">Sign in with ATProto</h2>
        {#if data.loginUrl}<a
            class="block py-4 font-bold underline"
            data-sveltekit-reload
            href={data.loginUrl}
          >
            Continue to sign-in
          </a>
        {:else}
          <form class="mt-4 grid gap-4" method="POST" action="?/login">
            <label>
              Handle<input
                required
                name="handle"
                placeholder="driver.bsky.social"
                autocomplete="username"
              />
            </label>
            <p class="text-sm">
              You’ll sign in with your provider. Evolve only requests access to
              verify your identity.
            </p>
            <button
              class="col-span-full rounded-xl bg-teal-800 p-3 font-bold text-white"
            >
              Continue to provider →
            </button>
          </form>{/if}
      </section>
    {/if}
  </div>
</main>

<style>
  label {
    min-width: 0;
  }
</style>
