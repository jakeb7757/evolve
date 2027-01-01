import postgres from "postgres";
import { databaseUrl } from "../../packages/database/connection.ts";
import { applySnapshot, moderate, visible } from "./index.ts";
import { snapshot } from "./reconcile.ts";
import { follow } from "./stream.ts";

const db = postgres(databaseUrl, { max: 2, connect_timeout: 5 });
const [command, target, actor] = process.argv.slice(2);
try {
  switch (command) {
    case "follow":
      await follow(db, target);
      break;
    case "reconcile":
      await applySnapshot(db, await snapshot(target, actor));
      break;
    case "station":
      console.table(await visible(db, target));
      break;
    case "flags":
      console.table(
        await db`select f.uri,count(*) as flags,h.uri is not null as hidden from record_flags f left join hidden_records h using(uri) group by f.uri,h.uri order by count(*) desc limit 100`,
      );
      break;
    case "flag":
    case "hide":
    case "unhide": {
      const result = await moderate(db, command, target, actor);
      console.log(result.count ? "Updated" : "No change");
      break;
    }
    default:
      throw Error("Unknown command");
  }
} catch {
  console.error(
    "Indexer command failed. Check arguments, database and upstream availability.",
  );
  process.exitCode = 1;
} finally {
  await db.end();
}
