import "dotenv/config";
import { materializeAllGuildInsights } from "@/lib/insight-engine";

void main();

async function main() {
  const results = await materializeAllGuildInsights();

  console.log(
    JSON.stringify(
      {
        guilds: results.length,
        created: results.reduce((sum, result) => sum + result.created, 0),
        skipped: results.reduce((sum, result) => sum + result.skipped, 0),
        results,
      },
      null,
      2,
    ),
  );
}
