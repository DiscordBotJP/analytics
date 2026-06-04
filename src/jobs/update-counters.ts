import "dotenv/config";
import { updateDueGuildCounters } from "@/lib/counter-updates";

void main();

async function main() {
  const results = await updateDueGuildCounters();

  console.log(
    JSON.stringify(
      {
        guilds: results.length,
        updated: results.reduce((sum, result) => sum + result.updated, 0),
        skipped: results.reduce((sum, result) => sum + result.skipped, 0),
        failed: results.reduce((sum, result) => sum + result.failed, 0),
        results,
      },
      null,
      2,
    ),
  );
}
