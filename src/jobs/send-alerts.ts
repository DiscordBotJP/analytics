import "dotenv/config";
import { sendDueAnomalyAlerts } from "@/lib/alerts";

void main();

async function main() {
  const results = await sendDueAnomalyAlerts();

  console.log(
    JSON.stringify(
      {
        guilds: results.length,
        sent: results.filter((result) => result.status === "sent").length,
        skipped: results.filter((result) => result.status === "skipped").length,
        failed: results.filter((result) => result.status === "failed").length,
        results,
      },
      null,
      2,
    ),
  );
}
