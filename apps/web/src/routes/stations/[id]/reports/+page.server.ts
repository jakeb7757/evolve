import { randomUUID } from "node:crypto";
import { enabled } from "../../../../lib/server/checkins";
import {
  collection,
  preview,
} from "../../../../../../../packages/lexicons/checkin";
import { loginDelay } from "../../../../lib/server/oauth-limits";
import { error, fail, redirect } from "@sveltejs/kit";
import {
  checkins,
  type Intent,
  deleteReport,
  privateReports,
  saveReport,
} from "@evolve/database";
import { current, login, origin, signOut } from "../../../../lib/server/auth";
import { stationById } from "../station.server";
import { parse } from "./observation";
import type { Actions, PageServerLoad, RequestEvent } from "./$types";

export const load: PageServerLoad = async ({
  params,
  cookies,
  url,
  setHeaders,
}) => {
  setHeaders({
    "cache-control": "private, no-store",
    "referrer-policy": "same-origin",
  });
  const { station } = await stationById(params.id);
  const did = await current(cookies);
  return {
    station,
    did,
    loginUrl: url.origin === origin ? null : origin + url.pathname,
    sharing: enabled && url.origin === origin,
    status: url.searchParams.get("checkin"),
    publicCopies: did && enabled ? await checkins(did, params.id) : [],
    reports: did ? await privateReports(did, params.id) : [],
  };
};

async function mutate(
  { request, cookies, params, url }: RequestEvent,
  remove: boolean,
) {
  const did = await current(cookies);
  if (!did) return fail(401, { message: "Session expired. Sign in again." });
  const form = await request.formData();
  // A second tab may have signed in as someone else while the editor was open.
  if (form.get("account") !== did)
    return fail(409, {
      message:
        "Your account changed. Check the signed-in account before saving.",
    });
  const id = String(form.get("id") ?? "");
  if ((remove || id) && !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id))
    error(404);
  const { station } = await stationById(params.id);
  if (!station && !id) error(404);
  if (remove) {
    if (!(await deleteReport(did, params.id, id))) error(404);
  } else {
    const data = parse(form);
    if (typeof data === "string") return fail(400, { message: data });
    if (!(await saveReport(did, params.id, id, data))) error(404);
  }
  redirect(303, url.pathname);
}

export const actions: Actions = {
  async share({ request, cookies, params, url, getClientAddress }) {
    if (!enabled || url.origin !== origin) error(404);
    const owner = await current(cookies);
    if (!owner) error(401);
    const form = await request.formData();
    if (form.get("account") !== owner || form.get("confirm") !== "yes")
      error(400);
    const station = params.id;
    const { station: place } = await stationById(station);
    const copies = await checkins(owner, station);
    const existing = copies.find((c) => c.key === form.get("key"));
    const stale = () =>
      fail(409, {
        message:
          "This check-in changed. Review the latest preview and try again.",
      });
    if (
      (form.get("key") && !existing) ||
      String(existing?.revision ?? -1) !== form.get("revision")
    )
      return stale();
    const mode = form.get("mode");
    let intent: Intent;
    if (mode === "publish") {
      const report = (await privateReports(owner, station)).find(
        (r) => r.id === form.get("id"),
      );
      if (
        !place ||
        !report ||
        existing?.pending ||
        copies.find((c) => c.report === report.id) !== existing
      )
        return stale();
      const record = preview(place, report, form.get("wait") === "yes");
      if (JSON.stringify(record) !== form.get("preview")) return stale();
      const key = existing?.key ?? randomUUID();
      intent = {
        owner,
        station,
        record,
        key,
        report: report.id,
        revision: existing?.revision ?? -1,
        uri: `at://${owner}/${collection}/${key}`,
        action: "put",
      };
    } else {
      if (
        !existing ||
        !(mode === "delete" || (mode === "retry" && existing.pending === "put"))
      )
        return stale();
      intent = {
        ...existing,
        owner,
        station,
        action: mode === "delete" ? "delete" : "put",
      };
    }
    if (loginDelay(getClientAddress()))
      return fail(429, { message: "Try again in a minute." });
    const target = await login(cookies, owner, station, intent).catch(
      () => null,
    );
    if (!target)
      return fail(400, { message: "Couldn’t reach your provider. Try again." });
    redirect(303, target, { external: true });
  },
  async login({ request, cookies, params, url, getClientAddress, setHeaders }) {
    if (url.origin !== origin) error(400);
    const delay = loginDelay(getClientAddress());
    if (delay) {
      setHeaders({ "retry-after": String(delay) });
      return fail(429, {
        message: "Too many sign-in attempts. Try again in a minute.",
      });
    }
    await stationById(params.id);
    const handle = String((await request.formData()).get("handle"))
      .trim()
      .replace(/^@/, "");
    if (
      handle.length > 253 ||
      !/^([a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(handle)
    )
      return fail(400, {
        message: "Enter your full handle, such as driver.bsky.social.",
      });
    const target = await login(cookies, handle, params.id).catch(() => null);
    if (!target)
      return fail(400, {
        message: "Couldn’t start sign-in. Check your handle and try again.",
      });
    redirect(303, target, { external: true });
  },
  async logout({ cookies, url }) {
    await signOut(cookies);
    redirect(303, url.pathname);
  },
  save: (event) => mutate(event, false),
  remove: (event) => mutate(event, true),
};
