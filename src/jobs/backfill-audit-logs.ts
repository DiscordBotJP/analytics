import "dotenv/config";
import { backfillInstalledGuildAuditLogs } from "@/lib/audit-backfill";

void main();

async function main() {
  const results = await backfillInstalledGuildAuditLogs();

  console.log(
    JSON.stringify(
      {
        guilds: results.length,
        completed: results.filter((result) => result.status === "completed").length,
        skipped: results.filter((result) => result.status === "skipped").length,
        failed: results.filter((result) => result.status === "failed").length,
        fetched: results.reduce((sum, result) => sum + result.fetched, 0),
        created: results.reduce((sum, result) => sum + result.created, 0),
        existing: results.reduce((sum, result) => sum + result.existing, 0),
        results,
      },
      null,
      2,
    ),
  );
}
