import { sendDueAnomalyAlerts } from "@/lib/alerts";
import { backfillInstalledGuildAuditLogs } from "@/lib/audit-backfill";
import { sendDueGuildOperatingBriefs } from "@/lib/brief-delivery";
import { updateDueGuildCounters } from "@/lib/counter-updates";
import { sendDueCustomMonitorAlerts } from "@/lib/custom-monitors";
import { rebuildInstalledGuildDailyRollups } from "@/lib/daily-rollups";
import { sendDueGuildDigests } from "@/lib/digest";
import { materializeAllGuildInsights } from "@/lib/insight-engine";
import { sendDueKpiTargetAlerts } from "@/lib/kpi-target-alerts";
import { getPrisma } from "@/lib/prisma";

export const SCHEDULED_JOB_PROFILES = ["frequent", "maintenance", "all"] as const;
export const SCHEDULED_JOB_IDS = [
  "insights",
  "alerts",
  "targets",
  "monitors",
  "briefs",
  "digests",
  "counters",
  "rollups",
  "audit_backfill",
] as const;

export type ScheduledJobProfile = (typeof SCHEDULED_JOB_PROFILES)[number];
export type ScheduledJobId = (typeof SCHEDULED_JOB_IDS)[number];

export type ScheduledJobRun = {
  id: ScheduledJobId;
  label: string;
  status: "completed" | "failed";
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  summary?: Record<string, unknown>;
  error?: string;
};

export type ScheduledJobReport = {
  profile: ScheduledJobProfile;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  jobs: ScheduledJobRun[];
};

type ScheduledJobDefinition = {
  id: ScheduledJobId;
  label: string;
  run: () => Promise<Record<string, unknown>>;
};

const FREQUENT_JOBS: ScheduledJobId[] = [
  "insights",
  "alerts",
  "targets",
  "monitors",
  "briefs",
  "digests",
  "counters",
];
const MAINTENANCE_JOBS: ScheduledJobId[] = ["rollups", "audit_backfill"];

const JOBS: Record<ScheduledJobId, ScheduledJobDefinition> = {
  insights: {
    id: "insights",
    label: "Saved insight generation",
    run: async () => {
      const results = await materializeAllGuildInsights();
      return {
        guilds: results.length,
        created: results.reduce((sum, result) => sum + result.created, 0),
        skipped: results.reduce((sum, result) => sum + result.skipped, 0),
      };
    },
  },
  alerts: {
    id: "alerts",
    label: "Anomaly alert delivery",
    run: async () => summarizeSendResults(await sendDueAnomalyAlerts()),
  },
  targets: {
    id: "targets",
    label: "KPI target alert delivery",
    run: async () => summarizeSendResults(await sendDueKpiTargetAlerts()),
  },
  monitors: {
    id: "monitors",
    label: "Custom monitor alert delivery",
    run: async () => summarizeSendResults(await sendDueCustomMonitorAlerts()),
  },
  briefs: {
    id: "briefs",
    label: "Operating brief delivery",
    run: async () => summarizeSendResults(await sendDueGuildOperatingBriefs()),
  },
  digests: {
    id: "digests",
    label: "Digest delivery",
    run: async () => summarizeSendResults(await sendDueGuildDigests()),
  },
  counters: {
    id: "counters",
    label: "Discord stat counter updates",
    run: async () => {
      const results = await updateDueGuildCounters();
      return {
        guilds: results.length,
        updated: results.reduce((sum, result) => sum + result.updated, 0),
        skipped: results.reduce((sum, result) => sum + result.skipped, 0),
        failed: results.reduce((sum, result) => sum + result.failed, 0),
      };
    },
  },
  rollups: {
    id: "rollups",
    label: "Daily rollup rebuild",
    run: async () => {
      const days = process.env.ROLLUP_DAYS ? Number(process.env.ROLLUP_DAYS) : undefined;
      const results = await rebuildInstalledGuildDailyRollups({ days });
      return {
        guilds: results.length,
        completed: results.filter((result) => result.status === "completed").length,
        skipped: results.filter((result) => result.status === "skipped").length,
        failed: results.filter((result) => result.status === "failed").length,
        channelRows: results.reduce((sum, result) => sum + result.channelRows, 0),
        memberRows: results.reduce((sum, result) => sum + result.memberRows, 0),
        inviteRows: results.reduce((sum, result) => sum + result.inviteRows, 0),
      };
    },
  },
  audit_backfill: {
    id: "audit_backfill",
    label: "Audit Log backfill",
    run: async () => {
      const results = await backfillInstalledGuildAuditLogs();
      return {
        guilds: results.length,
        completed: results.filter((result) => result.status === "completed").length,
        skipped: results.filter((result) => result.status === "skipped").length,
        failed: results.filter((result) => result.status === "failed").length,
        fetched: results.reduce((sum, result) => sum + result.fetched, 0),
        created: results.reduce((sum, result) => sum + result.created, 0),
        existing: results.reduce((sum, result) => sum + result.existing, 0),
      };
    },
  },
};

