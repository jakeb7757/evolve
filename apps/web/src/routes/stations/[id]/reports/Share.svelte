<script lang="ts">
  import type { PageProps } from "./$types";
  import { preview } from "../../../../../../../packages/lexicons/checkin";
  import { outcomes } from "./observation";
  type Data = PageProps["data"];
  let {
    data,
    report,
    copy,
    remove = false,
  }: {
    data: Data;
    report?: Data["reports"][number];
    copy?: Data["publicCopies"][number];
    remove?: boolean;
  } = $props();
  let wait = $state(false);
  let panel = $state<HTMLDetailsElement>();
  const record = $derived(
    report && data.station ? preview(data.station, report, wait) : copy?.record,
  );
  const mode = $derived(remove ? "delete" : report ? "publish" : "retry");
  const label = $derived(
    remove
      ? "Remove public check-in"
      : report
        ? copy
          ? "Preview public update"
          : "Preview public check-in"
        : "Review and retry",
  );
</script>

{#if record}
  <details bind:this={panel} class="mt-3 rounded-xl bg-teal-50 text-teal-950">
    <summary class="cursor-pointer p-4 font-bold">{label}</summary>
    <form method="POST" action="?/share" class="grid gap-4 px-4 pb-4 text-sm">
      <input type="hidden" name="account" value={data.did} />
      <input type="hidden" name="id" value={report?.id} />
      <input type="hidden" name="key" value={copy?.key ?? ""} />
      <input type="hidden" name="revision" value={copy?.revision ?? -1} />
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="preview" value={JSON.stringify(record)} />
      <div class="rounded-lg bg-white p-3">
        <p class="font-bold">{data.station?.name ?? "Charging station"}</p>
        <p>{record.source} · Station {record.externalId}</p>
        <p>{outcomes[record.outcome as keyof typeof outcomes]}</p>
        {#if record.waitMinutes != null}<p>
            Wait {record.waitMinutes} min
          </p>{/if}
      </div>
      {#if !remove}
        {#if report?.wait != null}
          <label class="flex items-center gap-2">
            <input
              style="width: 1.25rem; height: 1.25rem"
              type="checkbox"
              name="wait"
              value="yes"
              bind:checked={wait}
            />
            Include wait ({report.wait} min)
          </label>
        {/if}
        <p>
          This links your account to this location publicly. Anyone can copy it
          and keep it after deletion. Your private notes, observation time and
          other details stay private.
        </p>
      {:else}
        <p>
          This removes the record from your repository. Others may keep copies.
          Your private report stays unchanged.
        </p>
      {/if}
      <p class="break-all">Confirm with your provider as {data.did}</p>
      <button
        name="confirm"
        value="yes"
        class="rounded-lg bg-teal-800 p-3 font-bold text-white"
      >
        {remove
          ? "Confirm removal"
          : copy
            ? "Confirm public write"
            : "Publish publicly"}
      </button>
      <button
        type="button"
        class="p-2 font-bold underline"
        onclick={() => {
          if (panel) panel.open = false;
          wait = false;
        }}
      >
        Cancel
      </button>
    </form>
  </details>
{/if}
