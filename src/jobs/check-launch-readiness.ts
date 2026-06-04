import "dotenv/config";
import { getLaunchReadiness, LAUNCH_READINESS_STATUS_LABELS } from "@/lib/launch-readiness";

void main();

async function main() {
  const readiness = await getLaunchReadiness();

  console.log(
    JSON.stringify(
      {
        score: readiness.score,
        ready: readiness.ready,
        watch: readiness.watch,
        missing: readiness.missing,
        total: readiness.total,
        items: readiness.items.map((item) => ({
          status: LAUNCH_READINESS_STATUS_LABELS[item.status],
          category: item.category,
          label: item.label,
          detail: item.detail,
          action: item.action,
        })),
      },
      null,
      2,
    ),
  );

  if (process.env.STRICT_LAUNCH_READINESS === "true" && readiness.missing > 0) {
    process.exitCode = 1;
  }
}
