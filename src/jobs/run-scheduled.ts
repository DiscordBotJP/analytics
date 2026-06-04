import "dotenv/config";
import { parseScheduledJobIds, parseScheduledJobProfile, runScheduledJobs } from "@/lib/scheduled-jobs";

void main();

async function main() {
  const profile = parseScheduledJobProfile(process.argv[2] ?? process.env.SCHEDULED_JOB_PROFILE);
  const jobs = parseScheduledJobIds(process.env.SCHEDULED_JOBS);
  const report = await runScheduledJobs({ profile, jobs });

  console.log(JSON.stringify(report, null, 2));

  if (report.jobs.some((job) => job.status === "failed")) {
    process.exitCode = 1;
  }
}
