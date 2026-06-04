import "dotenv/config";
import { sendDueGuildDigests } from "@/lib/digest";

void main();

async function main() {
  const results = await sendDueGuildDigests();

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
