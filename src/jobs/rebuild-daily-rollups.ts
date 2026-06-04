import "dotenv/config";
import { rebuildInstalledGuildDailyRollups } from "@/lib/daily-rollups";

void main();

async function main() {
  const days = process.env.ROLLUP_DAYS ? Number(process.env.ROLLUP_DAYS) : undefined;
  const results = await rebuildInstalledGuildDailyRollups({ days });

  console.log(
    JSON.stringify(
      {
        guilds: results.length,
        completed: results.filter((result) => result.status === "completed").length,
        skipped: results.filter((result) => result.status === "skipped").length,
        failed: results.filter((result) => result.status === "failed").length,
        channelRows: results.reduce((sum, result) => sum + result.channelRows, 0),
        memberRows: results.reduce((sum, result) => sum + result.memberRows, 0),
        inviteRows: results.reduce((sum, result) => sum + result.inviteRows, 0),
        messages: results.reduce((sum, result) => sum + result.messages, 0),
        voiceSessions: results.reduce((sum, result) => sum + result.voiceSessions, 0),
        auditRows: results.reduce((sum, result) => sum + result.auditRows, 0),
        results,
      },
      null,
      2,
    ),
  );
}
