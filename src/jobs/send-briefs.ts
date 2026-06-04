import "dotenv/config";
import { sendDueGuildOperatingBriefs } from "@/lib/brief-delivery";

void main();

async function main() {
  const results = await sendDueGuildOperatingBriefs();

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