export async function runScheduledJobs(input: { profile?: ScheduledJobProfile; jobs?: ScheduledJobId[] } = {}) {
  const profile = input.profile ?? "frequent";
  const startedAt = new Date();
  const ids = input.jobs ?? scheduledJobsForProfile(profile);
  const jobs: ScheduledJobRun[] = [];

  for (const id of ids) {
    const job = await runScheduledJob(JOBS[id]);
    await recordScheduledJobRun(profile, job);
    jobs.push(job);
  }

  const finishedAt = new Date();
  return {
    profile,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    jobs,
  } satisfies ScheduledJobReport;
}

export function parseScheduledJobProfile(value: string | undefined): ScheduledJobProfile {
  return SCHEDULED_JOB_PROFILES.includes(value as ScheduledJobProfile) ? value as ScheduledJobProfile : "frequent";
}

export function parseScheduledJobIds(value: string | undefined): ScheduledJobId[] | undefined {
  if (!value?.trim()) return undefined;
  const ids = value
    .split(",")
    .map((item) => item.trim())
    .filter((item): item is ScheduledJobId => SCHEDULED_JOB_IDS.includes(item as ScheduledJobId));
  return ids.length > 0 ? [...new Set(ids)] : undefined;
}

function scheduledJobsForProfile(profile: ScheduledJobProfile): ScheduledJobId[] {
  if (profile === "maintenance") return MAINTENANCE_JOBS;
  if (profile === "all") return [...FREQUENT_JOBS, ...MAINTENANCE_JOBS];
  return FREQUENT_JOBS;
}

async function runScheduledJob(definition: ScheduledJobDefinition): Promise<ScheduledJobRun> {
  const startedAt = new Date();
  try {
    const summary = await definition.run();
    const finishedAt = new Date();
    return {
      id: definition.id,
      label: definition.label,
      status: "completed",
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      summary,
    };
  } catch (error) {
    const finishedAt = new Date();
    return {
      id: definition.id,
      label: definition.label,
      status: "failed",
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      error: error instanceof Error ? error.message : "unknown",
    };
  }
}

async function recordScheduledJobRun(profile: ScheduledJobProfile, job: ScheduledJobRun) {
  await getPrisma().scheduledJobRun.create({
    data: {
      profile,
      jobId: job.id,
      label: job.label,
      status: job.status,
      durationMs: job.durationMs,
      summaryJson: JSON.stringify(job.summary ?? {}),
      error: job.error,
      startedAt: new Date(job.startedAt),
      finishedAt: new Date(job.finishedAt),
    },
  }).catch(() => undefined);
}

function summarizeSendResults(results: Array<{ status: string }>) {
  return {
    guilds: results.length,
    sent: results.filter((result) => result.status === "sent").length,
    skipped: results.filter((result) => result.status === "skipped").length,
    failed: results.filter((result) => result.status === "failed").length,
  };
}
