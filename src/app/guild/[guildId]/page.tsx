import Link from "next/link";
import type { DataExportJob, GuildCustomMonitor, OperationalAnnotation, SavedDashboardView } from "@prisma/client";
import { AlertTriangle, Bell, Bookmark, Bot, CalendarDays, CheckCircle2, CreditCard, Download, ExternalLink, FileDown, FileText, Filter, Lightbulb, LockKeyhole, Send, Settings, ShieldCheck, Trash2, X } from "lucide-react";
import { createAnnotation, removeAnnotation } from "@/app/actions/annotations";
import { revokeApiToken } from "@/app/actions/api-tokens";
import { openBillingPortal, startCheckout } from "@/app/actions/billing";
import { removeGuildCounter, saveGuildCounter } from "@/app/actions/counters";
import { removeGuildCustomMonitor, saveGuildCustomMonitor } from "@/app/actions/custom-monitors";
import { purgeOldAnalyticsData } from "@/app/actions/data-controls";
import { dismissInsight, generateInsights } from "@/app/actions/insights";
import { assignInviteCampaign, createInviteCampaign, removeInviteCampaign } from "@/app/actions/invite-campaigns";
import { removeGuildKpiTarget, saveGuildKpiTarget } from "@/app/actions/kpi-targets";
import { sendOperatingBriefNow } from "@/app/actions/operating-briefs";
import { createReportSnapshot, removeReportSnapshot } from "@/app/actions/report-snapshots";
import { createSavedView, removeSavedView } from "@/app/actions/saved-views";
import { updateGuildConfig } from "@/app/actions/settings";
import { ActivityChart, ActivityHeatmap, ChannelChart, RetentionChart } from "@/components/analytics-charts";
import { ApiTokenManager } from "@/components/api-token-manager";
import { AppShell } from "@/components/app-shell";
import { MetricCard } from "@/components/metric-card";
import { requireUser, assertGuildAccess } from "@/lib/auth-access";
import { getGuildAnalytics } from "@/lib/analytics";
import type { AnalyticsFilters } from "@/lib/analytics-filters";
import { analyticsFilterQuery, hasAnalyticsFilters, parseAnalyticsFilters } from "@/lib/analytics-filters";
import { ANNOTATION_CATEGORIES, ANNOTATION_CATEGORY_IDS, annotationDateLabel, listGuildAnnotations, type AnnotationCategory } from "@/lib/annotations";
import { listGuildApiUsageLogs, summarizeApiUsageLog, type ApiUsageLogWithToken } from "@/lib/api-usage";
import { getBotPermissionLabel, getDiscordCdnIcon, getDiscordInviteUrl } from "@/lib/discord";
import { COUNTER_METRICS, COUNTER_METRIC_IDS } from "@/lib/counters";
import {
  CUSTOM_MONITOR_METRICS,
  CUSTOM_MONITOR_METRIC_IDS,
  CUSTOM_MONITOR_OPERATORS,
  CUSTOM_MONITOR_OPERATOR_IDS,
  evaluateGuildCustomMonitors,
  formatCustomMonitorValue,
  isCustomMonitorMetric,
  isCustomMonitorOperator,
  listGuildCustomMonitors,
  type CustomMonitorEvaluation,
  type CustomMonitorMetric,
  type CustomMonitorOperator,
} from "@/lib/custom-monitors";
import { briefResultText, type BriefSendStatus } from "@/lib/brief-delivery";
import { DIGEST_FREQUENCIES, digestFrequencyLabel } from "@/lib/digest-config";
import {
  EVENT_EXPLORER_KINDS,
  getGuildEventExplorer,
  type EventExplorerEvent,
  type EventExplorerKind,
  type EventExplorerReport,
} from "@/lib/event-explorer";
import { listGuildDataExportJobs, summarizeDataExportJob } from "@/lib/export-history";
import {
  formatImpactDelta,
  formatImpactValue,
  getRecentAnnotationImpactReviews,
  type AnnotationImpactReview,
  type ImpactMetric,
} from "@/lib/impact-reviews";
import {
  buildForecastReport,
  formatForecastChange,
  formatForecastValue,
  type ForecastPoint,
  type ForecastReport,
  type ForecastRiskLevel,
} from "@/lib/forecasts";
import { listGuildInviteCampaignPerformance, type InviteCampaignPerformance } from "@/lib/invite-campaigns";
import { evaluateKpiTargets, KPI_TARGET_METRICS, KPI_TARGET_METRIC_IDS, type KpiTargetMetric, type KpiTargetResult } from "@/lib/kpi-targets";
import { buildCommunityMediaKit, type CommunityMediaKit, type MediaKitHighlight, type MediaKitMetric } from "@/lib/media-kit";
import { buildOperatingBrief, type OperatingBrief, type OperatingBriefItem, type OperatingBriefStatus } from "@/lib/operating-briefs";
import { getPlan, PLANS } from "@/lib/plans";
import {
  generateGuildPlaybooks,
  PLAYBOOK_CATEGORY_LABELS,
  playbookPriorityLabel,
  type GrowthPlaybook,
} from "@/lib/playbooks";
import { listGuildReportSnapshots, type ReportSnapshotWithSummary } from "@/lib/report-snapshots";
import { getGuildRetentionRisks, type RetentionRiskMember, type RetentionRiskReport } from "@/lib/retention-risks";
import {
  buildSegmentComparison,
  formatSegmentComparisonDelta,
  formatSegmentComparisonValue,
  type GuildSegmentComparison,
  type SegmentComparisonMetric,
} from "@/lib/segment-comparisons";
import {
  listGuildSavedViews,
  savedViewFilterSummary,
  savedViewFilters,
  savedViewHref,
  SAVED_VIEW_SECTIONS,
  SAVED_VIEW_SECTION_IDS,
  type SavedViewSection,
} from "@/lib/saved-views";
import {
  getGuildSetupReadiness,
  SETUP_STATUS_LABELS,
  type GuildSetupReadiness,
  type SetupReadinessItem,
  type SetupReadinessStatus,
} from "@/lib/setup-readiness";
import { compactNumber, formatHours, percent } from "@/lib/utils";
import { getPrisma } from "@/lib/prisma";

const DASHBOARD_WINDOW_OPTIONS = [7, 30, 90, 365, 1095] as const;

