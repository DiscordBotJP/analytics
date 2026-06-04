import type { DataExportJob } from "@prisma/client";
import { EXPORT_KIND_LABELS, isExportKind, type ExportKind } from "@/lib/csv";
import { getPrisma } from "@/lib/prisma";

export type ExportRequester =
  | { type: "session"; id: string }
  | { type: "api_token"; id: string };

export type ExportJobSummary = {
  kind: ExportKind;
  kindLabel: string;
  windowDays: number | null;
  rowCount: number | null;
  actorLabel: string;
  statusLabel: string;
  fileName: string | null;
};

export async function recordDataExportJob(input: {
  guildId: string;
  requester: ExportRequester;
  kind: ExportKind;
  windowDays: number;
  rowCount: number;
  fileName: string;
}) {
  const prisma = getPrisma();
  return prisma.dataExportJob.create({
    data: {
      guildId: input.guildId,
      requestedBy: input.requester.id,
      requesterType: input.requester.type,
      kind: input.kind,
      format: "csv",
      windowDays: input.windowDays,
      rowCount: input.rowCount,
      status: "completed",
      fileName: input.fileName,
      path: `${input.kind}:${input.windowDays}`,
      completedAt: new Date(),
    },
  });
}

export async function listGuildDataExportJobs(guildId: string, take = 8) {
  const prisma = getPrisma();
  return prisma.dataExportJob.findMany({
    where: { guildId },
    orderBy: { createdAt: "desc" },
    take,
  });
}

export function summarizeDataExportJob(job: DataExportJob): ExportJobSummary {
  const legacy = parseLegacyPath(job.path);
  const kind = legacy.kind ?? (isExportKind(job.kind) ? job.kind : "daily");
  const windowDays = job.windowDays ?? legacy.windowDays;

  return {
    kind,
    kindLabel: EXPORT_KIND_LABELS[kind],
    windowDays,
    rowCount: job.rowCount,
    actorLabel: requesterLabel(job),
    statusLabel: statusLabel(job.status),
    fileName: job.fileName,
  };
}

function parseLegacyPath(path: string | null | undefined) {
  if (!path) return { kind: null, windowDays: null };
  const [kindPart, daysPart] = path.split(":");
  const windowDays = daysPart ? Number.parseInt(daysPart, 10) : Number.NaN;

  return {
    kind: isExportKind(kindPart) ? kindPart : null,
    windowDays: Number.isFinite(windowDays) ? windowDays : null,
  };
}

function requesterLabel(job: Pick<DataExportJob, "requestedBy" | "requesterType">) {
  const masked = maskIdentifier(job.requestedBy);
  if (job.requesterType === "api_token" || job.requesterType === "token") return `API token ${masked}`;
  return `Discord user ${masked}`;
}

function statusLabel(status: string) {
  if (status === "completed") return "Completed";
  if (status === "queued") return "Queued";
  if (status === "failed") return "Failed";
  return status;
}

function maskIdentifier(value: string) {
  if (value.length <= 8) return value;
  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}
