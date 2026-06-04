import "dotenv/config";
import { sendDueCustomMonitorAlerts } from "@/lib/custom-monitors";

void main();

async function main() {
  const results = await sendDueCustomMonitorAlerts();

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
