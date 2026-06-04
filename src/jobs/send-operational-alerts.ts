import "dotenv/config";
import { sendOperationalAlerts } from "@/lib/operational-alerts";

void main();

async function main() {
  const report = await sendOperationalAlerts();

  console.log(JSON.stringify(report, null, 2));

  if (report.delivery.status === "failed") {
    process.exitCode = 1;
    return;
  }

  if (process.env.STRICT_OPERATIONAL_ALERTS === "true" && report.critical > 0) {
    process.exitCode = 1;
  }
}