export default async function GuildPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<{
    billing?: string;
    days?: string;
    roleId?: string;
    channelId?: string;
    inviteCode?: string;
    campaignId?: string;
    eventKind?: string;
    eventQ?: string;
    eventUserId?: string;
    eventChannelId?: string;
  }>;
}) {
  const user = await requireUser();
  const { guildId } = await params;
  const query = await searchParams;
  const requestedDays = parseDashboardDays(query.days);
  const dashboardFilters = parseAnalyticsFilters(query);
  const eventKind = parseEventKind(query.eventKind);
  const access = await assertGuildAccess(user.id, guildId);
  const canManageGuild = "canManage" in access ? access.canManage : access.role !== "VIEWER";

  const [
    analytics,
    config,
    allGuildChannels,
    allGuildRoles,
    allGuildCounters,
    allGuildKpiTargets,
    customMonitors,
    customMonitorEvaluations,
    reportSnapshots,
    savedViews,
    annotations,
    impactReviews,
    exportJobs,
    subscription,
    integrationHealth,
    apiTokens,
    apiUsageLogs,
    auditEvents,
    recentAuditBackfillEvent,
    recentDailyRollupEvent,
    recentBriefDeliveryEvent,
    setupReadiness,
    retentionRisks,
    eventExplorer,
    savedInsights,
  ] = await Promise.all([
    getGuildAnalytics(guildId, requestedDays, dashboardFilters),
    getPrisma().guildConfig.findUnique({ where: { guildId } }),
    getPrisma().guildChannel.findMany({
      where: { guildId },
      orderBy: [{ type: "asc" }, { name: "asc" }],
      select: { id: true, name: true, type: true },
    }),
    getPrisma().guildRole.findMany({
      where: { guildId, managed: false },
      orderBy: [{ position: "desc" }, { name: "asc" }],
      select: { id: true, name: true, color: true },
    }),
    getPrisma().guildCounter.findMany({
      where: { guildId, enabled: true },
      orderBy: { metric: "asc" },
      select: {
        id: true,
        metric: true,
        channelId: true,
        nameTemplate: true,
        lastRenderedName: true,
        lastUpdatedAt: true,
      },
    }),
    getPrisma().guildKpiTarget.findMany({
      where: { guildId, enabled: true },
      orderBy: { metric: "asc" },
      select: {
        id: true,
        metric: true,
        targetValue: true,
        enabled: true,
      },
    }),
    listGuildCustomMonitors(guildId, 12),
    evaluateGuildCustomMonitors(guildId),
    listGuildReportSnapshots(guildId, 6),
    listGuildSavedViews(guildId, 8),
    listGuildAnnotations(guildId, 8),
    getRecentAnnotationImpactReviews(guildId, 3),
    listGuildDataExportJobs(guildId, 8),
    getPrisma().subscription.findUnique({ where: { guildId } }),
    getPrisma().guildIntegrationHealth.findUnique({ where: { guildId } }),
    getPrisma().apiToken.findMany({
      where: { guildId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        tokenPrefix: true,
        lastUsedAt: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
      },
    }),
    listGuildApiUsageLogs(guildId, 8),
    getPrisma().guildInstallEvent.findMany({
      where: { guildId },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    getPrisma().guildInstallEvent.findFirst({
      where: { guildId, eventType: { in: ["audit_backfill_completed", "audit_backfill_failed"] } },
      orderBy: { createdAt: "desc" },
      select: { eventType: true, createdAt: true, metadataJson: true },
    }),
    getPrisma().guildInstallEvent.findFirst({
      where: { guildId, eventType: { in: ["daily_rollup_completed", "daily_rollup_failed"] } },
      orderBy: { createdAt: "desc" },
      select: { eventType: true, createdAt: true, metadataJson: true },
    }),
    getPrisma().guildInstallEvent.findFirst({
      where: { guildId, eventType: { in: ["brief_sent", "brief_failed", "brief_send_requested"] } },
      orderBy: { createdAt: "desc" },
      select: { eventType: true, createdAt: true, metadataJson: true },
    }),
    getGuildSetupReadiness(guildId),
    getGuildRetentionRisks(guildId, 12),
    getGuildEventExplorer(guildId, {
      kind: eventKind,
      limit: 12,
      userId: query.eventUserId,
      channelId: query.eventChannelId,
      q: query.eventQ,
    }),
    getPrisma().insight.findMany({
      where: { guildId, dismissedAt: null },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
  ]);

  if (!analytics) {
    return (
      <AppShell userLabel={user.name ?? user.email ?? user.username}>
        <section className="rounded-lg border border-white/10 bg-white/[0.035] p-8">
          <h1 className="text-2xl font-semibold">サーバーを準備中です</h1>
          <p className="mt-3 text-sm text-[#aebec3]">Discord OAuth から取得したサーバー情報を同期できませんでした。</p>
          <Link href="/dashboard" className="mt-6 inline-flex text-sm font-semibold text-teal-300">
            ダッシュボードへ戻る
          </Link>
        </section>
      </AppShell>
    );
  }

  const icon = getDiscordCdnIcon(analytics.guild.id, analytics.guild.icon);
  const botConnected = Boolean(analytics.guild.botJoinedAt);
  const plan = getPlan(analytics.guild.plan);
  const inviteCampaigns = plan.limits.inviteCampaigns
    ? await listGuildInviteCampaignPerformance(analytics.guild.id, analytics.acquisition)
    : [];
  const activeFilters = analyticsFiltersFromResponse(analytics.filters);
  const segmentBaseline = hasAnalyticsFilters(activeFilters) ? await getGuildAnalytics(guildId, requestedDays) : null;
  const segmentComparison =
    segmentBaseline && segmentBaseline.planLimits.customSegments ? buildSegmentComparison(analytics, segmentBaseline) : null;
  const playbooks = generateGuildPlaybooks(analytics);
  const forecastReport = buildForecastReport(analytics);
  const missingPermissions = parseMissingPermissions(integrationHealth?.missingPermissionsJson ?? "[]");
  const ignoredChannelIds = parseStringArray(config?.ignoredChannelIdsJson ?? "[]");
  const ignoredChannelIdSet = new Set(ignoredChannelIds);
  const allowedRoleIds = parseStringArray(config?.allowedRoleIdsJson ?? "[]");
  const allowedRoleIdSet = new Set(allowedRoleIds);
  const countersByMetric = new Map(allGuildCounters.map((counter) => [counter.metric, counter]));
  const kpiTargetsByMetric = new Map(allGuildKpiTargets.map((target) => [target.metric, target]));
  const kpiTargetResults = evaluateKpiTargets(analytics, allGuildKpiTargets);
  const operatingBrief = buildOperatingBrief({
    analytics,
    forecast: forecastReport,
    playbooks,
    retentionRisks,
    customMonitorEvaluations,
    kpiTargets: kpiTargetResults,
  });
  const mediaKit = buildCommunityMediaKit(analytics);
  const kpiTargetResultsByMetric = new Map(kpiTargetResults.map((result) => [result.metric, result]));
  const kpiCurrentValues = new Map(
    KPI_TARGET_METRIC_IDS.map((metric) => [metric, KPI_TARGET_METRICS[metric].value(analytics)]),
  );
  const customMonitorEvaluationsById = new Map(customMonitorEvaluations.map((evaluation) => [evaluation.monitor.id, evaluation]));
  const auditBackfillStatus = recentAuditBackfillEvent
    ? recentAuditBackfillEvent.eventType === "audit_backfill_completed"
      ? "Synced"
      : "Failed"
    : "Not run";
  const dailyRollupStatus = recentDailyRollupEvent
    ? recentDailyRollupEvent.eventType === "daily_rollup_completed"
      ? "Fresh"
      : "Failed"
    : "Not run";

  return (
    <AppShell userLabel={user.name ?? user.email ?? user.username}>
      <div className="flex flex-col gap-6">
        {query.billing === "missing-stripe" ? (
          <Banner tone="amber" text="Stripe の環境変数が未設定です。STRIPE_SECRET_KEY と価格 ID を設定すると Checkout が有効になります。" />
        ) : null}
        {query.billing === "missing-customer" ? (
          <Banner tone="amber" text="Stripe customer がまだ作成されていません。先に Pro または Business の Checkout を完了してください。" />
        ) : null}
        {query.billing === "success" ? <Banner tone="teal" text="支払い情報を受け付けました。Webhook 反映後にプランが更新されます。" /> : null}

        <section className="flex flex-col gap-4 rounded-lg border border-white/10 bg-white/[0.035] p-5 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#132025] text-sm font-semibold text-teal-200">
              {icon ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={icon} alt="" className="h-full w-full object-cover" />
              ) : (
                analytics.guild.name.slice(0, 2)
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-teal-300">{analytics.guild.plan}</p>
              <h1 className="truncate text-2xl font-semibold">{analytics.guild.name}</h1>
              <p className="mt-1 text-sm text-[#aebec3]">
                {compactNumber(analytics.guild.memberCountEstimate)} members · {analytics.windowDays} days
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <WindowSelector currentDays={analytics.windowDays} guildId={analytics.guild.id} maxDays={plan.limits.historyDays} />
            {botConnected ? (
              <span className="inline-flex h-10 items-center gap-2 rounded-lg border border-teal-300/25 bg-teal-300/10 px-3 text-sm text-teal-100">
                <CheckCircle2 size={16} aria-hidden="true" />
                Bot 接続済み
              </span>
            ) : (
              <a
                href={getDiscordInviteUrl(analytics.guild.id)}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-sky-400 px-3 text-sm font-semibold text-slate-950 transition hover:bg-sky-300"
              >
                <Bot size={16} aria-hidden="true" />
                Bot を追加
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            )}
            <a
              href={`/api/guilds/${analytics.guild.id}/metrics?days=${analytics.windowDays}`}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/10 px-3 text-sm text-[#c8d7d3] transition hover:border-white/25 hover:bg-white/5"
            >
              <Download size={15} aria-hidden="true" />
              JSON
            </a>
            {plan.limits.exports ? (
              <a
                href={`/api/guilds/${analytics.guild.id}/export?days=${analytics.windowDays}&kind=daily`}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/10 px-3 text-sm text-[#c8d7d3] transition hover:border-white/25 hover:bg-white/5"
              >
                <FileDown size={15} aria-hidden="true" />
                CSV
              </a>
            ) : null}
          </div>
        </section>

        {!botConnected ? (
          <Banner tone="rose" text="Bot が未接続です。イベント収集、スラッシュコマンド、監査ログ分析は Bot 追加後に開始します。" />
        ) : null}
        {botConnected && missingPermissions.length > 0 ? (
          <Banner
            tone="amber"
            text={`Bot 権限が不足しています: ${missingPermissions.map(getBotPermissionLabel).join(", ")}。Discord 側で権限を更新してから /setup を実行してください。`}
          />
        ) : null}

        <Panel title="Collection Health">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-7">
            <IntegrationCheck
              detail={
                missingPermissions.length === 0
                  ? "required permissions present"
                  : missingPermissions.map(getBotPermissionLabel).join(", ")
              }
              label="Bot permissions"
              status={integrationHealth ? (missingPermissions.length === 0 ? "Ready" : "Needs action") : "Unknown"}
              tone={integrationHealth ? (missingPermissions.length === 0 ? "teal" : "amber") : "neutral"}
            />
            <IntegrationCheck
              detail="join/leave, onboarding, invite attribution"
              label="Members intent"
              status={integrationHealth?.guildMembersIntentEnabled ? "Enabled" : "Disabled"}
              tone={integrationHealth?.guildMembersIntentEnabled ? "teal" : "amber"}
            />
            <IntegrationCheck
              detail="metadata-only mode by default"
              label="Message content"
              status={integrationHealth?.messageContentIntentEnabled ? "Enabled" : "Off"}
              tone={integrationHealth?.messageContentIntentEnabled ? "amber" : "teal"}
            />
            <IntegrationCheck
              detail={integrationHealth?.lastInviteSyncError ?? "invite code acquisition quality"}
              label="Invite sync"
              status={integrationHealth?.inviteSyncStatus ?? "unknown"}
              tone={integrationHealth?.inviteSyncStatus === "ok" ? "teal" : "amber"}
            />
            <IntegrationCheck
              detail={integrationHealth?.lastCheckedAt ? integrationHealth.lastCheckedAt.toLocaleString("ja-JP") : "run /setup in Discord"}
              label="Audit logs"
              status={integrationHealth?.auditLogStatus ?? "unknown"}
              tone={integrationHealth?.auditLogStatus === "ready" ? "teal" : "amber"}
            />
            <IntegrationCheck
              detail={auditBackfillEventDetail(recentAuditBackfillEvent)}
              label="Audit backfill"
              status={auditBackfillStatus}
              tone={recentAuditBackfillEvent?.eventType === "audit_backfill_completed" ? "teal" : recentAuditBackfillEvent ? "amber" : "neutral"}
            />
            <IntegrationCheck
              detail={dailyRollupEventDetail(recentDailyRollupEvent)}
              label="Daily rollups"
              status={dailyRollupStatus}
              tone={recentDailyRollupEvent?.eventType === "daily_rollup_completed" ? "teal" : recentDailyRollupEvent ? "amber" : "neutral"}
            />
          </div>
        </Panel>

        <SetupReadinessPanel readiness={setupReadiness} />

        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard label="Health Score" value={`${analytics.healthScore}/100`} detail="成長、維持率、参加、モデレーションの合成指標" />
          <MetricCard label="Messages" value={compactNumber(analytics.totals.messages)} detail="本文は保存せずイベントとして集計" tone="sky" />
          <MetricCard label="Active Members" value={compactNumber(analytics.totals.activeMembers)} detail={`新規活性化 ${percent(analytics.totals.activationRate)}`} tone="amber" />
          <MetricCard label="Voice" value={formatHours(analytics.totals.voiceSeconds)} detail={`D7 維持率 ${percent(analytics.totals.d7Retention)}`} tone="rose" />
        </section>

        <OperatingBriefPanel brief={operatingBrief} />

        <MediaKitPanel mediaKit={mediaKit} />

        <SegmentFiltersPanel
          activeFilters={activeFilters}
          campaigns={inviteCampaigns}
          channels={allGuildChannels}
          comparison={segmentComparison}
          currentDays={analytics.windowDays}
          enabled={plan.limits.customSegments}
          guildId={analytics.guild.id}
          roles={allGuildRoles}
        />

        <KpiTargetsPanel
          enabled={plan.limits.kpiTargets}
          guildId={analytics.guild.id}
          currentValues={kpiCurrentValues}
          results={kpiTargetResults}
          resultsByMetric={kpiTargetResultsByMetric}
          targetsByMetric={kpiTargetsByMetric}
        />

        <CustomMonitorsPanel
          canManageGuild={canManageGuild}
          enabled={plan.limits.customMonitors}
          evaluationsById={customMonitorEvaluationsById}
          guildId={analytics.guild.id}
          limit={plan.limits.customMonitorLimit}
          maxWindowDays={plan.limits.historyDays}
          monitors={customMonitors}
        />

        <ReportSnapshotsPanel
          canManageGuild={canManageGuild}
          currentDays={analytics.windowDays}
          enabled={plan.limits.reportSnapshots}
          guildId={analytics.guild.id}
          limit={plan.limits.reportSnapshotLimit}
          snapshots={reportSnapshots}
        />

        <SavedViewsPanel
          activeFilters={activeFilters}
          canManageGuild={canManageGuild}
          campaigns={inviteCampaigns}
          channels={allGuildChannels}
          currentDays={analytics.windowDays}
          enabled={plan.limits.savedViews}
          eventExplorerEnabled={plan.limits.eventExplorer}
          guildId={analytics.guild.id}
          limit={plan.limits.savedViewLimit}
          roles={allGuildRoles}
          views={savedViews}
        />

        <Panel title="Weekly Change">
          {plan.limits.weeklyComparison ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <ComparisonCard label="Messages" metric={analytics.weeklyComparison.messages} valueLabel={compactNumber(analytics.weeklyComparison.messages.current)} />
              <ComparisonCard label="Active member-days" metric={analytics.weeklyComparison.activeMembers} valueLabel={compactNumber(analytics.weeklyComparison.activeMembers.current)} />
              <ComparisonCard label="Voice hours" metric={analytics.weeklyComparison.voiceHours} valueLabel={`${analytics.weeklyComparison.voiceHours.current}h`} />
              <ComparisonCard label="Joins" metric={analytics.weeklyComparison.joins} valueLabel={compactNumber(analytics.weeklyComparison.joins.current)} />
              <ComparisonCard label="Moderation" metric={analytics.weeklyComparison.moderationActions} valueLabel={compactNumber(analytics.weeklyComparison.moderationActions.current)} />
            </div>
          ) : (
            <Locked text="Weekly comparison is available on Pro and Business." />
          )}
        </Panel>

        <ForecastsPanel report={forecastReport} />

        <PlaybooksPanel enabled={plan.limits.playbooks} playbooks={playbooks} />

        <ImpactReviewsPanel enabled={impactReviews.allowed} reviews={impactReviews.reviews} />

        <AnnotationsPanel
          annotations={annotations}
          canManageGuild={canManageGuild}
          enabled={plan.limits.annotations}
          guildId={analytics.guild.id}
          limit={plan.limits.annotationLimit}
        />

        <section className="grid gap-4 xl:grid-cols-[1.3fr_0.7fr]">
          <Panel id="activity" title="Activity">
            <ActivityChart data={analytics.daily} />
          </Panel>
          <Panel title="Insights">
            <form action={generateInsights} className="mb-4">
              <input type="hidden" name="guildId" value={analytics.guild.id} />
              <button
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-teal-300/25 px-3 text-sm text-teal-100 transition hover:bg-teal-300/10"
                type="submit"
              >
                <Lightbulb size={14} aria-hidden="true" />
                Generate saved insights
              </button>
            </form>
            {savedInsights.length > 0 ? (
              <div className="mb-4 space-y-3">
                {savedInsights.map((insight) => (
                  <article className="rounded-lg border border-teal-300/20 bg-teal-300/10 p-3" key={insight.id}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <SeverityDot severity={insight.severity} />
                          <h3 className="text-sm font-semibold">{insight.title}</h3>
                        </div>
                        <p className="mt-1 text-sm leading-6 text-[#c8d7d3]">{insight.body}</p>
                        <p className="mt-2 text-xs text-[#8fa3ad]">
                          {insight.type} · impact {insight.impactScore} · {insight.createdAt.toLocaleDateString("ja-JP")}
                        </p>
                      </div>
                      <form action={dismissInsight}>
                        <input type="hidden" name="guildId" value={analytics.guild.id} />
                        <input type="hidden" name="insightId" value={insight.id} />
                        <button
                          className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-[#c8d7d3] transition hover:border-white/25 hover:bg-white/5"
                          title="Dismiss insight"
                          type="submit"
                        >
                          <X size={14} aria-hidden="true" />
                          <span className="sr-only">Dismiss insight</span>
                        </button>
                      </form>
                    </div>
                  </article>
                ))}
              </div>
            ) : null}
            <div className="space-y-3">
              {analytics.insights.map((insight) => (
                <article className="rounded-lg border border-white/10 bg-[#071012] p-3" key={insight.title}>
                  <div className="flex items-start gap-2">
                    <AlertTriangle className={severityClass(insight.severity)} size={16} aria-hidden="true" />
                    <div>
                      <h3 className="text-sm font-semibold">{insight.title}</h3>
                      <p className="mt-1 text-sm leading-6 text-[#aebec3]">{insight.body}</p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </Panel>
        </section>

        <section className="grid gap-4 xl:grid-cols-2">
          <Panel id="channels" title="Channel Mix">
            {analytics.channels.length > 0 ? (
              <>
                <ChannelChart data={analytics.channels} />
                {plan.limits.drilldowns ? (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[560px] text-left text-sm">
                      <thead className="text-xs uppercase text-[#8fa3ad]">
                        <tr className="border-b border-white/10">
                          <th className="py-2 pr-3 font-medium">Channel</th>
                          <th className="px-3 py-2 font-medium">Messages</th>
                          <th className="px-3 py-2 font-medium">Active</th>
                          <th className="px-3 py-2 font-medium">Voice</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics.channels.slice(0, 6).map((channel) => (
                          <tr className="border-b border-white/5" key={channel.id}>
                            <td className="py-2 pr-3">
                              <Link className="font-semibold text-teal-200 hover:text-teal-100" href={`/guild/${analytics.guild.id}/channels/${channel.id}`}>
                                #{channel.name}
                              </Link>
                            </td>
                            <td className="px-3 py-2 text-[#d7e8e4]">{compactNumber(channel.messages)}</td>
                            <td className="px-3 py-2 text-[#d7e8e4]">{compactNumber(channel.activeMembers)}</td>
                            <td className="px-3 py-2 text-[#d7e8e4]">{channel.voiceHours}h</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="mt-4">
                    <Locked text="Channel and member drilldowns are available on Pro and Business." />
                  </div>
                )}
              </>
            ) : (
              <EmptyState text="チャンネル別の活動データはまだありません。" />
            )}
          </Panel>
          <Panel id="retention" title="Retention Cohorts">
            {analytics.retention.length > 0 ? (
              <>
                <RetentionChart data={analytics.retention} />
                {plan.limits.drilldowns ? (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[520px] text-left text-sm">
                      <thead className="text-xs uppercase text-[#8fa3ad]">
                        <tr className="border-b border-white/10">
                          <th className="py-2 pr-3 font-medium">Cohort</th>
                          <th className="px-3 py-2 font-medium">Joined</th>
                          <th className="px-3 py-2 font-medium">Activated</th>
                          <th className="px-3 py-2 font-medium">D7</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics.retention.slice(-6).map((cohort) => (
                          <tr className="border-b border-white/5" key={cohort.weekStart}>
                            <td className="py-2 pr-3">
                              <Link className="font-semibold text-teal-200 hover:text-teal-100" href={`/guild/${analytics.guild.id}/cohorts/${cohort.weekStart}`}>
                                {cohort.label}
                              </Link>
                            </td>
                            <td className="px-3 py-2 text-[#d7e8e4]">{compactNumber(cohort.joined)}</td>
                            <td className="px-3 py-2 text-[#d7e8e4]">{percent(cohort.activated)}</td>
                            <td className="px-3 py-2 text-[#d7e8e4]">{percent(cohort.day7)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="mt-4">
                    <Locked text="Cohort drilldowns are available on Pro and Business." />
                  </div>
                )}
              </>
            ) : (
              <EmptyState text="維持率コホートは Guild Members Intent または参加イベント収集後に表示されます。" />
            )}
          </Panel>
        </section>

        <Panel id="roles" title="Role Segments">
          {!plan.limits.roleSegments ? (
            <Locked text="Role segment analytics is available on Pro and Business." />
          ) : analytics.roles.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="text-xs uppercase text-[#8fa3ad]">
                  <tr className="border-b border-white/10">
                    <th className="py-2 pr-3 font-medium">Role</th>
                    <th className="px-3 py-2 font-medium">Members</th>
                    <th className="px-3 py-2 font-medium">Active</th>
                    <th className="px-3 py-2 font-medium">Messages</th>
                    <th className="px-3 py-2 font-medium">Voice</th>
                    <th className="px-3 py-2 font-medium">Activation</th>
                    <th className="px-3 py-2 font-medium">D7</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.roles.map((role) => (
                    <tr className="border-b border-white/5" key={role.id}>
                      <td className="py-2 pr-3">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: roleColor(role.color) }} />
                          <span className="truncate text-[#d7e8e4]">{role.name}</span>
                        </span>
                      </td>
                      <td className="px-3 py-2 text-[#d7e8e4]">{compactNumber(role.members)}</td>
                      <td className="px-3 py-2 text-[#d7e8e4]">{compactNumber(role.activeMembers)}</td>
                      <td className="px-3 py-2 text-[#d7e8e4]">{compactNumber(role.messages)}</td>
                      <td className="px-3 py-2 text-[#d7e8e4]">{role.voiceHours}h</td>
                      <td className="px-3 py-2 text-[#d7e8e4]">{percent(role.activationRate)}</td>
                      <td className="px-3 py-2 text-[#d7e8e4]">{percent(role.d7Retention)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState text="ロール別分析は Guild Members Intent が有効で、Bot がメンバーロールを同期すると表示されます。" />
          )}
        </Panel>

        <section className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
          <Panel title="Activity Heatmap">
            <ActivityHeatmap data={analytics.heatmap} />
            <p className="mt-3 text-xs text-[#8fa3ad]">
              Timezone: {config?.timezone ?? "Asia/Tokyo"}. Darker cells indicate higher message concentration.
            </p>
          </Panel>

          <Panel title="Onboarding Funnel">
            <div className="space-y-3">
              <FunnelRow label="Joined" value={analytics.onboarding.joined} total={analytics.onboarding.joined} />
              <FunnelRow label="Activated" value={analytics.onboarding.activated} total={analytics.onboarding.joined} tone="teal" />
              <FunnelRow label="First message" value={analytics.onboarding.messageActivated} total={analytics.onboarding.joined} tone="sky" />
              <FunnelRow label="First voice" value={analytics.onboarding.voiceActivated} total={analytics.onboarding.joined} tone="amber" />
              <FunnelRow label="Silent" value={analytics.onboarding.silent} total={analytics.onboarding.joined} tone="rose" />
            </div>
            <div className="mt-4 rounded-lg border border-white/10 bg-[#071012] p-3 text-sm text-[#aebec3]">
              Median time to first action:{" "}
              <span className="font-semibold text-[#e6f4f1]">
                {analytics.onboarding.medianTimeToFirstActionHours === null
                  ? "not enough data"
                  : `${analytics.onboarding.medianTimeToFirstActionHours}h`}
              </span>
            </div>
          </Panel>
        </section>

        {retentionRisks ? <RetentionRiskPanel report={retentionRisks} /> : null}

        <section className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
          <Panel id="acquisition" title="Acquisition">
            {analytics.acquisition.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="text-xs uppercase text-[#8fa3ad]">
                    <tr className="border-b border-white/10">
                      <th className="py-2 pr-3 font-medium">Invite</th>
                      <th className="px-3 py-2 font-medium">Campaign</th>
                      <th className="px-3 py-2 font-medium">Joins</th>
                      <th className="px-3 py-2 font-medium">Activation</th>
                      <th className="px-3 py-2 font-medium">D7</th>
                      <th className="px-3 py-2 font-medium">Inviter</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.acquisition.map((invite) => (
                      <tr className="border-b border-white/5" key={invite.code}>
                        <td className="py-2 pr-3 font-mono text-xs text-teal-200">{invite.code}</td>
                        <td className="px-3 py-2">
                          {plan.limits.inviteCampaigns ? (
                            <InviteCampaignAssignment
                              campaignId={invite.campaignId}
                              campaigns={inviteCampaigns}
                              canManage={canManageGuild}
                              guildId={analytics.guild.id}
                              inviteCode={invite.code}
                            />
                          ) : (
                            <span className="text-xs text-[#8fa3ad]">Pro</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-[#d7e8e4]">{invite.joins}</td>
                        <td className="px-3 py-2 text-[#d7e8e4]">{percent(invite.activationRate)}</td>
                        <td className="px-3 py-2 text-[#d7e8e4]">{percent(invite.d7Retention)}</td>
                        <td className="px-3 py-2 font-mono text-xs text-[#8fa3ad]">{invite.inviterId ?? "unknown"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState text="招待リンク別の流入データは Guild Members Intent と invite 権限が有効になると表示されます。" />
            )}
          </Panel>

          <Panel title="Growth Quality">
            {plan.limits.inviteCampaigns ? (
              <InviteCampaignPanel
                campaigns={inviteCampaigns}
                canManage={canManageGuild}
                guildId={analytics.guild.id}
                limit={plan.limits.inviteCampaignLimit}
              />
            ) : (
              <Locked text="Invite campaigns are available on Pro and Business." />
            )}
          </Panel>
        </section>

        <section className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
          <Panel id="moderation" title="Moderation Ops">
            {!plan.limits.moderationOps ? (
              <Locked text="Moderation operations analytics is available on Pro and Business." />
            ) : analytics.moderation.actions.length > 0 ? (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <ModerationStat label="Actions" value={compactNumber(analytics.totals.moderationActions)} />
                  <ModerationStat label="Reason rate" value={percent(analytics.moderation.reasonRate)} />
                  <ModerationStat label="High risk" value={compactNumber(analytics.moderation.highRiskActions)} />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-sm">
                    <thead className="text-xs uppercase text-[#8fa3ad]">
                      <tr className="border-b border-white/10">
                        <th className="py-2 pr-3 font-medium">Action</th>
                        <th className="px-3 py-2 font-medium">Count</th>
                        <th className="px-3 py-2 font-medium">Reasoned</th>
                        <th className="px-3 py-2 font-medium">Latest</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.moderation.actions.map((action) => (
                        <tr className="border-b border-white/5" key={action.actionType}>
                          <td className="py-2 pr-3 font-mono text-xs text-teal-200">{action.actionType}</td>
                          <td className="px-3 py-2 text-[#d7e8e4]">{action.count}</td>
                          <td className="px-3 py-2 text-[#d7e8e4]">{percent(action.reasonRate)}</td>
                          <td className="px-3 py-2 text-xs text-[#8fa3ad]">{new Date(action.latestAt).toLocaleDateString("ja-JP")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <EmptyState text="監査ログ分析は View Audit Log 権限があり、モデレーションイベントを収集すると表示されます。" />
            )}
          </Panel>

          <Panel title="Moderator Load">
            {!plan.limits.moderationOps ? (
              <Locked text="Moderator load analytics is available on Pro and Business." />
            ) : analytics.moderation.moderators.length > 0 ? (
              <div className="space-y-3">
                {analytics.moderation.moderators.map((moderator) => (
                  <div className="rounded-lg border border-white/10 bg-[#071012] p-3" key={moderator.executorId}>
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-xs text-[#d7e8e4]">{moderator.executorId}</span>
                      <span className="text-xs text-[#8fa3ad]">{moderator.actions} actions</span>
                    </div>
                    <div className="mt-3 flex items-center gap-2 text-xs text-[#aebec3]">
                      <ShieldCheck size={14} className="text-teal-300" aria-hidden="true" />
                      Reason rate {percent(moderator.reasonRate)}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState text="モデレーター別の負荷は executor 情報付きの audit log が入ると表示されます。" />
            )}
          </Panel>
        </section>

        <section className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
          <Panel title="Billing">
            {!canManageGuild ? (
              <Locked text="Billing management requires Manage Server." />
            ) : (
              <>
            <div className="mb-4 rounded-lg border border-white/10 bg-[#071012] p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm text-[#aebec3]">Subscription</p>
                  <p className="mt-1 text-lg font-semibold">
                    {analytics.guild.plan} · {subscription?.status ?? "NONE"}
                  </p>
                  <p className="mt-1 text-xs text-[#8fa3ad]">
                    {subscription?.currentPeriodEnd
                      ? `Current period ends ${new Date(subscription.currentPeriodEnd).toLocaleDateString("ja-JP")}`
                      : "No paid billing period yet"}
                    {subscription?.cancelAtPeriodEnd ? " · cancel scheduled" : ""}
                  </p>
                </div>
                <form action={openBillingPortal}>
                  <input type="hidden" name="guildId" value={analytics.guild.id} />
                  <button
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-white/10 px-3 text-sm text-[#d7e8e4] transition hover:border-white/25 hover:bg-white/5"
                    type="submit"
                  >
                    <CreditCard size={15} aria-hidden="true" />
                    Portal
                  </button>
                </form>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-1">
              {Object.values(PLANS).map((plan) => (
                <form action={startCheckout} className="rounded-lg border border-white/10 bg-[#071012] p-4" key={plan.id}>
                  <input type="hidden" name="guildId" value={analytics.guild.id} />
                  <input type="hidden" name="plan" value={plan.id} />
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="font-semibold">{plan.name}</h3>
                      <p className="mt-1 text-sm text-[#aebec3]">{plan.price}</p>
                    </div>
                    {analytics.guild.plan === plan.id ? (
                      <span className="rounded-md border border-teal-300/25 bg-teal-300/10 px-2 py-1 text-xs text-teal-100">Current</span>
                    ) : null}
                  </div>
                  <ul className="mt-3 space-y-1 text-xs leading-5 text-[#aebec3]">
                    <li>{plan.limits.historyDays} 日履歴</li>
                    <li>{plan.limits.aiInsightsPerWeek} insights / week</li>
                    <li>{plan.limits.operatingBriefs ? "Weekly operating briefs" : "Operating briefs locked"}</li>
                    <li>{plan.limits.mediaKit ? "Community Media Kit" : "Media Kit locked"}</li>
                    <li>{plan.limits.drilldowns ? "Channel/member drilldowns" : "Drilldowns locked"}</li>
                    <li>{plan.limits.weeklyComparison ? "Weekly comparison" : "Weekly comparison locked"}</li>
                    <li>{plan.limits.reportSnapshots ? "Report snapshots" : "Snapshots locked"}</li>
                    <li>{plan.limits.customMonitors ? `${plan.limits.customMonitorLimit} custom monitors` : "Custom monitors locked"}</li>
                    <li>{plan.limits.savedViews ? "Saved views" : "Saved views locked"}</li>
                    <li>{plan.limits.customSegments ? "Custom segments" : "Segments locked"}</li>
                    <li>{plan.limits.annotations ? "Operational annotations" : "Annotations locked"}</li>
                    <li>{plan.limits.playbooks ? `${plan.limits.playbookLimit} growth playbooks` : "Playbooks locked"}</li>
                    <li>{plan.limits.retentionRisk ? "Retention risk reporting" : "Retention risks locked"}</li>
                    <li>{plan.limits.roleSegments ? "Role segments" : "Role segments locked"}</li>
                    <li>{plan.limits.moderationOps ? "Moderation ops" : "Moderation ops locked"}</li>
                    <li>{plan.limits.exports ? "CSV export" : "Export locked"}</li>
                    <li>{plan.limits.apiAccess ? `${plan.limits.apiRequestsPerMinute} req/min Business API` : "Business API locked"}</li>
                    <li>{plan.limits.eventExplorer ? "Event Explorer API" : "Event Explorer locked"}</li>
                  </ul>
                  {plan.id !== "FREE" ? (
                    <button
                      type="submit"
                      className="mt-4 h-9 w-full rounded-lg bg-teal-400 px-3 text-sm font-semibold text-slate-950 transition hover:bg-teal-300"
                    >
                      Upgrade
                    </button>
                  ) : (
                    <div className="mt-4 flex h-9 items-center justify-center rounded-lg border border-white/10 text-sm text-[#8fa3ad]">
                      Included
                    </div>
                  )}
                </form>
              ))}
            </div>
              </>
            )}
          </Panel>

          <Panel id="settings" title="Settings">
            {!canManageGuild ? (
              <Locked text="Settings management requires Manage Server." />
            ) : (
            <form action={updateGuildConfig} className="grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="guildId" value={analytics.guild.id} />
              <Field label="Timezone" name="timezone" defaultValue={config?.timezone ?? "Asia/Tokyo"} />
              <Field label="Locale" name="locale" defaultValue={config?.locale ?? "ja-JP"} />
              <Field
                label="Retention days"
                name="retentionWindowDays"
                type="number"
                min={7}
                max={analytics.planLimits.historyDays}
                defaultValue={String(config?.retentionWindowDays ?? 30)}
              />
              <Field
                label="Onboarding days"
                name="onboardingWindowDays"
                type="number"
                min={1}
                max={30}
                defaultValue={String(config?.onboardingWindowDays ?? 7)}
              />
              <label className="flex items-center gap-3 rounded-lg border border-white/10 bg-[#071012] px-3 py-3 text-sm text-[#d7e8e4]">
                <input name="aiInsightsEnabled" type="checkbox" defaultChecked={config?.aiInsightsEnabled ?? true} />
                AI insights
              </label>
              <label className="flex items-center gap-3 rounded-lg border border-white/10 bg-[#071012] px-3 py-3 text-sm text-[#d7e8e4]">
                <input name="anomalyDetectionEnabled" type="checkbox" defaultChecked={config?.anomalyDetectionEnabled ?? true} />
                Anomaly alerts
              </label>
              <Field label="Insights/alerts channel ID" name="insightChannelId" defaultValue={config?.insightChannelId ?? ""} />
              <label className={`block text-sm ${plan.limits.anomalyAlerts ? "" : "opacity-60"}`}>
                <span className="text-[#aebec3]">Digest frequency</span>
                {!plan.limits.anomalyAlerts ? (
                  <input type="hidden" name="digestFrequency" value={config?.digestFrequency ?? "weekly"} />
                ) : null}
                <select
                  className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#071012] px-3 text-[#e6f4f1]"
                  defaultValue={config?.digestFrequency ?? "weekly"}
                  disabled={!plan.limits.anomalyAlerts}
                  name="digestFrequency"
                >
                  {DIGEST_FREQUENCIES.map((frequency) => (
                    <option key={frequency.id} value={frequency.id}>
                      {frequency.label}
                    </option>
                  ))}
                </select>
              </label>
              <label
                className={`flex items-center gap-3 rounded-lg border border-white/10 bg-[#071012] px-3 py-3 text-sm text-[#d7e8e4] ${
                  plan.limits.anomalyAlerts ? "" : "opacity-60"
                }`}
              >
                <input
                  name="weeklyDigestEnabled"
                  type="checkbox"
                  disabled={!plan.limits.anomalyAlerts}
                  defaultChecked={plan.limits.anomalyAlerts && (config?.weeklyDigestEnabled ?? false)}
                />
                Discord digest
              </label>
              <div className="rounded-lg border border-white/10 bg-[#071012] px-3 py-3 text-sm text-[#aebec3]">
                <span className="flex items-center gap-2 text-[#d7e8e4]">
                  <Bell size={14} aria-hidden="true" />
                  Last {digestFrequencyLabel(config?.digestFrequency).toLowerCase()} digest
                </span>
                <span className="mt-1 block text-xs text-[#8fa3ad]">
                  {config?.lastDigestAt ? config.lastDigestAt.toLocaleString("ja-JP") : "not sent"}
                </span>
              </div>
              <div className="sm:col-span-2 rounded-lg border border-white/10 bg-[#071012] p-3">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-semibold text-[#d7e8e4]">Dashboard access roles</span>
                  <span className="text-xs text-[#8fa3ad]">{allowedRoleIds.length} selected</span>
                </div>
                {allGuildRoles.length > 0 ? (
                  <div className="mt-3 grid max-h-52 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                    {allGuildRoles.map((role) => (
                      <label
                        className="flex min-w-0 items-center gap-3 rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2 text-sm text-[#d7e8e4]"
                        key={role.id}
                      >
                        <input
                          defaultChecked={allowedRoleIdSet.has(role.id)}
                          name="allowedRoleIds"
                          type="checkbox"
                          value={role.id}
                        />
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: roleColor(role.color) }} />
                          <span className="truncate">{role.name}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-[#8fa3ad]">No roles synced yet. Run `/setup` after inviting the bot.</p>
                )}
                <p className="mt-3 text-xs leading-5 text-[#8fa3ad]">
                  Members with selected roles can view analytics after Discord login. Billing, API tokens, settings, and data deletion still require Manage Server.
                </p>
              </div>
              <div className="sm:col-span-2 rounded-lg border border-white/10 bg-[#071012] p-3">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-semibold text-[#d7e8e4]">Ignored channels</span>
                  <span className="text-xs text-[#8fa3ad]">{ignoredChannelIds.length} selected</span>
                </div>
                {allGuildChannels.length > 0 ? (
                  <div className="mt-3 grid max-h-56 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                    {allGuildChannels.map((channel) => (
                      <label
                        className="flex min-w-0 items-center gap-3 rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2 text-sm text-[#d7e8e4]"
                        key={channel.id}
                      >
                        <input
                          defaultChecked={ignoredChannelIdSet.has(channel.id)}
                          name="ignoredChannelIds"
                          type="checkbox"
                          value={channel.id}
                        />
                        <span className="min-w-0">
                          <span className="block truncate">#{channel.name}</span>
                          <span className="mt-0.5 block truncate font-mono text-xs text-[#8fa3ad]">{channel.type}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-[#8fa3ad]">No channels synced yet.</p>
                )}
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-teal-400 px-4 text-sm font-semibold text-slate-950 transition hover:bg-teal-300"
                >
                  <Settings size={15} aria-hidden="true" />
                  保存
                </button>
              </div>
            </form>
            )}
            {canManageGuild ? (
              <OperatingBriefDeliverySettings
                channelId={config?.insightChannelId ?? null}
                currentDays={analytics.windowDays}
                digestEnabled={config?.weeklyDigestEnabled ?? false}
                enabled={plan.limits.operatingBriefs}
                frequency={config?.digestFrequency ?? "weekly"}
                guildId={analytics.guild.id}
                lastEvent={recentBriefDeliveryEvent}
              />
            ) : null}
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-white/10 bg-[#071012] p-3 text-xs leading-5 text-[#aebec3]">
              <LockKeyhole className="mt-0.5 text-teal-300" size={14} aria-hidden="true" />
              Message content storage remains disabled unless explicitly changed in code and approved in Discord Developer Portal.
            </div>
          </Panel>
        </section>

        <Panel title="Stat Counters">
          {!canManageGuild ? (
            <Locked text="Stat counter management requires Manage Server." />
          ) : !plan.limits.statCounters ? (
            <Locked text="Discord stat counters are available on Pro and Business." />
          ) : allGuildChannels.length === 0 ? (
            <EmptyState text="カウンターに使うチャンネルは Bot がチャンネルを同期すると表示されます。`/setup` を実行してください。" />
          ) : (
            <div className="space-y-3">
              <p className="text-sm leading-6 text-[#aebec3]">
                Discord channel names can show key metrics. Updates are skipped when values do not change and are rate-limited for Discord API safety.
              </p>
              <div className="grid gap-3 xl:grid-cols-2">
                {COUNTER_METRIC_IDS.map((metric) => {
                  const counter = countersByMetric.get(metric);
                  return (
                    <div className="rounded-lg border border-white/10 bg-[#071012] p-3" key={metric}>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="font-semibold">{COUNTER_METRICS[metric].label}</h3>
                          <p className="mt-1 text-xs text-[#8fa3ad]">
                            {counter?.lastRenderedName
                              ? `${counter.lastRenderedName} · ${counter.lastUpdatedAt ? counter.lastUpdatedAt.toLocaleString("ja-JP") : "not updated"}`
                              : "Not configured"}
                          </p>
                        </div>
                        {counter ? (
                          <form action={removeGuildCounter}>
                            <input type="hidden" name="guildId" value={analytics.guild.id} />
                            <input type="hidden" name="metric" value={metric} />
                            <button className="h-8 rounded-lg border border-white/10 px-3 text-xs text-[#c8d7d3] transition hover:border-white/25 hover:bg-white/5" type="submit">
                              Remove
                            </button>
                          </form>
                        ) : null}
                      </div>
                      <form action={saveGuildCounter} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                        <input type="hidden" name="guildId" value={analytics.guild.id} />
                        <input type="hidden" name="metric" value={metric} />
                        <label className="block text-xs text-[#8fa3ad]">
                          Channel
                          <select
                            className="mt-1 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-sm text-[#e6f4f1]"
                            defaultValue={counter?.channelId ?? allGuildChannels[0]?.id}
                            name="channelId"
                          >
                            {allGuildChannels.map((channel) => (
                              <option key={channel.id} value={channel.id}>
                                #{channel.name} · {channel.type}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block text-xs text-[#8fa3ad]">
                          Template
                          <input
                            className="mt-1 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-sm text-[#e6f4f1]"
                            defaultValue={counter?.nameTemplate ?? COUNTER_METRICS[metric].defaultTemplate}
                            name="nameTemplate"
                          />
                        </label>
                        <button className="h-10 self-end rounded-lg bg-teal-400 px-4 text-sm font-semibold text-slate-950 transition hover:bg-teal-300" type="submit">
                          Save
                        </button>
                      </form>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Panel>

        <section className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
          <Panel title="Exports">
            {plan.limits.exports ? (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <ExportLink days={analytics.windowDays} filters={activeFilters} guildId={analytics.guild.id} kind="daily" label="Daily activity" />
                  <ExportLink days={analytics.windowDays} filters={activeFilters} guildId={analytics.guild.id} kind="channels" label="Channel mix" />
                  <ExportLink days={analytics.windowDays} filters={activeFilters} guildId={analytics.guild.id} kind="retention" label="Retention cohorts" />
                  <ExportLink days={analytics.windowDays} filters={activeFilters} guildId={analytics.guild.id} kind="invites" label="Invite acquisition" />
                  <ExportLink days={analytics.windowDays} filters={activeFilters} guildId={analytics.guild.id} kind="roles" label="Role segments" />
                  <ExportLink days={analytics.windowDays} filters={activeFilters} guildId={analytics.guild.id} kind="moderation" label="Moderation ops" />
                  <ExportLink days={analytics.windowDays} filters={activeFilters} guildId={analytics.guild.id} kind="weekly" label="Weekly change" />
                </div>
                <ExportHistory jobs={exportJobs} />
              </div>
            ) : (
              <Locked text="CSV export is available on Pro and Business." />
            )}
          </Panel>

          <Panel title="API Access">
            {!canManageGuild ? (
              <Locked text="API token management requires Manage Server." />
            ) : (
              <div className="space-y-4">
                <ApiTokenManager
                  apiTokens={apiTokens}
                  enabled={plan.limits.apiAccess}
                  guildId={analytics.guild.id}
                  revokeAction={revokeApiToken}
                />
                {plan.limits.apiAccess ? (
                  <ApiUsageHistory logs={apiUsageLogs} requestsPerMinute={plan.limits.apiRequestsPerMinute} />
                ) : null}
              </div>
            )}
          </Panel>
        </section>

        {eventExplorer ? (
          <EventExplorerPanel
            channels={allGuildChannels}
            currentDays={analytics.windowDays}
            report={eventExplorer}
          />
        ) : null}

        <section className="grid gap-4 xl:grid-cols-[0.8fr_1.2fr]">
          <Panel title="Data Controls">
            {!canManageGuild ? (
              <Locked text="Data deletion requires Manage Server." />
            ) : (
            <div className="space-y-4">
              <div className="rounded-lg border border-white/10 bg-[#071012] p-4 text-sm leading-6 text-[#aebec3]">
                Metadata-only storage is active. Retention purge removes raw message events, voice sessions, daily metrics, and audit log rows older than the configured retention window.
              </div>
              <form action={purgeOldAnalyticsData}>
                <input type="hidden" name="guildId" value={analytics.guild.id} />
                <button
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-rose-300/30 px-4 text-sm font-semibold text-rose-100 transition hover:bg-rose-300/10"
                  type="submit"
                >
                  <Trash2 size={15} aria-hidden="true" />
                  Purge old data
                </button>
              </form>
            </div>
            )}
          </Panel>

          <Panel title="Audit Trail">
            <div className="space-y-2">
              {auditEvents.map((event) => (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#071012] px-3 py-2 text-sm" key={event.id}>
                  <span className="font-mono text-xs text-[#c8d7d3]">{event.eventType}</span>
                  <span className="text-xs text-[#8fa3ad]">{event.createdAt.toLocaleString("ja-JP")}</span>
                </div>
              ))}
            </div>
          </Panel>
        </section>
      </div>
    </AppShell>
  );
}

function Panel({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section className="scroll-mt-24 rounded-lg border border-white/10 bg-white/[0.035] p-4" id={id}>
      <h2 className="mb-4 text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function WindowSelector({ currentDays, guildId, maxDays }: { currentDays: number; guildId: string; maxDays: number }) {
  return (
    <div className="flex h-10 items-center rounded-lg border border-white/10 bg-[#071012] p-1">
      {DASHBOARD_WINDOW_OPTIONS.map((days) => {
        const enabled = days <= maxDays;
        const currentIsPreset = DASHBOARD_WINDOW_OPTIONS.some((option) => option === currentDays);
        const active = currentDays === days || (!currentIsPreset && days === maxDays);
        const className = `inline-flex h-8 min-w-10 items-center justify-center rounded-md px-2 text-xs transition ${
          active
            ? "bg-teal-300 text-slate-950"
            : enabled
              ? "text-[#c8d7d3] hover:bg-white/10"
              : "cursor-not-allowed text-[#5f737b]"
        }`;

        if (!enabled) {
          return (
            <span className={className} key={days} title="Upgrade to unlock this history window">
              {days}d
            </span>
          );
        }

        return (
          <Link aria-current={active ? "page" : undefined} className={className} href={`/guild/${guildId}?days=${days}`} key={days}>
            {days}d
          </Link>
        );
      })}
    </div>
  );
}

function OperatingBriefPanel({ brief }: { brief: OperatingBrief }) {
  const critical = brief.risks.filter((item) => item.status === "critical").length;
  const watch = brief.risks.filter((item) => item.status === "watch").length;

  return (
    <Panel id="overview" title="Weekly Operating Brief">
      {!brief.allowed ? (
        <Locked text="Weekly operating briefs are available on Pro and Business." />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 rounded-lg border border-white/10 bg-[#071012] p-4 lg:grid-cols-[220px_1fr]">
            <div>
              <p className="text-sm text-[#aebec3]">Operating score</p>
              <p className="mt-1 text-3xl font-semibold text-[#e6f4f1]">{brief.score}/100</p>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                <span className="rounded-md border border-rose-300/25 bg-rose-300/10 px-2 py-1 text-rose-100">
                  {critical} critical
                </span>
                <span className="rounded-md border border-amber-300/25 bg-amber-300/10 px-2 py-1 text-amber-100">
                  {watch} watch
                </span>
              </div>
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#e6f4f1]">{brief.headline}</h3>
              <p className="mt-2 text-sm leading-6 text-[#aebec3]">{brief.summary}</p>
              <p className="mt-3 text-xs text-[#8fa3ad]">
                {brief.windowDays}d window · generated {new Date(brief.generatedAt).toLocaleString("ja-JP")}
              </p>
            </div>
          </div>

          <div className="grid gap-3 xl:grid-cols-3">
            <OperatingBriefColumn emptyText="No clear wins surfaced yet." items={brief.wins} title="Wins" />
            <OperatingBriefColumn emptyText="No major risks detected." items={brief.risks} title="Risks" />
            <OperatingBriefColumn emptyText="No actions generated yet." items={brief.actions} title="Actions" />
          </div>
        </div>
      )}
    </Panel>
  );
}

function MediaKitPanel({ mediaKit }: { mediaKit: CommunityMediaKit }) {
  return (
    <Panel id="media-kit" title="Community Media Kit">
      {!mediaKit.allowed ? (
        <Locked text="Community Media Kit is available on Pro and Business." />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 rounded-lg border border-white/10 bg-[#071012] p-4 lg:grid-cols-[1fr_260px]">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md border border-teal-300/25 bg-teal-300/10 px-2 py-1 text-xs text-teal-100">
                  Sponsor-ready
                </span>
                <span className="rounded-md border border-white/10 px-2 py-1 text-xs text-[#8fa3ad]">
                  {mediaKit.windowDays}d window
                </span>
              </div>
              <h3 className="mt-3 text-lg font-semibold text-[#e6f4f1]">{mediaKit.headline}</h3>
              <p className="mt-2 text-sm leading-6 text-[#aebec3]">{mediaKit.summary}</p>
              <p className="mt-3 text-xs text-[#8fa3ad]">
                Generated {new Date(mediaKit.generatedAt).toLocaleString("ja-JP")} · Bot command <span className="font-mono text-[#c8d7d3]">/media-kit</span>
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-white/[0.025] p-4">
              <p className="text-xs uppercase text-[#8fa3ad]">Audience proof</p>
              <p className="mt-2 text-3xl font-semibold text-[#e6f4f1]">{compactNumber(mediaKit.audience.members)}</p>
              <p className="mt-2 text-sm leading-6 text-[#aebec3]">
                {compactNumber(mediaKit.audience.activeMembers)} active · {percent(mediaKit.audience.activeShare)} communicator share
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
            {mediaKit.metrics.map((metric) => (
              <MediaKitMetricCard key={metric.label} metric={metric} />
            ))}
          </div>

          <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
            <div className="rounded-lg border border-white/10 bg-[#071012] p-4">
              <h3 className="text-sm font-semibold text-[#e6f4f1]">Proof points</h3>
              <div className="mt-3 space-y-3">
                {mediaKit.highlights.map((highlight) => (
                  <MediaKitHighlightCard highlight={highlight} key={highlight.title} />
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-white/10 bg-[#071012] p-4">
              <h3 className="text-sm font-semibold text-[#e6f4f1]">Partner angles</h3>
              <div className="mt-3 space-y-2">
                {mediaKit.sponsorAngles.map((angle) => (
                  <p className="rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2 text-sm leading-6 text-[#c8d7d3]" key={angle}>
                    {angle}
                  </p>
                ))}
              </div>
            </div>
          </div>

          <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
            <div className="rounded-lg border border-white/10 bg-[#071012] p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[#e6f4f1]">Top placements</h3>
                  <p className="mt-1 text-xs text-[#8fa3ad]">Best channels for announcements, drops, events, or partner activations.</p>
                </div>
                {mediaKit.peakActivity ? (
                  <span className="rounded-md border border-amber-300/25 bg-amber-300/10 px-2 py-1 text-xs text-amber-100">
                    Peak {mediaKit.peakActivity.label}
                  </span>
                ) : null}
              </div>
              {mediaKit.topChannels.length > 0 ? (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[520px] text-left text-sm">
                    <thead className="text-xs uppercase text-[#8fa3ad]">
                      <tr className="border-b border-white/10">
                        <th className="py-2 pr-3 font-medium">Channel</th>
                        <th className="px-3 py-2 font-medium">Messages</th>
                        <th className="px-3 py-2 font-medium">Active</th>
                        <th className="px-3 py-2 font-medium">Voice</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mediaKit.topChannels.map((channel) => (
                        <tr className="border-b border-white/5" key={channel.id}>
                          <td className="py-2 pr-3 text-teal-200">#{channel.name}</td>
                          <td className="px-3 py-2 text-[#d7e8e4]">{compactNumber(channel.messages)}</td>
                          <td className="px-3 py-2 text-[#d7e8e4]">{compactNumber(channel.activeMembers)}</td>
                          <td className="px-3 py-2 text-[#d7e8e4]">{channel.voiceHours}h</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState text="Placement candidates appear once channel activity is collected." />
              )}
            </div>

            <div className="rounded-lg border border-white/10 bg-[#071012] p-4">
              <h3 className="text-sm font-semibold text-[#e6f4f1]">Acquisition story</h3>
              {mediaKit.topAcquisition ? (
                <div className="mt-3 rounded-lg border border-white/10 bg-white/[0.025] p-4">
                  <p className="text-sm font-semibold text-teal-200">{mediaKit.topAcquisition.label}</p>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
                    <MediaKitSmallStat label="Joins" value={compactNumber(mediaKit.topAcquisition.joins)} />
                    <MediaKitSmallStat label="Activation" value={percent(mediaKit.topAcquisition.activationRate)} />
                    <MediaKitSmallStat label="D7" value={percent(mediaKit.topAcquisition.d7Retention)} />
                  </div>
                  <p className="mt-3 text-xs leading-5 text-[#8fa3ad]">{mediaKit.topAcquisition.detail || "Invite quality is based on activated and retained joins."}</p>
                </div>
              ) : (
                <EmptyState text="Acquisition story appears after invite attribution data is collected." />
              )}
              <div className="mt-4 space-y-2">
                {mediaKit.disclosures.map((disclosure) => (
                  <p className="flex gap-2 text-xs leading-5 text-[#8fa3ad]" key={disclosure}>
                    <ShieldCheck className="mt-0.5 shrink-0 text-teal-300" size={13} aria-hidden="true" />
                    <span>{disclosure}</span>
                  </p>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}

function MediaKitMetricCard({ metric }: { metric: MediaKitMetric }) {
  return (
    <div className="rounded-lg border border-white/10 bg-[#071012] p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs uppercase text-[#8fa3ad]">{metric.label}</p>
        <span className={mediaKitToneClass(metric.tone)}>{mediaKitToneLabel(metric.tone)}</span>
      </div>
      <p className="mt-3 text-xl font-semibold text-[#e6f4f1]">{metric.value}</p>
      <p className="mt-2 text-xs leading-5 text-[#8fa3ad]">{metric.detail}</p>
    </div>
  );
}

function MediaKitHighlightCard({ highlight }: { highlight: MediaKitHighlight }) {
  return (
    <article className="rounded-lg border border-white/10 bg-white/[0.025] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={mediaKitToneClass(highlight.tone)}>{mediaKitToneLabel(highlight.tone)}</span>
        <h4 className="text-sm font-semibold text-[#e6f4f1]">{highlight.title}</h4>
      </div>
      <p className="mt-2 text-sm leading-6 text-[#aebec3]">{highlight.detail}</p>
    </article>
  );
}

function MediaKitSmallStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-white/10 bg-[#071012] p-2">
      <p className="text-[11px] uppercase text-[#8fa3ad]">{label}</p>
      <p className="mt-1 text-sm font-semibold text-[#e6f4f1]">{value}</p>
    </div>
  );
}

function mediaKitToneClass(tone: "strong" | "watch" | "neutral") {
  if (tone === "strong") return "rounded-md border border-teal-300/25 bg-teal-300/10 px-2 py-1 text-[11px] text-teal-100";
  if (tone === "watch") return "rounded-md border border-amber-300/25 bg-amber-300/10 px-2 py-1 text-[11px] text-amber-100";
  return "rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-[#aebec3]";
}

function mediaKitToneLabel(tone: "strong" | "watch" | "neutral") {
  if (tone === "strong") return "Proof";
  if (tone === "watch") return "Watch";
  return "Baseline";
}

function OperatingBriefDeliverySettings({
  channelId,
  currentDays,
  digestEnabled,
  enabled,
  frequency,
  guildId,
  lastEvent,
}: {
  channelId: string | null;
  currentDays: number;
  digestEnabled: boolean;
  enabled: boolean;
  frequency: string;
  guildId: string;
  lastEvent: { eventType: string; createdAt: Date; metadataJson: string | null } | null;
}) {
  const metadata = parseEventMetadata(lastEvent?.metadataJson ?? null);
  const status = briefDeliveryEventStatus(lastEvent?.eventType, metadata);
  const sendDisabled = !enabled || !channelId;
  const statusDetail = lastEvent
    ? briefDeliveryEventDetail(lastEvent, metadata)
    : "No delivery attempt has been recorded yet.";
  const disabledReason = !enabled
    ? "Weekly operating brief delivery is available on Pro and Business."
    : !channelId
      ? "Set an insights/alerts channel before sending briefs."
      : null;

  return (
    <div className="mt-4 rounded-lg border border-white/10 bg-[#071012] p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <FileText className="text-teal-300" size={15} aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#e6f4f1]">Operating brief delivery</h3>
            <span className={briefDeliveryStatusClass(status)}>{briefDeliveryStatusLabel(status)}</span>
          </div>
          <p className="mt-2 text-xs leading-5 text-[#8fa3ad]">
            Uses the configured insights/alerts channel and {digestFrequencyLabel(frequency).toLowerCase()} cadence for scheduled briefs.
          </p>
        </div>
        <form action={sendOperatingBriefNow}>
          <input type="hidden" name="guildId" value={guildId} />
          <input type="hidden" name="days" value={currentDays} />
          <button
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-teal-400 px-4 text-sm font-semibold text-slate-950 transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:bg-[#50636b] disabled:text-[#b6c8ce] sm:w-auto"
            disabled={sendDisabled}
            type="submit"
          >
            <Send size={15} aria-hidden="true" />
            Send brief now
          </button>
        </form>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <BriefDeliveryFact
          detail={channelId ? "Shared with insights, alerts, monitors, targets, and digests." : "Discord delivery is not configured."}
          label="Channel"
          value={channelId ?? "not set"}
        />
        <BriefDeliveryFact
          detail={digestEnabled ? "Scheduled delivery is enabled for due jobs." : "Scheduled delivery is paused; manual send still works."}
          label="Cadence"
          value={digestFrequencyLabel(frequency)}
        />
        <BriefDeliveryFact
          detail={statusDetail}
          label="Last attempt"
          value={lastEvent ? lastEvent.createdAt.toLocaleString("ja-JP") : "not run"}
        />
        <BriefDeliveryFact
          detail={briefDeliveryResultDetail(metadata, status)}
          label="Last result"
          value={briefDeliveryResultValue(metadata, status)}
        />
      </div>
      {disabledReason ? (
        <p className="mt-3 rounded-lg border border-amber-300/20 bg-amber-300/10 px-3 py-2 text-xs leading-5 text-amber-100">
          {disabledReason}
        </p>
      ) : null}
    </div>
  );
}

function BriefDeliveryFact({ detail, label, value }: { detail: string; label: string; value: string }) {
  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.025] p-3">
      <p className="text-xs uppercase text-[#8fa3ad]">{label}</p>
      <p className="mt-1 break-words text-sm font-semibold text-[#e6f4f1]">{value}</p>
      <p className="mt-1 text-xs leading-5 text-[#8fa3ad]">{detail}</p>
    </div>
  );
}

function OperatingBriefColumn({
  emptyText,
  items,
  title,
}: {
  emptyText: string;
  items: OperatingBriefItem[];
  title: string;
}) {
  return (
    <div className="rounded-lg border border-white/10 bg-[#071012] p-3">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-[#e6f4f1]">{title}</h3>
        <span className="rounded-md border border-white/10 px-2 py-1 text-xs text-[#8fa3ad]">{items.length}</span>
      </div>
      {items.length > 0 ? (
        <div className="space-y-3">
          {items.map((item) => (
            <OperatingBriefCard item={item} key={`${item.title}:${item.detail}`} />
          ))}
        </div>
      ) : (
        <p className="rounded-lg border border-white/10 bg-white/[0.025] p-3 text-sm leading-6 text-[#8fa3ad]">{emptyText}</p>
      )}
    </div>
  );
}

function OperatingBriefCard({ item }: { item: OperatingBriefItem }) {
  return (
    <article className="rounded-lg border border-white/10 bg-white/[0.025] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={operatingBriefStatusClass(item.status)}>{operatingBriefStatusLabel(item.status)}</span>
        {item.command ? (
          <span className="rounded-md border border-white/10 px-2 py-1 font-mono text-[11px] text-[#8fa3ad]">{item.command}</span>
        ) : null}
      </div>
      <h4 className="mt-3 text-sm font-semibold text-[#e6f4f1]">{item.title}</h4>
      <p className="mt-1 text-sm leading-6 text-[#aebec3]">{item.detail}</p>
      {item.href ? (
        <Link
          className="mt-3 inline-flex h-8 items-center gap-2 rounded-lg border border-white/10 px-3 text-xs text-teal-100 transition hover:border-teal-300/40 hover:bg-teal-300/10"
          href={item.href}
        >
          Open
          <ExternalLink size={13} aria-hidden="true" />
        </Link>
      ) : null}
    </article>
  );
}

function KpiTargetsPanel({
  currentValues,
  enabled,
  guildId,
  results,
  resultsByMetric,
  targetsByMetric,
}: {
  currentValues: Map<KpiTargetMetric, number>;
  enabled: boolean;
  guildId: string;
  results: KpiTargetResult[];
  resultsByMetric: Map<KpiTargetMetric, KpiTargetResult>;
  targetsByMetric: Map<string, { id: string; metric: string; targetValue: number; enabled: boolean }>;
}) {
  const metCount = results.filter((result) => result.met).length;

  return (
    <Panel id="kpi-targets" title="KPI Targets">
      {!enabled ? (
        <Locked text="KPI targets are available on Pro and Business." />
      ) : (
        <div className="space-y-4">
          <div className="rounded-lg border border-white/10 bg-[#071012] p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm text-[#aebec3]">Target progress</p>
                <p className="mt-1 text-2xl font-semibold text-[#e6f4f1]">
                  {results.length > 0 ? `${metCount}/${results.length}` : "No targets"}
                </p>
              </div>
              <span className="rounded-md border border-teal-300/25 bg-teal-300/10 px-3 py-2 text-xs text-teal-100">
                Pro operating layer
              </span>
            </div>
            <p className="mt-3 text-sm leading-6 text-[#aebec3]">
              Set targets for the community outcomes you actively manage. Results use the currently selected dashboard window.
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {KPI_TARGET_METRIC_IDS.map((metric) => (
              <KpiTargetCard
                currentValue={currentValues.get(metric) ?? 0}
                guildId={guildId}
                key={metric}
                metric={metric}
                result={resultsByMetric.get(metric)}
                target={targetsByMetric.get(metric)}
              />
            ))}
          </div>
        </div>
      )}
    </Panel>
  );
}

function KpiTargetCard({
  currentValue,
  guildId,
  metric,
  result,
  target,
}: {
  currentValue: number;
  guildId: string;
  metric: KpiTargetMetric;
  result?: KpiTargetResult;
  target?: { id: string; metric: string; targetValue: number; enabled: boolean };
}) {
  const definition = KPI_TARGET_METRICS[metric];
  const targetValue = target?.targetValue ?? definition.defaultTarget;
  const met = result?.met ?? false;
  const configured = Boolean(target);

  return (
    <div className="rounded-lg border border-white/10 bg-[#071012] p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#e6f4f1]">{definition.label}</h3>
          <p className="mt-1 text-xs leading-5 text-[#8fa3ad]">{definition.description}</p>
        </div>
        {configured ? (
          <span
            className={`shrink-0 rounded-md border px-2 py-1 text-xs ${
              met ? "border-teal-300/25 bg-teal-300/10 text-teal-100" : "border-amber-300/25 bg-amber-300/10 text-amber-100"
            }`}
          >
            {met ? "Met" : "Below"}
          </span>
        ) : (
          <span className="shrink-0 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-xs text-[#aebec3]">
            Not set
          </span>
        )}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
        <KpiValue label="Current" metric={metric} value={currentValue} />
        <KpiValue label="Target" metric={metric} value={targetValue} />
        <KpiValue label="Delta" metric={metric} signed value={configured ? currentValue - targetValue : 0} />
      </div>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <form action={saveGuildKpiTarget} className="flex flex-1 gap-2">
          <input type="hidden" name="guildId" value={guildId} />
          <input type="hidden" name="metric" value={metric} />
          <input
            className="h-10 min-w-0 flex-1 rounded-lg border border-white/10 bg-[#081114] px-3 text-sm text-[#e6f4f1]"
            defaultValue={targetValue}
            max={definition.max}
            min={definition.min}
            name="targetValue"
            type="number"
          />
          <button className="h-10 rounded-lg bg-teal-400 px-4 text-sm font-semibold text-slate-950 transition hover:bg-teal-300" type="submit">
            Save
          </button>
        </form>
        {configured ? (
          <form action={removeGuildKpiTarget}>
            <input type="hidden" name="guildId" value={guildId} />
            <input type="hidden" name="metric" value={metric} />
            <button className="h-10 rounded-lg border border-white/10 px-3 text-sm text-[#c8d7d3] transition hover:border-white/25 hover:bg-white/5" type="submit">
              Remove
            </button>
          </form>
        ) : null}
      </div>
    </div>
  );
}

function KpiValue({
  label,
  metric,
  signed = false,
  value,
}: {
  label: string;
  metric: KpiTargetMetric;
  signed?: boolean;
  value: number;
}) {
  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.025] p-2">
      <p className="text-xs uppercase text-[#8fa3ad]">{label}</p>
      <p className="mt-1 text-sm font-semibold text-[#e6f4f1]">{formatKpiValue(metric, value, signed)}</p>
    </div>
  );
}

function CustomMonitorsPanel({
  canManageGuild,
  enabled,
  evaluationsById,
  guildId,
  limit,
  maxWindowDays,
  monitors,
}: {
  canManageGuild: boolean;
  enabled: boolean;
  evaluationsById: Map<string, CustomMonitorEvaluation>;
  guildId: string;
  limit: number;
  maxWindowDays: number;
  monitors: GuildCustomMonitor[];
}) {
  const breachedCount = monitors.filter((monitor) => evaluationsById.get(monitor.id)?.breached).length;
  const atLimit = limit > 0 && monitors.length >= limit;

  return (
    <Panel id="custom-monitors" title="Custom Monitors">
      {!enabled ? (
        <Locked text="Custom monitors are available on Pro and Business." />
      ) : (
        <div className="space-y-4">
          <div className="rounded-lg border border-white/10 bg-[#071012] p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm text-[#aebec3]">Monitor status</p>
                <p className="mt-1 text-2xl font-semibold text-[#e6f4f1]">
                  {monitors.length > 0 ? `${breachedCount}/${monitors.length} breached` : "No monitors"}
                </p>
              </div>
              <span className="rounded-md border border-amber-300/25 bg-amber-300/10 px-3 py-2 text-xs text-amber-100">
                Discord alert layer
              </span>
            </div>
            <p className="mt-3 text-sm leading-6 text-[#aebec3]">
              Watch operational thresholds such as weekly message drops, moderation spikes, or retention dips. Scheduled alerts use the same Discord delivery channel as insights.
            </p>
          </div>

          {canManageGuild ? (
            <form action={saveGuildCustomMonitor} className="rounded-lg border border-white/10 bg-[#071012] p-4">
              <input type="hidden" name="guildId" value={guildId} />
              <div className="grid gap-3 xl:grid-cols-[1.1fr_1fr_150px_130px_120px_auto]">
                <label className="block text-sm">
                  <span className="text-[#aebec3]">Name</span>
                  <input
                    className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                    maxLength={80}
                    name="name"
                    placeholder="Weekend activity drop"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-[#aebec3]">Metric</span>
                  <select
                    className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                    defaultValue="message_count"
                    name="metric"
                  >
                    {CUSTOM_MONITOR_METRIC_IDS.map((metric) => (
                      <option key={metric} value={metric}>
                        {CUSTOM_MONITOR_METRICS[metric].label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-[#aebec3]">Condition</span>
                  <select
                    className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                    defaultValue="lte"
                    name="operator"
                  >
                    {CUSTOM_MONITOR_OPERATOR_IDS.map((operator) => (
                      <option key={operator} value={operator}>
                        {CUSTOM_MONITOR_OPERATORS[operator].label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-[#aebec3]">Threshold</span>
                  <input
                    className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                    defaultValue={500}
                    min={0}
                    name="threshold"
                    step="0.1"
                    type="number"
                  />
                </label>
                <label className="block text-sm">
                  <span className="text-[#aebec3]">Window</span>
                  <input
                    className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                    defaultValue={7}
                    max={maxWindowDays}
                    min={1}
                    name="windowDays"
                    type="number"
                  />
                </label>
                <button
                  className="inline-flex h-10 items-center justify-center gap-2 self-end rounded-lg bg-teal-400 px-4 text-sm font-semibold text-slate-950 transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:bg-[#50636b] disabled:text-[#b6c8ce]"
                  disabled={atLimit}
                  type="submit"
                >
                  <Bell size={15} aria-hidden="true" />
                  Save
                </button>
              </div>
              <p className="mt-3 text-xs leading-5 text-[#8fa3ad]">
                Limit {monitors.length}/{limit}. Delivery requires an insights/alerts channel and scheduled `pnpm monitors:send`.
              </p>
            </form>
          ) : (
            <Locked text="Custom monitor management requires Manage Server." />
          )}

          {monitors.length > 0 ? (
            <div className="grid gap-3 xl:grid-cols-2">
              {monitors.map((monitor) => (
                <CustomMonitorCard
                  canManageGuild={canManageGuild}
                  evaluation={evaluationsById.get(monitor.id)}
                  guildId={guildId}
                  key={monitor.id}
                  monitor={monitor}
                />
              ))}
            </div>
          ) : (
            <EmptyState text="Custom monitors はまだありません。重要な低下・急増・品質しきい値を保存すると、Discord通知の対象になります。" />
          )}
        </div>
      )}
    </Panel>
  );
}

function CustomMonitorCard({
  canManageGuild,
  evaluation,
  guildId,
  monitor,
}: {
  canManageGuild: boolean;
  evaluation?: CustomMonitorEvaluation;
  guildId: string;
  monitor: GuildCustomMonitor;
}) {
  const metric = customMonitorMetric(monitor.metric);
  const operator = customMonitorOperator(monitor.operator);
  const state = evaluation?.breached ? "Breached" : evaluation ? "OK" : monitor.lastState === "breached" ? "Breached" : "Pending";
  const currentValue = evaluation?.currentValue;
  const threshold = evaluation?.threshold ?? monitor.threshold;

  return (
    <article className="rounded-lg border border-white/10 bg-[#071012] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={customMonitorStatusClass(state)}>{state}</span>
            <span className="rounded-md border border-white/10 px-2 py-1 text-xs text-[#aebec3]">{monitor.windowDays}d</span>
          </div>
          <h3 className="mt-3 truncate font-semibold text-[#e6f4f1]">{monitor.name}</h3>
          <p className="mt-1 text-xs leading-5 text-[#8fa3ad]">{CUSTOM_MONITOR_METRICS[metric].description}</p>
        </div>
        {canManageGuild ? (
          <form action={removeGuildCustomMonitor}>
            <input type="hidden" name="guildId" value={guildId} />
            <input type="hidden" name="monitorId" value={monitor.id} />
            <button
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-[#c8d7d3] transition hover:border-white/25 hover:bg-white/5"
              title="Remove custom monitor"
              type="submit"
            >
              <X size={14} aria-hidden="true" />
              <span className="sr-only">Remove custom monitor</span>
            </button>
          </form>
        ) : null}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 text-sm">
        <CustomMonitorValue label="Current" metric={metric} value={currentValue} />
        <CustomMonitorValue label="Threshold" metric={metric} value={threshold} />
        <CustomMonitorValue label="Delta" metric={metric} signed value={evaluation?.delta} />
      </div>
      <p className="mt-3 text-xs leading-5 text-[#8fa3ad]">
        {CUSTOM_MONITOR_METRICS[metric].label} {CUSTOM_MONITOR_OPERATORS[operator].label} {formatCustomMonitorValue(metric, threshold)}
        {monitor.lastEvaluatedAt ? ` · evaluated ${monitor.lastEvaluatedAt.toLocaleString("ja-JP")}` : ""}
        {monitor.lastNotifiedAt ? ` · notified ${monitor.lastNotifiedAt.toLocaleString("ja-JP")}` : ""}
      </p>
    </article>
  );
}

function CustomMonitorValue({
  label,
  metric,
  signed = false,
  value,
}: {
  label: string;
  metric: CustomMonitorMetric;
  signed?: boolean;
  value?: number;
}) {
  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.025] p-2">
      <p className="text-xs uppercase text-[#8fa3ad]">{label}</p>
      <p className="mt-1 text-sm font-semibold text-[#e6f4f1]">
        {typeof value === "number" ? formatCustomMonitorValue(metric, value, signed) : "n/a"}
      </p>
    </div>
  );
}

function ForecastsPanel({ report }: { report: ForecastReport }) {
  const critical = report.points.filter((point) => point.riskLevel === "critical").length;
  const watch = report.points.filter((point) => point.riskLevel === "watch").length;

  return (
    <Panel title="Forecasts">
      {!report.allowed ? (
        <Locked text="7-day forecasts are available on Pro and Business." />
      ) : report.points.length > 0 ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-white/10 bg-[#071012] p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm text-[#aebec3]">Next {report.forecastDays} days</p>
                <p className="mt-1 text-lg font-semibold text-[#e6f4f1]">{report.summary}</p>
              </div>
              <div className="flex gap-2 text-xs">
                <span className="rounded-md border border-rose-300/25 bg-rose-300/10 px-2 py-1 text-rose-100">
                  {critical} critical
                </span>
                <span className="rounded-md border border-amber-300/25 bg-amber-300/10 px-2 py-1 text-amber-100">
                  {watch} watch
                </span>
              </div>
            </div>
          </div>
          <div className="grid gap-3 xl:grid-cols-5">
            {report.points.map((point) => (
              <ForecastCard key={point.metric} point={point} />
            ))}
          </div>
        </div>
      ) : (
        <EmptyState text="Forecasts need at least 14 days of activity history." />
      )}
    </Panel>
  );
}

function ForecastCard({ point }: { point: ForecastPoint }) {
  return (
    <article className="rounded-lg border border-white/10 bg-[#071012] p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className={forecastRiskBadgeClass(point.riskLevel)}>{forecastRiskLabel(point.riskLevel)}</span>
          <h3 className="mt-3 text-sm font-semibold text-[#e6f4f1]">{point.label}</h3>
        </div>
        <span className="rounded-md border border-white/10 px-2 py-1 text-[11px] text-[#8fa3ad]">{point.confidence}</span>
      </div>
      <div className="mt-3 space-y-2 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#8fa3ad]">Current</span>
          <span className="font-semibold text-[#d7e8e4]">{formatForecastValue(point, point.current7)}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#8fa3ad]">Projected</span>
          <span className="font-semibold text-[#d7e8e4]">{formatForecastValue(point, point.projected7)}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#8fa3ad]">Change</span>
          <span className={forecastChangeClass(point.projectedChangePct)}>{formatForecastChange(point.projectedChangePct)}</span>
        </div>
      </div>
      <p className="mt-3 text-xs leading-5 text-[#8fa3ad]">{point.recommendation}</p>
    </article>
  );
}

function PlaybooksPanel({ enabled, playbooks }: { enabled: boolean; playbooks: GrowthPlaybook[] }) {
  return (
    <Panel title="Growth Playbooks">
      {!enabled ? (
        <Locked text="Growth playbooks are available on Pro and Business." />
      ) : playbooks.length > 0 ? (
        <div className="grid gap-3 xl:grid-cols-2">
          {playbooks.map((playbook) => (
            <article className="rounded-lg border border-white/10 bg-[#071012] p-4" key={playbook.id}>
              <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap gap-2">
                    <span className={playbookPriorityBadgeClass(playbook.priority)}>
                      {playbookPriorityLabel(playbook.priority)}
                    </span>
                    <span className="rounded-md border border-white/10 px-2 py-1 text-xs text-[#aebec3]">
                      {PLAYBOOK_CATEGORY_LABELS[playbook.category]}
                    </span>
                  </div>
                  <h3 className="mt-3 text-base font-semibold text-[#e6f4f1]">{playbook.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-[#aebec3]">{playbook.impact}</p>
                </div>
                {playbook.href ? (
                  <Link
                    className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-white/10 px-3 text-sm text-teal-100 transition hover:border-teal-300/40 hover:bg-teal-300/10"
                    href={playbook.href}
                  >
                    Open
                    <ExternalLink size={14} aria-hidden="true" />
                  </Link>
                ) : null}
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-white/10 bg-white/[0.025] p-3">
                  <p className="text-xs uppercase text-[#8fa3ad]">Metric</p>
                  <p className="mt-1 text-sm font-semibold text-[#d7e8e4]">{playbook.metric}</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.025] p-3">
                  <p className="text-xs uppercase text-[#8fa3ad]">Target</p>
                  <p className="mt-1 text-sm font-semibold text-[#d7e8e4]">{playbook.target}</p>
                </div>
              </div>
              <div className="mt-4 grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
                <div>
                  <p className="text-xs uppercase text-[#8fa3ad]">Evidence</p>
                  <ul className="mt-2 space-y-2 text-sm leading-6 text-[#c8d7d3]">
                    {playbook.evidence.map((item) => (
                      <li className="break-words" key={item}>
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="text-xs uppercase text-[#8fa3ad]">Next steps</p>
                  <ol className="mt-2 space-y-3 text-sm leading-6 text-[#c8d7d3]">
                    {playbook.steps.map((step, index) => (
                      <li className="grid grid-cols-[1.75rem_1fr] gap-2" key={step.label}>
                        <span className="grid h-7 w-7 place-items-center rounded-md border border-teal-300/25 bg-teal-300/10 text-xs font-semibold text-teal-100">
                          {index + 1}
                        </span>
                        <span className="min-w-0">
                          <span className="block font-semibold text-[#e6f4f1]">{step.label}</span>
                          <span className="block break-words text-[#aebec3]">{step.detail}</span>
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-[#8fa3ad]">
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 size={13} className="text-teal-300" aria-hidden="true" />
                  {playbook.ownerHint}
                </span>
                {playbook.botCommandHint ? (
                  <span className="rounded-md border border-white/10 px-2 py-1 font-mono text-[#c8d7d3]">
                    {playbook.botCommandHint}
                  </span>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState text="Playbooks will appear once enough activity, retention, invite, or moderation data is available." />
      )}
    </Panel>
  );
}

function ImpactReviewsPanel({ enabled, reviews }: { enabled: boolean; reviews: AnnotationImpactReview[] }) {
  return (
    <Panel title="Impact Reviews">
      {!enabled ? (
        <Locked text="Impact reviews are available on Pro and Business with operational annotations." />
      ) : reviews.length > 0 ? (
        <div className="grid gap-3 xl:grid-cols-3">
          {reviews.map((review) => (
            <ImpactReviewCard key={review.annotation.id} review={review} />
          ))}
        </div>
      ) : (
        <EmptyState text="施策・イベント・障害・リリースを annotation として保存すると、前後7日のImpact Reviewが表示されます。" />
      )}
    </Panel>
  );
}

function RetentionRiskPanel({ report }: { report: RetentionRiskReport }) {
  return (
    <Panel id="retention-risks" title="Retention Risks">
      {!report.allowed ? (
        <Locked text="Retention risk reporting is available on Pro and Business." />
      ) : report.totals.members === 0 ? (
        <EmptyState text="メンバー同期後に、既存メンバーの離脱リスクが表示されます。Guild Members Intent を有効にして /setup を実行してください。" />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <RiskStat label="Risk rate" value={percent(report.totals.riskRate)} tone={report.totals.riskRate >= 25 ? "amber" : "teal"} />
            <RiskStat label="At risk" value={compactNumber(report.totals.riskyMembers)} />
            <RiskStat label="Critical" value={compactNumber(report.totals.criticalMembers)} tone={report.totals.criticalMembers > 0 ? "rose" : "teal"} />
            <RiskStat label="Silent newcomers" value={compactNumber(report.totals.silentNewcomers)} />
            <RiskStat label="Active last 7d" value={compactNumber(report.totals.activeLast7)} />
          </div>

          <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
            <div className="rounded-lg border border-white/10 bg-[#071012] p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[#e6f4f1]">Priority members</h3>
                  <p className="mt-1 text-xs text-[#8fa3ad]">
                    Watch after {report.windows.watchAfterDays} inactive days · critical after {report.windows.criticalAfterDays}.
                  </p>
                </div>
                <a
                  className="inline-flex h-8 items-center justify-center gap-2 rounded-lg border border-white/10 px-3 text-xs text-[#d8e7e3] transition hover:border-white/25 hover:bg-white/5"
                  href={`/api/guilds/${report.guild.id}/retention-risks?take=25`}
                >
                  API
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              </div>
              {report.members.length > 0 ? (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[840px] text-left text-sm">
                    <thead className="text-xs uppercase text-[#8fa3ad]">
                      <tr className="border-b border-white/10">
                        <th className="py-2 pr-3 font-medium">Member</th>
                        <th className="px-3 py-2 font-medium">Risk</th>
                        <th className="px-3 py-2 font-medium">Last active</th>
                        <th className="px-3 py-2 font-medium">First action</th>
                        <th className="px-3 py-2 font-medium">Campaign</th>
                        <th className="px-3 py-2 font-medium">Roles</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.members.map((member) => (
                        <RetentionRiskMemberRow key={member.userId} member={member} />
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState text="この期間の優先対応メンバーはまだありません。" />
              )}
            </div>

            <div className="space-y-4">
              <div className="rounded-lg border border-white/10 bg-[#071012] p-4">
                <h3 className="text-sm font-semibold text-[#e6f4f1]">Recommended actions</h3>
                <div className="mt-3 space-y-2">
                  {report.recommendations.map((recommendation) => (
                    <p className="rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2 text-xs leading-5 text-[#aebec3]" key={recommendation}>
                      {recommendation}
                    </p>
                  ))}
                </div>
              </div>

              <RiskBreakdown title="Role risk" rows={report.roleBreakdown.map((row) => ({
                id: row.id,
                label: row.name,
                detail: `${row.riskyMembers}/${row.members} members · critical ${row.criticalMembers}`,
                rate: row.riskRate,
                color: row.color,
              }))} />

              <RiskBreakdown title="Campaign risk" rows={report.campaignBreakdown.map((row) => ({
                id: row.id,
                label: row.name,
                detail: `${row.source ?? "source n/a"} · ${row.owner ?? "owner n/a"} · silent ${row.silentNewcomers}`,
                rate: row.riskRate,
              }))} />
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}

function EventExplorerPanel({
  channels,
  currentDays,
  report,
}: {
  channels: ChannelOption[];
  currentDays: number;
  report: EventExplorerReport;
}) {
  const apiHref = eventExplorerApiHref(report);

  return (
    <Panel id="events" title="Event Explorer">
      {!report.allowed ? (
        <Locked text="Business Event Explorer is available on Business. It exposes metadata-only message, voice, audit, and operational events." />
      ) : (
        <div className="space-y-4">
          <form action={`/guild/${report.guild.id}`} className="grid gap-3 xl:grid-cols-[150px_1fr_1fr_1fr_auto]" method="get">
            <input type="hidden" name="days" value={currentDays} />
            <label className="block text-sm">
              <span className="text-[#aebec3]">Kind</span>
              <select
                className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                defaultValue={report.query.kind}
                name="eventKind"
              >
                {EVENT_EXPLORER_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {eventKindLabel(kind)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-[#aebec3]">Search</span>
              <input
                className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                defaultValue={report.query.q ?? ""}
                maxLength={120}
                name="eventQ"
                placeholder="audit, channel id, action type"
              />
            </label>
            <label className="block text-sm">
              <span className="text-[#aebec3]">User ID</span>
              <input
                className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                defaultValue={report.query.userId ?? ""}
                maxLength={120}
                name="eventUserId"
                placeholder="Discord user id"
              />
            </label>
            <label className="block text-sm">
              <span className="text-[#aebec3]">Channel</span>
              <select
                className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                defaultValue={report.query.channelId ?? ""}
                name="eventChannelId"
              >
                <option value="">All channels</option>
                {channels.map((channel) => (
                  <option key={channel.id} value={channel.id}>
                    #{channel.name} · {channel.type}
                  </option>
                ))}
              </select>
            </label>
            <button className="inline-flex h-10 items-center justify-center gap-2 self-end rounded-lg bg-teal-400 px-4 text-sm font-semibold text-slate-950 transition hover:bg-teal-300" type="submit">
              <Filter size={15} aria-hidden="true" />
              Search
            </button>
          </form>

          <div className="flex flex-col gap-3 rounded-lg border border-white/10 bg-[#071012] p-4 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-sm font-semibold text-[#e6f4f1]">Metadata-only event stream</p>
              <p className="mt-1 text-xs text-[#8fa3ad]">
                Message content is not returned. Use `nextCursor` from the API response for older events.
              </p>
            </div>
            <a
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-white/10 px-3 text-sm text-[#d8e7e3] transition hover:border-white/25 hover:bg-white/5"
              href={apiHref}
            >
              API
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          </div>

          {report.events.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm">
                <thead className="text-xs uppercase text-[#8fa3ad]">
                  <tr className="border-b border-white/10">
                    <th className="py-2 pr-3 font-medium">Time</th>
                    <th className="px-3 py-2 font-medium">Kind</th>
                    <th className="px-3 py-2 font-medium">Actor / Channel</th>
                    <th className="px-3 py-2 font-medium">Summary</th>
                    <th className="px-3 py-2 font-medium">Metadata</th>
                  </tr>
                </thead>
                <tbody>
                  {report.events.map((event) => (
                    <EventExplorerRow event={event} key={`${event.kind}:${event.id}`} />
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState text="条件に一致するイベントはありません。kindや検索語を広げてください。" />
          )}
        </div>
      )}
    </Panel>
  );
}

function EventExplorerRow({ event }: { event: EventExplorerEvent }) {
  return (
    <tr className="border-b border-white/5">
      <td className="py-2 pr-3 text-xs text-[#c8d7d3]">{formatEventTime(event.occurredAt)}</td>
      <td className="px-3 py-2">
        <span className={eventKindBadgeClass(event.kind)}>{eventKindLabel(event.kind)}</span>
      </td>
      <td className="px-3 py-2">
        <div className="max-w-52 space-y-1 font-mono text-xs text-[#8fa3ad]">
          <p className="truncate">actor {event.actorId ?? "system"}</p>
          {event.channelId ? <p className="truncate">channel {event.channelId}</p> : null}
          {event.targetId ? <p className="truncate">target {event.targetId}</p> : null}
        </div>
      </td>
      <td className="px-3 py-2">
        <p className="font-semibold text-[#d7e8e4]">{event.label}</p>
        <p className="mt-1 max-w-72 truncate text-xs text-[#8fa3ad]">{event.summary}</p>
      </td>
      <td className="px-3 py-2 font-mono text-xs text-[#8fa3ad]">{metadataSummary(event.metadata)}</td>
    </tr>
  );
}

function RiskStat({
  label,
  tone = "neutral",
  value,
}: {
  label: string;
  tone?: "neutral" | "teal" | "amber" | "rose";
  value: string;
}) {
  const valueClass =
    tone === "teal"
      ? "text-teal-200"
      : tone === "amber"
        ? "text-amber-200"
        : tone === "rose"
          ? "text-rose-200"
          : "text-[#e6f4f1]";

  return (
    <div className="rounded-lg border border-white/10 bg-[#071012] p-3">
      <p className="text-xs uppercase text-[#8fa3ad]">{label}</p>
      <p className={`mt-2 text-xl font-semibold ${valueClass}`}>{value}</p>
    </div>
  );
}

function RetentionRiskMemberRow({ member }: { member: RetentionRiskMember }) {
  return (
    <tr className="border-b border-white/5">
      <td className="py-2 pr-3">
        <div className="min-w-0">
          <p className="truncate font-semibold text-[#d7e8e4]">{member.displayName}</p>
          <p className="mt-0.5 truncate font-mono text-xs text-[#71868d]">{member.userId}</p>
        </div>
      </td>
      <td className="px-3 py-2">
        <span className={riskBadgeClass(member.riskLevel)}>{riskLevelLabel(member.riskLevel)} · {member.riskScore}</span>
        <p className="mt-1 max-w-56 text-xs leading-5 text-[#8fa3ad]">{member.reason}</p>
      </td>
      <td className="px-3 py-2 text-xs text-[#c8d7d3]">
        {member.lastActiveAt ? formatDateShort(member.lastActiveAt) : "never"}
        <span className="mt-1 block text-[#71868d]">{daysLabel(member.daysSinceLastActive, "inactive")}</span>
      </td>
      <td className="px-3 py-2 text-xs text-[#c8d7d3]">
        {member.firstActionType ?? "silent"}
        <span className="mt-1 block text-[#71868d]">{daysLabel(member.daysSinceJoin, "joined")}</span>
      </td>
      <td className="px-3 py-2 text-xs text-[#c8d7d3]">
        {member.campaignName ?? member.inviteCode ?? "unknown"}
        {member.campaignOwner ? <span className="mt-1 block text-[#71868d]">{member.campaignOwner}</span> : null}
      </td>
      <td className="px-3 py-2">
        <div className="flex max-w-52 flex-wrap gap-1">
          {member.roles.length > 0 ? (
            member.roles.slice(0, 3).map((role) => (
              <span className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-xs text-[#c8d7d3]" key={role.id}>
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: roleColor(role.color) }} />
                {role.name}
              </span>
            ))
          ) : (
            <span className="text-xs text-[#71868d]">No synced role</span>
          )}
        </div>
      </td>
    </tr>
  );
}

function RiskBreakdown({
  rows,
  title,
}: {
  title: string;
  rows: Array<{ id: string; label: string; detail: string; rate: number; color?: number }>;
}) {
  return (
    <div className="rounded-lg border border-white/10 bg-[#071012] p-4">
      <h3 className="text-sm font-semibold text-[#e6f4f1]">{title}</h3>
      {rows.length > 0 ? (
        <div className="mt-3 space-y-2">
          {rows.slice(0, 5).map((row) => (
            <div className="rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2" key={row.id}>
              <div className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2">
                  {typeof row.color === "number" ? (
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: roleColor(row.color) }} />
                  ) : null}
                  <span className="truncate text-sm font-semibold text-[#d7e8e4]">{row.label}</span>
                </span>
                <span className={`text-xs font-semibold ${row.rate >= 25 ? "text-amber-200" : "text-teal-200"}`}>
                  {percent(row.rate)}
                </span>
              </div>
              <p className="mt-1 text-xs text-[#8fa3ad]">{row.detail}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-sm text-[#8fa3ad]">No breakdown yet.</p>
      )}
    </div>
  );
}

function ImpactReviewCard({ review }: { review: AnnotationImpactReview }) {
  const category = ANNOTATION_CATEGORIES[review.annotation.category as AnnotationCategory] ?? ANNOTATION_CATEGORIES.note;
  const primaryMetrics = review.metrics.filter((metric) =>
    ["messages", "activeMembers", "activationRate", "d7Retention"].includes(metric.key),
  );

  return (
    <article className="rounded-lg border border-white/10 bg-[#071012] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap gap-2">
            <span className="rounded-md border border-teal-300/25 bg-teal-300/10 px-2 py-1 text-xs text-teal-100">
              {category.label}
            </span>
            <span className="rounded-md border border-white/10 px-2 py-1 text-xs text-[#8fa3ad]">
              {review.windowDays}d before/after
            </span>
          </div>
          <h3 className="mt-3 truncate font-semibold text-[#e6f4f1]">{review.annotation.title}</h3>
          <p className="mt-1 text-xs text-[#8fa3ad]">
            {review.beforeRange.from} - {review.beforeRange.to} vs {review.afterRange.from} - {review.afterRange.to}
          </p>
        </div>
      </div>
      <div className="mt-4 grid gap-2">
        {primaryMetrics.map((metric) => (
          <ImpactMetricRow key={metric.key} metric={metric} />
        ))}
      </div>
      <div className="mt-4 space-y-2">
        {review.highlights.map((highlight) => (
          <p className="rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2 text-xs leading-5 text-[#aebec3]" key={highlight}>
            {highlight}
          </p>
        ))}
      </div>
    </article>
  );
}

function ImpactMetricRow({ metric }: { metric: ImpactMetric }) {
  const favorable =
    metric.direction === "flat" ? "neutral" : metric.direction === metric.goodDirection ? "good" : "watch";
  const deltaClass =
    favorable === "good"
      ? "text-teal-200"
      : favorable === "watch"
        ? "text-amber-200"
        : "text-[#aebec3]";

  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-3 rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2">
      <div className="min-w-0">
        <p className="truncate text-xs text-[#8fa3ad]">{metric.label}</p>
        <p className="mt-1 text-xs text-[#70858f]">
          {formatImpactValue(metric, metric.before)} {"->"} {formatImpactValue(metric, metric.after)}
        </p>
      </div>
      <p className={`text-sm font-semibold ${deltaClass}`}>{formatImpactDelta(metric)}</p>
    </div>
  );
}

function ReportSnapshotsPanel({
  canManageGuild,
  currentDays,
  enabled,
  guildId,
  limit,
  snapshots,
}: {
  canManageGuild: boolean;
  currentDays: number;
  enabled: boolean;
  guildId: string;
  limit: number;
  snapshots: ReportSnapshotWithSummary[];
}) {
  return (
    <Panel title="Report Snapshots">
      {!enabled ? (
        <Locked text="Report snapshots are available on Pro and Business." />
      ) : (
        <div className="space-y-4">
          <form action={createReportSnapshot} className="rounded-lg border border-white/10 bg-[#071012] p-4">
            <input type="hidden" name="guildId" value={guildId} />
            <input type="hidden" name="windowDays" value={currentDays} />
            <div className="grid gap-3 lg:grid-cols-[1fr_auto]">
              <label className="block text-sm">
                <span className="text-[#aebec3]">Snapshot title</span>
                <input
                  className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                  defaultValue={`Operations snapshot · ${currentDays}d`}
                  maxLength={80}
                  name="title"
                />
              </label>
              <button
                className="inline-flex h-10 items-center justify-center gap-2 self-end rounded-lg bg-teal-400 px-4 text-sm font-semibold text-slate-950 transition hover:bg-teal-300"
                type="submit"
              >
                <FileText size={15} aria-hidden="true" />
                Save snapshot
              </button>
            </div>
            <p className="mt-3 text-xs leading-5 text-[#8fa3ad]">
              Saves the current {currentDays}-day health, funnel, weekly change, top channels, and KPI target state. Limit {snapshots.length}/{limit}.
            </p>
          </form>
          {snapshots.length > 0 ? (
            <div className="grid gap-3 xl:grid-cols-2">
              {snapshots.map((snapshot) => (
                <ReportSnapshotCard
                  canManageGuild={canManageGuild}
                  guildId={guildId}
                  key={snapshot.id}
                  snapshot={snapshot}
                />
              ))}
            </div>
          ) : (
            <EmptyState text="保存済みレポートはまだありません。週次レビューや施策前後の比較用に snapshot を保存してください。" />
          )}
        </div>
      )}
    </Panel>
  );
}

type RoleOption = { id: string; name: string; color: number };
type ChannelOption = { id: string; name: string; type: string };
type CampaignOption = Pick<InviteCampaignPerformance, "id" | "name">;

function SegmentFiltersPanel({
  activeFilters,
  campaigns,
  channels,
  comparison,
  currentDays,
  enabled,
  guildId,
  roles,
}: {
  activeFilters: AnalyticsFilters;
  campaigns: CampaignOption[];
  channels: ChannelOption[];
  comparison: GuildSegmentComparison | null;
  currentDays: number;
  enabled: boolean;
  guildId: string;
  roles: RoleOption[];
}) {
  const chips = buildFilterLabelParts(activeFilters, roles, channels, campaigns);
  const hasFilters = hasAnalyticsFilters(activeFilters);

  return (
    <Panel title="Segments">
      {!enabled ? (
        <Locked text="Custom role, channel, invite, and campaign segments are available on Pro and Business." />
      ) : (
        <div className="space-y-4">
          <form action={`/guild/${guildId}`} className="grid gap-3 xl:grid-cols-[repeat(4,minmax(0,1fr))_auto]" method="get">
            <input type="hidden" name="days" value={currentDays} />
            <label className="block text-sm">
              <span className="text-[#aebec3]">Role</span>
              <select
                className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                defaultValue={activeFilters.roleId ?? ""}
                name="roleId"
              >
                <option value="">All roles</option>
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-[#aebec3]">Channel</span>
              <select
                className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                defaultValue={activeFilters.channelId ?? ""}
                name="channelId"
              >
                <option value="">All channels</option>
                {channels.map((channel) => (
                  <option key={channel.id} value={channel.id}>
                    #{channel.name} · {channel.type}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-[#aebec3]">Campaign</span>
              <select
                className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1] disabled:text-[#64757c]"
                defaultValue={activeFilters.campaignId ?? ""}
                disabled={campaigns.length === 0}
                name="campaignId"
              >
                <option value="">All campaigns</option>
                {campaigns.map((campaign) => (
                  <option key={campaign.id} value={campaign.id}>
                    {campaign.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-[#aebec3]">Invite code</span>
              <input
                className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                defaultValue={activeFilters.inviteCode ?? ""}
                maxLength={64}
                name="inviteCode"
                placeholder="discord.gg/code"
              />
            </label>
            <div className="flex items-end gap-2">
              <button className="inline-flex h-10 items-center gap-2 rounded-lg bg-teal-400 px-4 text-sm font-semibold text-slate-950 transition hover:bg-teal-300" type="submit">
                <Filter size={15} aria-hidden="true" />
                Apply
              </button>
              <Link
                className="inline-flex h-10 items-center rounded-lg border border-white/10 px-3 text-sm font-semibold text-[#d6e8e5] transition hover:border-white/25 hover:bg-white/5"
                href={`/guild/${guildId}?days=${currentDays}`}
              >
                Clear
              </Link>
            </div>
          </form>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#8fa3ad]">
            <span>Active:</span>
            {hasFilters ? (
              chips.map((chip) => (
                <span key={chip} className="rounded-full border border-teal-300/20 bg-teal-300/10 px-2.5 py-1 text-teal-100">
                  {chip}
                </span>
              ))
            ) : (
              <span className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[#d6e8e5]">
                All members and channels
              </span>
            )}
          </div>
          {comparison ? (
            <div className="rounded-lg border border-white/10 bg-[#071012] p-4">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-[#e6f4f1]">Segment comparison</h3>
                  <p className="mt-1 text-xs text-[#8fa3ad]">
                    {comparison.windowDays}d window · {comparison.segmentActiveShare}% of active members
                  </p>
                </div>
                <span className="rounded-full border border-teal-300/20 bg-teal-300/10 px-2.5 py-1 text-xs text-teal-100">
                  Versus guild baseline
                </span>
              </div>
              <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                {comparison.metrics
                  .filter((metric) => metric.key !== "moderationActions" || metric.baselineValue > 0 || metric.segmentValue > 0)
                  .slice(0, 8)
                  .map((metric) => (
                    <SegmentComparisonCard key={metric.key} metric={metric} />
                  ))}
              </div>
              <div className="mt-4 grid gap-2 md:grid-cols-3">
                {comparison.highlights.map((highlight) => (
                  <p className="rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2 text-xs leading-5 text-[#aebec3]" key={highlight}>
                    {highlight}
                  </p>
                ))}
              </div>
            </div>
          ) : hasFilters ? (
            <p className="rounded-lg border border-white/10 bg-[#071012] px-4 py-3 text-xs text-[#8fa3ad]">
              Segment comparison becomes available after the selected segment has enough synced activity in this window.
            </p>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

function SegmentComparisonCard({ metric }: { metric: SegmentComparisonMetric }) {
  const favorable =
    metric.direction === "flat" ? "neutral" : metric.direction === metric.goodDirection ? "good" : "watch";
  const deltaClass =
    favorable === "good"
      ? "text-teal-200"
      : favorable === "watch"
        ? "text-amber-200"
        : "text-[#aebec3]";

  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.025] p-3">
      <p className="text-xs text-[#8fa3ad]">{metric.label}</p>
      <div className="mt-2 flex items-end justify-between gap-3">
        <p className="text-lg font-semibold text-[#e6f4f1]">
          {formatSegmentComparisonValue(metric, metric.segmentValue)}
        </p>
        <p className={`text-xs font-semibold ${deltaClass}`}>{formatSegmentComparisonDelta(metric)}</p>
      </div>
      <p className="mt-2 text-[11px] text-[#70858f]">
        baseline {formatSegmentComparisonValue(metric, metric.baselineValue)}
        {metric.changePct === null ? "" : ` · ${metric.changePct > 0 ? "+" : ""}${metric.changePct}%`}
      </p>
    </div>
  );
}

function SavedViewsPanel({
  activeFilters,
  canManageGuild,
  campaigns,
  channels,
  currentDays,
  enabled,
  eventExplorerEnabled,
  guildId,
  limit,
  roles,
  views,
}: {
  activeFilters: AnalyticsFilters;
  canManageGuild: boolean;
  campaigns: CampaignOption[];
  channels: ChannelOption[];
  currentDays: number;
  enabled: boolean;
  eventExplorerEnabled: boolean;
  guildId: string;
  limit: number;
  roles: RoleOption[];
  views: SavedDashboardView[];
}) {
  const atLimit = limit > 0 && views.length >= limit;
  const selectableSections = SAVED_VIEW_SECTION_IDS.filter((section) => eventExplorerEnabled || section !== "events");

  return (
    <Panel title="Saved Views">
      {!enabled ? (
        <Locked text="Saved dashboard views are available on Pro and Business." />
      ) : (
        <div className="space-y-4">
          <form action={createSavedView} className="rounded-lg border border-white/10 bg-[#071012] p-4">
            <input type="hidden" name="guildId" value={guildId} />
            <input type="hidden" name="windowDays" value={currentDays} />
            <input type="hidden" name="roleId" value={activeFilters.roleId ?? ""} />
            <input type="hidden" name="channelId" value={activeFilters.channelId ?? ""} />
            <input type="hidden" name="inviteCode" value={activeFilters.inviteCode ?? ""} />
            <input type="hidden" name="campaignId" value={activeFilters.campaignId ?? ""} />
            <div className="grid gap-3 lg:grid-cols-[1fr_220px_auto]">
              <label className="block text-sm">
                <span className="text-[#aebec3]">View name</span>
                <input
                  className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                  defaultValue={`Overview · ${currentDays}d`}
                  maxLength={80}
                  name="name"
                />
              </label>
              <label className="block text-sm">
                <span className="text-[#aebec3]">Start section</span>
                <select
                  className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                  defaultValue="overview"
                  name="section"
                >
                  {selectableSections.map((section) => (
                    <option key={section} value={section}>
                      {SAVED_VIEW_SECTIONS[section].label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="inline-flex h-10 items-center justify-center gap-2 self-end rounded-lg bg-teal-400 px-4 text-sm font-semibold text-slate-950 transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:bg-[#50636b] disabled:text-[#b6c8ce]"
                disabled={atLimit}
                type="submit"
              >
                <Bookmark size={15} aria-hidden="true" />
                Save view
              </button>
            </div>
            <p className="mt-3 text-xs leading-5 text-[#8fa3ad]">
              Stores the selected dashboard window, jump target, and active segment. Limit {views.length}/{limit}.
            </p>
          </form>

          {views.length > 0 ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {views.map((view) => (
                <SavedViewCard
                  canManageGuild={canManageGuild}
                  campaigns={campaigns}
                  channels={channels}
                  guildId={guildId}
                  key={view.id}
                  roles={roles}
                  view={view}
                />
              ))}
            </div>
          ) : (
            <EmptyState text="保存済みビューはまだありません。よく使う監視画面や週次レビューの開始地点を保存してください。" />
          )}
        </div>
      )}
    </Panel>
  );
}

function SavedViewCard({
  canManageGuild,
  campaigns,
  channels,
  guildId,
  roles,
  view,
}: {
  canManageGuild: boolean;
  campaigns: CampaignOption[];
  channels: ChannelOption[];
  guildId: string;
  roles: RoleOption[];
  view: SavedDashboardView;
}) {
  const section = SAVED_VIEW_SECTIONS[view.section as SavedViewSection] ?? SAVED_VIEW_SECTIONS.overview;
  const viewFilters = savedViewFilters(view);
  const filterSummary = savedViewFilterSummary(view, buildFilterLabelMap(viewFilters, roles, channels, campaigns));

  return (
    <article className="rounded-lg border border-white/10 bg-[#071012] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-semibold text-[#e6f4f1]">{view.name}</h3>
          <p className="mt-1 text-xs text-[#8fa3ad]">
            {section.label} · {view.windowDays}d
          </p>
        </div>
        {canManageGuild ? (
          <form action={removeSavedView}>
            <input type="hidden" name="guildId" value={guildId} />
            <input type="hidden" name="viewId" value={view.id} />
            <button
              className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-[#c8d7d3] transition hover:border-white/25 hover:bg-white/5"
              title="Delete saved view"
              type="submit"
            >
              <Trash2 size={14} aria-hidden="true" />
              <span className="sr-only">Delete saved view</span>
            </button>
          </form>
        ) : null}
      </div>
      <p className="mt-3 min-h-10 text-xs leading-5 text-[#aebec3]">{section.description}</p>
      <p className="mt-2 truncate text-xs text-[#8fa3ad]">{filterSummary}</p>
      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="text-xs text-[#8fa3ad]">{view.createdAt.toLocaleDateString("ja-JP")}</span>
        <Link
          className="inline-flex h-8 items-center gap-2 rounded-lg border border-teal-300/25 px-3 text-xs font-semibold text-teal-100 transition hover:bg-teal-300/10"
          href={savedViewHref(guildId, view)}
        >
          Open
          <ExternalLink size={13} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

function analyticsFiltersFromResponse(filters: {
  roleId: string | null;
  channelId: string | null;
  inviteCode: string | null;
  campaignId: string | null;
}): AnalyticsFilters {
  return {
    roleId: filters.roleId ?? undefined,
    channelId: filters.channelId ?? undefined,
    inviteCode: filters.inviteCode ?? undefined,
    campaignId: filters.campaignId ?? undefined,
  };
}

function buildFilterLabelParts(
  filters: AnalyticsFilters,
  roles: RoleOption[],
  channels: ChannelOption[],
  campaigns: CampaignOption[],
) {
  const labels = buildFilterLabelMap(filters, roles, channels, campaigns);
  return [
    filters.roleId ? `Role: ${labels.roleId ?? filters.roleId}` : null,
    filters.channelId ? `Channel: ${labels.channelId ?? filters.channelId}` : null,
    filters.inviteCode ? `Invite: ${labels.inviteCode ?? filters.inviteCode}` : null,
    filters.campaignId ? `Campaign: ${labels.campaignId ?? filters.campaignId}` : null,
  ].filter((part): part is string => Boolean(part));
}

function buildFilterLabelMap(
  filters: AnalyticsFilters,
  roles: RoleOption[],
  channels: ChannelOption[],
  campaigns: CampaignOption[],
): Partial<Record<keyof AnalyticsFilters, string>> {
  const role = filters.roleId ? roles.find((item) => item.id === filters.roleId) : null;
  const channel = filters.channelId ? channels.find((item) => item.id === filters.channelId) : null;
  const campaign = filters.campaignId ? campaigns.find((item) => item.id === filters.campaignId) : null;

  return {
    roleId: role?.name,
    channelId: channel ? `#${channel.name}` : undefined,
    inviteCode: filters.inviteCode,
    campaignId: campaign?.name,
  };
}

function AnnotationsPanel({
  annotations,
  canManageGuild,
  enabled,
  guildId,
  limit,
}: {
  annotations: OperationalAnnotation[];
  canManageGuild: boolean;
  enabled: boolean;
  guildId: string;
  limit: number;
}) {
  const atLimit = limit > 0 && annotations.length >= limit;

  return (
    <Panel id="annotations" title="Operational Annotations">
      {!enabled ? (
        <Locked text="Operational annotations are available on Pro and Business." />
      ) : (
        <div className="space-y-4">
          <form action={createAnnotation} className="rounded-lg border border-white/10 bg-[#071012] p-4">
            <input type="hidden" name="guildId" value={guildId} />
            <div className="grid gap-3 xl:grid-cols-[150px_180px_1fr_auto]">
              <label className="block text-sm">
                <span className="text-[#aebec3]">Date</span>
                <input
                  className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                  defaultValue={new Date().toISOString().slice(0, 10)}
                  name="occurredAt"
                  type="date"
                />
              </label>
              <label className="block text-sm">
                <span className="text-[#aebec3]">Category</span>
                <select
                  className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                  defaultValue="note"
                  name="category"
                >
                  {ANNOTATION_CATEGORY_IDS.map((category) => (
                    <option key={category} value={category}>
                      {ANNOTATION_CATEGORIES[category].label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="text-[#aebec3]">Title</span>
                <input
                  className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-[#e6f4f1]"
                  maxLength={100}
                  name="title"
                  placeholder="Campaign launch, outage, event, rule change"
                />
              </label>
              <button
                className="inline-flex h-10 items-center justify-center gap-2 self-end rounded-lg bg-teal-400 px-4 text-sm font-semibold text-slate-950 transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:bg-[#50636b] disabled:text-[#b6c8ce]"
                disabled={atLimit}
                type="submit"
              >
                <CalendarDays size={15} aria-hidden="true" />
                Add note
              </button>
            </div>
            <label className="mt-3 block text-sm">
              <span className="text-[#aebec3]">Context</span>
              <textarea
                className="mt-2 min-h-20 w-full rounded-lg border border-white/10 bg-[#081114] px-3 py-2 text-[#e6f4f1]"
                maxLength={500}
                name="body"
                placeholder="What changed, why it matters, and what to look for in the metrics."
              />
            </label>
            <p className="mt-3 text-xs leading-5 text-[#8fa3ad]">
              Attach launch, incident, event, moderation, or release context to trend reviews. Limit {annotations.length}/{limit}.
            </p>
          </form>

          {annotations.length > 0 ? (
            <div className="grid gap-3 xl:grid-cols-2">
              {annotations.map((annotation) => (
                <AnnotationCard
                  annotation={annotation}
                  canManageGuild={canManageGuild}
                  guildId={guildId}
                  key={annotation.id}
                />
              ))}
            </div>
          ) : (
            <EmptyState text="運用メモはまだありません。施策、イベント、障害、ルール変更を残すと、週次比較やsnapshotの解釈がしやすくなります。" />
          )}
        </div>
      )}
    </Panel>
  );
}

function AnnotationCard({
  annotation,
  canManageGuild,
  guildId,
}: {
  annotation: OperationalAnnotation;
  canManageGuild: boolean;
  guildId: string;
}) {
  const category = ANNOTATION_CATEGORIES[annotation.category as AnnotationCategory] ?? ANNOTATION_CATEGORIES.note;

  return (
    <article className="rounded-lg border border-white/10 bg-[#071012] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md border border-teal-300/25 bg-teal-300/10 px-2 py-1 text-xs text-teal-100">
              {category.label}
            </span>
            <span className="text-xs text-[#8fa3ad]">{annotationDateLabel(annotation)}</span>
          </div>
          <h3 className="mt-2 truncate font-semibold text-[#e6f4f1]">{annotation.title}</h3>
        </div>
        {canManageGuild ? (
          <form action={removeAnnotation}>
            <input type="hidden" name="guildId" value={guildId} />
            <input type="hidden" name="annotationId" value={annotation.id} />
            <button
              className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-[#c8d7d3] transition hover:border-white/25 hover:bg-white/5"
              title="Delete annotation"
              type="submit"
            >
              <Trash2 size={14} aria-hidden="true" />
              <span className="sr-only">Delete annotation</span>
            </button>
          </form>
        ) : null}
      </div>
      <p className="mt-3 text-sm leading-6 text-[#aebec3]">{annotation.body ?? category.description}</p>
    </article>
  );
}

function ReportSnapshotCard({
  canManageGuild,
  guildId,
  snapshot,
}: {
  canManageGuild: boolean;
  guildId: string;
  snapshot: ReportSnapshotWithSummary;
}) {
  const summary = snapshot.summary;
  const missedTargets = summary.kpiTargets.filter((target) => !target.met).length;

  return (
    <article className="rounded-lg border border-white/10 bg-[#071012] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-semibold text-[#e6f4f1]">{snapshot.title}</h3>
          <p className="mt-1 text-xs text-[#8fa3ad]">
            {snapshot.createdAt.toLocaleString("ja-JP")} · {summary.windowDays}d
          </p>
        </div>
        {canManageGuild ? (
          <form action={removeReportSnapshot}>
            <input type="hidden" name="guildId" value={guildId} />
            <input type="hidden" name="snapshotId" value={snapshot.id} />
            <button
              className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-[#c8d7d3] transition hover:border-white/25 hover:bg-white/5"
              title="Delete snapshot"
              type="submit"
            >
              <Trash2 size={14} aria-hidden="true" />
              <span className="sr-only">Delete snapshot</span>
            </button>
          </form>
        ) : null}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <SnapshotStat label="Health" value={`${summary.healthScore}/100`} />
        <SnapshotStat label="Messages" value={compactNumber(summary.totals.messages)} />
        <SnapshotStat label="Active" value={compactNumber(summary.totals.activeMembers)} />
        <SnapshotStat label="KPI below" value={String(missedTargets)} tone={missedTargets > 0 ? "amber" : "teal"} />
      </div>
      <div className="mt-3 grid gap-2 text-xs text-[#aebec3] sm:grid-cols-2">
        <span>Activation {percent(summary.totals.activationRate)} · D7 {percent(summary.totals.d7Retention)}</span>
        <span>Weekly messages {formatSnapshotChange(summary.weeklyComparison.messages)}</span>
        <span>Voice {formatHours(summary.totals.voiceSeconds)} · Moderation {compactNumber(summary.totals.moderationActions)}</span>
        <span>Silent {compactNumber(summary.onboarding.silent)} / joined {compactNumber(summary.onboarding.joined)}</span>
      </div>
      {summary.topChannels.length > 0 ? (
        <div className="mt-3 border-t border-white/10 pt-3 text-xs text-[#8fa3ad]">
          Top channels: {summary.topChannels.slice(0, 3).map((channel) => `#${channel.name}`).join(", ")}
        </div>
      ) : null}
    </article>
  );
}

function SnapshotStat({
  label,
  tone = "neutral",
  value,
}: {
  label: string;
  tone?: "neutral" | "teal" | "amber";
  value: string;
}) {
  const valueClass = tone === "teal" ? "text-teal-200" : tone === "amber" ? "text-amber-200" : "text-[#e6f4f1]";

  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.025] p-2">
      <p className="text-xs uppercase text-[#8fa3ad]">{label}</p>
      <p className={`mt-1 text-sm font-semibold ${valueClass}`}>{value}</p>
    </div>
  );
}

function Field({
  label,
  name,
  defaultValue,
  type = "text",
  min,
  max,
}: {
  label: string;
  name: string;
  defaultValue: string;
  type?: string;
  min?: number;
  max?: number;
}) {
  return (
    <label className="block text-sm">
      <span className="text-[#aebec3]">{label}</span>
      <input
        className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#071012] px-3 text-[#e6f4f1]"
        name={name}
        defaultValue={defaultValue}
        type={type}
        min={min}
        max={max}
      />
    </label>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="grid h-72 place-items-center rounded-lg border border-dashed border-white/15 text-center text-sm text-[#8fa3ad]">
      {text}
    </div>
  );
}

function IntegrationCheck({
  label,
  status,
  detail,
  tone,
}: {
  label: string;
  status: string;
  detail: string;
  tone: "teal" | "amber" | "neutral";
}) {
  const tones = {
    teal: "border-teal-300/25 bg-teal-300/10 text-teal-100",
    amber: "border-amber-300/25 bg-amber-300/10 text-amber-100",
    neutral: "border-white/10 bg-[#071012] text-[#d7e8e4]",
  };

  return (
    <div className="rounded-lg border border-white/10 bg-[#071012] p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs uppercase text-[#8fa3ad]">{label}</span>
        <span className={`rounded-md border px-2 py-1 text-xs ${tones[tone]}`}>{status}</span>
      </div>
      <p className="mt-3 text-sm leading-5 text-[#c8d7d3]">{detail}</p>
    </div>
  );
}

function SetupReadinessPanel({ readiness }: { readiness: GuildSetupReadiness }) {
  const visibleActions = readiness.actionItems.filter((item) => item.status !== "locked").slice(0, 4);

  return (
    <Panel title="Setup Readiness">
      <div className="grid gap-4 xl:grid-cols-[0.38fr_0.62fr]">
        <div className="rounded-lg border border-white/10 bg-[#071012] p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs uppercase text-[#8fa3ad]">Readiness score</p>
              <p className="mt-2 text-3xl font-semibold text-[#e6f4f1]">{readiness.score}%</p>
              <p className="mt-1 text-sm text-[#aebec3]">
                {readiness.readyItems}/{readiness.totalItems} checks ready · {readiness.plan}
              </p>
            </div>
            <SetupStatusPill status={readiness.score >= 85 ? "ready" : readiness.score >= 60 ? "watch" : "action"} />
          </div>
          <div className="mt-4 h-2 rounded-full bg-white/10">
            <div className="h-full rounded-full bg-teal-300" style={{ width: `${Math.max(4, readiness.score)}%` }} />
          </div>
          <div className="mt-4 space-y-2">
            {visibleActions.length > 0 ? (
              visibleActions.map((item) => <SetupActionRow item={item} key={item.id} />)
            ) : (
              <div className="rounded-lg border border-teal-300/20 bg-teal-300/10 p-3 text-sm text-teal-100">
                Required setup checks are ready.
              </div>
            )}
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {readiness.items.map((item) => (
            <SetupReadinessCard item={item} key={item.id} />
          ))}
        </div>
      </div>
    </Panel>
  );
}

function SetupReadinessCard({ item }: { item: SetupReadinessItem }) {
  return (
    <div className="rounded-lg border border-white/10 bg-[#071012] p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <SetupStatusIcon status={item.status} />
          <h3 className="truncate text-sm font-semibold text-[#e6f4f1]">{item.label}</h3>
        </div>
        <SetupStatusPill status={item.status} />
      </div>
      <p className="mt-3 text-sm leading-5 text-[#c8d7d3]">{item.detail}</p>
      {item.action ? <p className="mt-2 text-xs leading-5 text-amber-100">{item.action}</p> : null}
    </div>
  );
}

function SetupActionRow({ item }: { item: SetupReadinessItem }) {
  return (
    <div className="rounded-lg border border-amber-300/20 bg-amber-300/10 p-3">
      <div className="flex items-center gap-2">
        <SetupStatusIcon status={item.status} />
        <span className="text-sm font-semibold text-amber-100">{item.label}</span>
      </div>
      <p className="mt-1 text-sm leading-5 text-[#d7e8e4]">{item.action ?? item.detail}</p>
    </div>
  );
}

function SetupStatusPill({ status }: { status: SetupReadinessStatus }) {
  const classes: Record<SetupReadinessStatus, string> = {
    ready: "border-teal-300/25 bg-teal-300/10 text-teal-100",
    action: "border-rose-300/25 bg-rose-300/10 text-rose-100",
    watch: "border-amber-300/25 bg-amber-300/10 text-amber-100",
    locked: "border-white/10 bg-white/5 text-[#aebec3]",
  };

  return <span className={`shrink-0 rounded-md border px-2 py-1 text-xs ${classes[status]}`}>{SETUP_STATUS_LABELS[status]}</span>;
}

function SetupStatusIcon({ status }: { status: SetupReadinessStatus }) {
  if (status === "ready") return <CheckCircle2 className="shrink-0 text-teal-300" size={15} aria-hidden="true" />;
  if (status === "locked") return <LockKeyhole className="shrink-0 text-[#8fa3ad]" size={15} aria-hidden="true" />;
  return <AlertTriangle className={status === "action" ? "shrink-0 text-rose-300" : "shrink-0 text-amber-300"} size={15} aria-hidden="true" />;
}

function auditBackfillEventDetail(
  event: { eventType: string; createdAt: Date; metadataJson: string | null } | null,
) {
  if (!event) return "run /backfill audit-logs or pnpm audit:backfill";

  const metadata = parseEventMetadata(event.metadataJson);
  const createdAt = event.createdAt.toLocaleString("ja-JP");
  if (event.eventType === "audit_backfill_failed") {
    return `${String(metadata.reason ?? "unknown")} · ${createdAt}`;
  }

  const fetched = numberMetadata(metadata.fetched);
  const created = numberMetadata(metadata.created);
  const existing = numberMetadata(metadata.existing);
  return `${created} new / ${existing} existing / ${fetched} fetched · ${createdAt}`;
}

function dailyRollupEventDetail(
  event: { eventType: string; createdAt: Date; metadataJson: string | null } | null,
) {
  if (!event) return "run /backfill daily-rollups or pnpm rollups:rebuild";

  const metadata = parseEventMetadata(event.metadataJson);
  const createdAt = event.createdAt.toLocaleString("ja-JP");
  if (event.eventType === "daily_rollup_failed") {
    return `${String(metadata.reason ?? "unknown")} · ${createdAt}`;
  }

  const channelRows = numberMetadata(metadata.channelRows);
  const memberRows = numberMetadata(metadata.memberRows);
  const inviteRows = numberMetadata(metadata.inviteRows);
  return `${channelRows} channel / ${memberRows} member / ${inviteRows} invite rows · ${createdAt}`;
}

function ComparisonCard({
  label,
  metric,
  valueLabel,
}: {
  label: string;
  metric: { current: number; previous: number; delta: number; changePct: number | null };
  valueLabel: string;
}) {
  const positive = metric.delta > 0;
  const neutral = metric.delta === 0;
  const tone = neutral ? "text-[#8fa3ad]" : positive ? "text-teal-300" : "text-rose-300";
  const change = metric.changePct === null ? "new" : `${positive ? "+" : ""}${metric.changePct}%`;

  return (
    <div className="rounded-lg border border-white/10 bg-[#071012] p-3">
      <p className="text-xs uppercase text-[#8fa3ad]">{label}</p>
      <p className="mt-2 text-lg font-semibold text-[#e6f4f1]">{valueLabel}</p>
      <p className={`mt-1 text-xs ${tone}`}>
        {change} vs previous 7 days
      </p>
    </div>
  );
}

function ModerationStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-white/10 bg-[#071012] p-3">
      <p className="text-xs uppercase text-[#8fa3ad]">{label}</p>
      <p className="mt-2 text-lg font-semibold text-[#e6f4f1]">{value}</p>
    </div>
  );
}

function FunnelRow({
  label,
  value,
  total,
  tone = "neutral",
}: {
  label: string;
  value: number;
  total: number;
  tone?: "neutral" | "teal" | "sky" | "amber" | "rose";
}) {
  const width = total > 0 ? Math.max(4, Math.round((value / total) * 100)) : 0;
  const tones = {
    neutral: "bg-white/30",
    teal: "bg-teal-300",
    sky: "bg-sky-300",
    amber: "bg-amber-300",
    rose: "bg-rose-300",
  };

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-3 text-sm">
        <span className="text-[#c8d7d3]">{label}</span>
        <span className="font-mono text-xs text-[#8fa3ad]">
          {value} · {total > 0 ? percent((value / total) * 100) : "0%"}
        </span>
      </div>
      <div className="h-2 rounded-full bg-white/10">
        <div className={`h-full rounded-full ${tones[tone]}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function InviteCampaignAssignment({
  campaignId,
  campaigns,
  canManage,
  guildId,
  inviteCode,
}: {
  campaignId: string | null;
  campaigns: InviteCampaignPerformance[];
  canManage: boolean;
  guildId: string;
  inviteCode: string;
}) {
  const current = campaigns.find((campaign) => campaign.id === campaignId);
  if (!canManage) {
    return <span className="text-xs text-[#c8d7d3]">{current?.name ?? "Unassigned"}</span>;
  }

  return (
    <form action={assignInviteCampaign} className="flex min-w-52 gap-2">
      <input type="hidden" name="guildId" value={guildId} />
      <input type="hidden" name="inviteCode" value={inviteCode} />
      <select
        className="h-9 min-w-0 flex-1 rounded-lg border border-white/10 bg-[#081114] px-2 text-xs text-[#e6f4f1]"
        defaultValue={campaignId ?? ""}
        name="campaignId"
      >
        <option value="">Unassigned</option>
        {campaigns.map((campaign) => (
          <option key={campaign.id} value={campaign.id}>
            {campaign.name}
          </option>
        ))}
      </select>
      <button
        className="h-9 rounded-lg border border-white/10 px-3 text-xs font-semibold text-[#c8d7d3] transition hover:border-teal-300/35 hover:bg-teal-300/10"
        type="submit"
      >
        Save
      </button>
    </form>
  );
}

function InviteCampaignPanel({
  campaigns,
  canManage,
  guildId,
  limit,
}: {
  campaigns: InviteCampaignPerformance[];
  canManage: boolean;
  guildId: string;
  limit: number;
}) {
  return (
    <div className="space-y-4">
      {canManage ? (
        <form action={createInviteCampaign} className="rounded-lg border border-white/10 bg-[#071012] p-3">
          <input type="hidden" name="guildId" value={guildId} />
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-xs text-[#8fa3ad]">
              Campaign
              <input
                className="mt-1 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-sm text-[#e6f4f1]"
                maxLength={80}
                name="name"
                placeholder="Summer collab"
                required
              />
            </label>
            <label className="block text-xs text-[#8fa3ad]">
              Source
              <input
                className="mt-1 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-sm text-[#e6f4f1]"
                maxLength={80}
                name="source"
                placeholder="creator, ad, event"
              />
            </label>
            <label className="block text-xs text-[#8fa3ad]">
              Owner
              <input
                className="mt-1 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-sm text-[#e6f4f1]"
                maxLength={80}
                name="owner"
                placeholder="@ops"
              />
            </label>
            <label className="block text-xs text-[#8fa3ad]">
              Notes
              <input
                className="mt-1 h-10 w-full rounded-lg border border-white/10 bg-[#081114] px-3 text-sm text-[#e6f4f1]"
                maxLength={500}
                name="notes"
                placeholder="sponsor package, launch week"
              />
            </label>
          </div>
          <button
            className="mt-3 inline-flex h-9 items-center rounded-lg bg-teal-400 px-3 text-xs font-semibold text-slate-950 transition hover:bg-teal-300"
            disabled={campaigns.length >= limit}
            type="submit"
          >
            Add campaign
          </button>
          <span className="ml-3 text-xs text-[#8fa3ad]">
            {campaigns.length}/{limit}
          </span>
        </form>
      ) : null}

      {campaigns.length === 0 ? (
        <p className="rounded-lg border border-white/10 bg-[#071012] p-3 text-sm leading-6 text-[#aebec3]">
          Campaigns group invite codes into launches, collaborations, and paid acquisition pushes so growth quality is easy to review.
        </p>
      ) : (
        <div className="space-y-2">
          {campaigns.slice(0, 6).map((campaign) => (
            <div className="rounded-lg border border-white/10 bg-[#071012] p-3" key={campaign.id}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link
                    className="block truncate text-sm font-semibold text-teal-200 transition hover:text-teal-100"
                    href={`/guild/${guildId}/campaigns/${campaign.id}`}
                  >
                    {campaign.name}
                  </Link>
                  <p className="mt-1 text-xs text-[#8fa3ad]">
                    {campaign.source ?? "source n/a"} · {campaign.owner ?? "owner n/a"} · {campaign.inviteCodes.length} invites
                  </p>
                </div>
                {canManage ? (
                  <form action={removeInviteCampaign}>
                    <input type="hidden" name="guildId" value={guildId} />
                    <input type="hidden" name="campaignId" value={campaign.id} />
                    <button className="text-xs text-rose-200 transition hover:text-rose-100" type="submit">
                      Remove
                    </button>
                  </form>
                ) : null}
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-[#aebec3]">
                <span>{compactNumber(campaign.joins)} joins</span>
                <span>Activated {percent(campaign.activationRate)}</span>
                <span>D7 {percent(campaign.d7Retention)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ExportLink({
  days,
  filters,
  guildId,
  kind,
  label,
}: {
  days: number;
  filters: AnalyticsFilters;
  guildId: string;
  kind: string;
  label: string;
}) {
  const params = analyticsFilterQuery(filters);
  params.set("days", String(days));
  params.set("kind", kind);

  return (
    <a
      className="inline-flex min-h-20 items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#071012] px-4 py-3 text-sm text-[#d7e8e4] transition hover:border-teal-300/35 hover:bg-teal-300/10"
      href={`/api/guilds/${guildId}/export?${params.toString()}`}
    >
      <span>
        <span className="block font-semibold">{label}</span>
        <span className="mt-1 block text-xs text-[#8fa3ad]">{days}-day CSV</span>
      </span>
      <FileDown size={16} aria-hidden="true" />
    </a>
  );
}

function ApiUsageHistory({ logs, requestsPerMinute }: { logs: ApiUsageLogWithToken[]; requestsPerMinute: number }) {
  return (
    <div className="rounded-lg border border-white/10 bg-[#071012] p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-[#e6f4f1]">API usage</h3>
        <span className="rounded-full border border-white/10 px-2 py-1 text-[11px] text-[#8fa3ad]">
          {requestsPerMinute} req/min
        </span>
      </div>
      {logs.length === 0 ? (
        <p className="text-sm text-[#8fa3ad]">Bearer API requests will appear here with token, route, status, and window details.</p>
      ) : (
        <div className="space-y-2">
          {logs.map((log) => {
            const summary = summarizeApiUsageLog(log);
            return (
              <div className="grid gap-2 rounded-lg border border-white/10 bg-black/10 p-3 text-sm md:grid-cols-[1fr_auto]" key={log.id}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <ShieldCheck className={log.rateLimited ? "text-amber-300" : "text-teal-300"} size={15} aria-hidden="true" />
                    <span className="font-semibold text-[#d7e8e4]">{summary.routeLabel}</span>
                    <span className="font-mono text-xs text-[#8fa3ad]">{summary.detailLabel}</span>
                  </div>
                  <p className="mt-1 break-all font-mono text-xs text-[#8fa3ad]">{summary.tokenLabel}</p>
                </div>
                <div className="text-left text-xs text-[#8fa3ad] md:text-right">
                  <div className={log.rateLimited || log.statusCode >= 400 ? "text-amber-200" : "text-[#c8d7d3]"}>
                    {summary.statusLabel}
                  </div>
                  <div>{log.createdAt.toLocaleString("ja-JP")}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ExportHistory({ jobs }: { jobs: DataExportJob[] }) {
  return (
    <div className="rounded-lg border border-white/10 bg-[#071012] p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-[#e6f4f1]">Export history</h3>
        <span className="rounded-full border border-white/10 px-2 py-1 text-[11px] text-[#8fa3ad]">{jobs.length} recent</span>
      </div>
      {jobs.length === 0 ? (
        <p className="text-sm text-[#8fa3ad]">CSV export history will appear after the first download or API export request.</p>
      ) : (
        <div className="space-y-2">
          {jobs.map((job) => {
            const summary = summarizeDataExportJob(job);
            return (
              <div className="grid gap-2 rounded-lg border border-white/10 bg-black/10 p-3 text-sm md:grid-cols-[1fr_auto]" key={job.id}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileText className="text-teal-300" size={15} aria-hidden="true" />
                    <span className="font-semibold text-[#d7e8e4]">{summary.kindLabel}</span>
                    <span className="font-mono text-xs text-[#8fa3ad]">
                      {summary.windowDays ? `${summary.windowDays}d` : "legacy"} · {summary.rowCount === null ? "rows n/a" : `${compactNumber(summary.rowCount)} rows`}
                    </span>
                  </div>
                  <p className="mt-1 break-all font-mono text-xs text-[#8fa3ad]">{summary.fileName ?? job.path ?? job.id}</p>
                </div>
                <div className="text-left text-xs text-[#8fa3ad] md:text-right">
                  <div>{summary.actorLabel}</div>
                  <div>
                    {summary.statusLabel} · {job.createdAt.toLocaleString("ja-JP")}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Locked({ text }: { text: string }) {
  return (
    <div className="flex min-h-24 items-center gap-3 rounded-lg border border-white/10 bg-[#071012] p-4 text-sm text-[#aebec3]">
      <LockKeyhole className="shrink-0 text-amber-300" size={16} aria-hidden="true" />
      {text}
    </div>
  );
}

function Banner({ text, tone }: { text: string; tone: "teal" | "amber" | "rose" }) {
  const classes = {
    teal: "border-teal-300/25 bg-teal-300/10 text-teal-100",
    amber: "border-amber-300/25 bg-amber-300/10 text-amber-100",
    rose: "border-rose-300/25 bg-rose-300/10 text-rose-100",
  };
  return <div className={`rounded-lg border px-4 py-3 text-sm ${classes[tone]}`}>{text}</div>;
}

function severityClass(severity: string) {
  if (severity === "CRITICAL") return "mt-0.5 shrink-0 text-rose-300";
  if (severity === "WATCH") return "mt-0.5 shrink-0 text-amber-300";
  return "mt-0.5 shrink-0 text-teal-300";
}

function playbookPriorityBadgeClass(priority: GrowthPlaybook["priority"]) {
  if (priority === "critical") {
    return "rounded-md border border-rose-300/30 bg-rose-300/10 px-2 py-1 text-xs font-semibold text-rose-100";
  }
  if (priority === "high") {
    return "rounded-md border border-amber-300/30 bg-amber-300/10 px-2 py-1 text-xs font-semibold text-amber-100";
  }
  return "rounded-md border border-teal-300/25 bg-teal-300/10 px-2 py-1 text-xs font-semibold text-teal-100";
}

function riskBadgeClass(level: RetentionRiskMember["riskLevel"]) {
  if (level === "critical") {
    return "inline-flex rounded-md border border-rose-300/30 bg-rose-300/10 px-2 py-1 text-xs font-semibold text-rose-100";
  }
  if (level === "silent_newcomer") {
    return "inline-flex rounded-md border border-amber-300/30 bg-amber-300/10 px-2 py-1 text-xs font-semibold text-amber-100";
  }
  return "inline-flex rounded-md border border-sky-300/25 bg-sky-300/10 px-2 py-1 text-xs font-semibold text-sky-100";
}

function riskLevelLabel(level: RetentionRiskMember["riskLevel"]) {
  if (level === "critical") return "Critical";
  if (level === "silent_newcomer") return "Silent newcomer";
  return "Watch";
}

function formatDateShort(value: string) {
  return new Date(value).toLocaleDateString("ja-JP");
}

function daysLabel(days: number | null, suffix: string) {
  if (days === null) return "unknown";
  return `${days.toLocaleString("ja-JP")}d ${suffix}`;
}

function SeverityDot({ severity }: { severity: string }) {
  const color =
    severity === "CRITICAL" ? "bg-rose-300" : severity === "WATCH" ? "bg-amber-300" : "bg-teal-300";
  return <span className={`h-2 w-2 rounded-full ${color}`} />;
}

function roleColor(color: number) {
  if (!color) return "#8fa3ad";
  return `#${color.toString(16).padStart(6, "0")}`;
}

function parseMissingPermissions(value: string) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function parseStringArray(value: string) {
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((item): item is string => typeof item === "string" && item.length > 0))];
  } catch {
    return [];
  }
}

function parseEventMetadata(value: string | null) {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function numberMetadata(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("ja-JP") : "0";
}

type BriefDeliveryEventStatus = BriefSendStatus | "pending" | "none";

function briefDeliveryEventStatus(
  eventType?: string,
  metadata: Record<string, unknown> = {},
): BriefDeliveryEventStatus {
  if (metadata.status === "sent" || metadata.status === "skipped" || metadata.status === "failed") {
    return metadata.status;
  }
  if (eventType === "brief_sent") return "sent";
  if (eventType === "brief_failed") return "failed";
  if (eventType === "brief_send_requested") return "pending";
  return "none";
}

function briefDeliveryStatusLabel(status: BriefDeliveryEventStatus) {
  if (status === "sent") return "Sent";
  if (status === "skipped") return "Skipped";
  if (status === "failed") return "Failed";
  if (status === "pending") return "Requested";
  return "Not run";
}

function briefDeliveryStatusClass(status: BriefDeliveryEventStatus) {
  const classes: Record<BriefDeliveryEventStatus, string> = {
    sent: "border-teal-300/25 bg-teal-300/10 text-teal-100",
    skipped: "border-amber-300/25 bg-amber-300/10 text-amber-100",
    failed: "border-rose-300/25 bg-rose-300/10 text-rose-100",
    pending: "border-sky-300/25 bg-sky-300/10 text-sky-100",
    none: "border-white/10 bg-white/5 text-[#aebec3]",
  };

  return `rounded-md border px-2 py-1 text-xs ${classes[status]}`;
}

function briefDeliveryEventDetail(
  event: { eventType: string; createdAt: Date; metadataJson: string | null },
  metadata: Record<string, unknown>,
) {
  const status = briefDeliveryEventStatus(event.eventType, metadata);
  const createdAt = event.createdAt.toLocaleString("ja-JP");
  const reason = stringMetadata(metadata.reason);

  if ((status === "failed" || status === "skipped") && reason) {
    return `${briefResultText(reason)} · ${createdAt}`;
  }
  if (status === "sent") {
    return `Score ${numberMetadata(metadata.score)}/100 · risks ${numberMetadata(metadata.risks)} · actions ${numberMetadata(metadata.actions)} · ${createdAt}`;
  }
  if (status === "pending") return `Manual request recorded · ${createdAt}`;
  return `Recorded at ${createdAt}`;
}

function briefDeliveryResultValue(metadata: Record<string, unknown>, status: BriefDeliveryEventStatus) {
  if (status === "sent") return `Sent · ${numberMetadata(metadata.score)}/100`;
  if (status === "failed" || status === "skipped" || status === "pending") return briefDeliveryStatusLabel(status);
  return "n/a";
}

function briefDeliveryResultDetail(metadata: Record<string, unknown>, status: BriefDeliveryEventStatus) {
  const reason = stringMetadata(metadata.reason);
  const channelId = stringMetadata(metadata.channelId);
  const frequency = stringMetadata(metadata.frequency);
  const messageId = stringMetadata(metadata.messageId);

  if ((status === "failed" || status === "skipped") && reason) return briefResultText(reason);
  if (status === "sent") {
    return [channelId ? `channel ${channelId}` : null, frequency ? digestFrequencyLabel(frequency) : null, messageId ? `message ${messageId}` : null]
      .filter((item): item is string => Boolean(item))
      .join(" · ") || "Delivered to Discord.";
  }
  if (status === "pending") return "A manual send request was recorded without a final result.";
  return "No Discord delivery result yet.";
}

function stringMetadata(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function parseDashboardDays(value?: string) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 30;
  return Math.max(7, Math.min(1095, Math.floor(parsed)));
}

function parseEventKind(value?: string): EventExplorerKind {
  return EVENT_EXPLORER_KINDS.includes(value as EventExplorerKind) ? value as EventExplorerKind : "all";
}

function eventExplorerApiHref(report: EventExplorerReport) {
  const params = new URLSearchParams({
    kind: report.query.kind,
    limit: "50",
  });
  if (report.query.q) params.set("q", report.query.q);
  if (report.query.userId) params.set("userId", report.query.userId);
  if (report.query.channelId) params.set("channelId", report.query.channelId);
  if (report.nextCursor) params.set("before", report.nextCursor);
  return `/api/guilds/${report.guild.id}/events?${params.toString()}`;
}

function eventKindLabel(kind: EventExplorerKind | EventExplorerEvent["kind"]) {
  if (kind === "all") return "All";
  if (kind === "message") return "Message";
  if (kind === "voice") return "Voice";
  if (kind === "audit") return "Audit";
  return "Operational";
}

function eventKindBadgeClass(kind: EventExplorerEvent["kind"]) {
  if (kind === "message") return "rounded-md border border-sky-300/25 bg-sky-300/10 px-2 py-1 text-xs text-sky-100";
  if (kind === "voice") return "rounded-md border border-teal-300/25 bg-teal-300/10 px-2 py-1 text-xs text-teal-100";
  if (kind === "audit") return "rounded-md border border-amber-300/25 bg-amber-300/10 px-2 py-1 text-xs text-amber-100";
  return "rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-xs text-[#d7e8e4]";
}

function formatEventTime(value: string) {
  return new Date(value).toLocaleString("ja-JP");
}

function metadataSummary(metadata: EventExplorerEvent["metadata"]) {
  const entries = Object.entries(metadata).filter(([, value]) => value !== null && value !== "");
  if (entries.length === 0) return "n/a";
  return entries
    .slice(0, 4)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(" · ");
}

function formatKpiValue(metric: KpiTargetMetric, value: number, signed = false) {
  const rounded = Math.round(value);
  const prefix = signed && rounded > 0 ? "+" : "";
  if (metric === "health_score") return `${prefix}${rounded}/100`;
  return `${prefix}${rounded}%`;
}

function customMonitorMetric(value: string): CustomMonitorMetric {
  return isCustomMonitorMetric(value) ? value : "message_count";
}

function customMonitorOperator(value: string): CustomMonitorOperator {
  return isCustomMonitorOperator(value) ? value : "lte";
}

function customMonitorStatusClass(state: string) {
  if (state === "Breached") {
    return "rounded-md border border-amber-300/30 bg-amber-300/10 px-2 py-1 text-xs font-semibold text-amber-100";
  }
  if (state === "OK") {
    return "rounded-md border border-teal-300/25 bg-teal-300/10 px-2 py-1 text-xs font-semibold text-teal-100";
  }
  return "rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-xs font-semibold text-[#aebec3]";
}

function operatingBriefStatusLabel(status: OperatingBriefStatus) {
  if (status === "critical") return "Critical";
  if (status === "watch") return "Watch";
  return "Good";
}

function operatingBriefStatusClass(status: OperatingBriefStatus) {
  if (status === "critical") {
    return "rounded-md border border-rose-300/30 bg-rose-300/10 px-2 py-1 text-xs font-semibold text-rose-100";
  }
  if (status === "watch") {
    return "rounded-md border border-amber-300/30 bg-amber-300/10 px-2 py-1 text-xs font-semibold text-amber-100";
  }
  return "rounded-md border border-teal-300/25 bg-teal-300/10 px-2 py-1 text-xs font-semibold text-teal-100";
}

function forecastRiskLabel(level: ForecastRiskLevel) {
  if (level === "critical") return "Critical";
  if (level === "watch") return "Watch";
  return "Stable";
}

function forecastRiskBadgeClass(level: ForecastRiskLevel) {
  if (level === "critical") {
    return "rounded-md border border-rose-300/30 bg-rose-300/10 px-2 py-1 text-xs font-semibold text-rose-100";
  }
  if (level === "watch") {
    return "rounded-md border border-amber-300/30 bg-amber-300/10 px-2 py-1 text-xs font-semibold text-amber-100";
  }
  return "rounded-md border border-teal-300/25 bg-teal-300/10 px-2 py-1 text-xs font-semibold text-teal-100";
}

function forecastChangeClass(value: number | null) {
  if (value === null) return "font-semibold text-sky-200";
  if (value > 0) return "font-semibold text-teal-200";
  if (value < 0) return "font-semibold text-amber-200";
  return "font-semibold text-[#d7e8e4]";
}

function formatSnapshotChange(value: number | null) {
  if (value === null) return "new";
  if (value > 0) return `+${value}%`;
  return `${value}%`;
}
