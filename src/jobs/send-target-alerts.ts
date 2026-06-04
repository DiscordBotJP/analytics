import "dotenv/config";
import { sendDueKpiTargetAlerts } from "@/lib/kpi-target-alerts";

void main();

async function main() {
  const results = await sendDueKpiTargetAlerts();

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
