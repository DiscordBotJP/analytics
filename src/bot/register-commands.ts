import "dotenv/config";
import { ChannelType, PermissionFlagsBits, REST, Routes, SlashCommandBuilder } from "discord.js";
import { ANNOTATION_CATEGORIES, ANNOTATION_CATEGORY_IDS } from "@/lib/annotations";
import { COUNTER_METRICS, COUNTER_METRIC_IDS } from "@/lib/counters";
import { CUSTOM_MONITOR_METRICS, CUSTOM_MONITOR_METRIC_IDS, CUSTOM_MONITOR_OPERATORS, CUSTOM_MONITOR_OPERATOR_IDS } from "@/lib/custom-monitors";
import { DIGEST_FREQUENCIES } from "@/lib/digest-config";
import { EVENT_EXPLORER_KINDS } from "@/lib/event-explorer";
import { KPI_TARGET_METRICS, KPI_TARGET_METRIC_IDS } from "@/lib/kpi-targets";
import { SAVED_VIEW_SECTIONS, SAVED_VIEW_SECTION_IDS } from "@/lib/saved-views";

const token = process.env.DISCORD_BOT_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;

if (!token || !clientId) {
  throw new Error("DISCORD_BOT_TOKEN and DISCORD_CLIENT_ID are required.");
}

const commands = [
  new SlashCommandBuilder()
    .setName("analytics")
    .setDescription("DiscordBotJp Analytics のダッシュボードを開きます")
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName("health")
    .setDescription("このサーバーの直近ヘルススコアを表示します")
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName("insights")
    .setDescription("保存済みの改善インサイトを生成して表示します")
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName("playbooks")
    .setDescription("Pro growth playbooks の優先アクションを表示します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName("forecast")
    .setDescription("Pro 7-day forecasts を表示します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addIntegerOption((option) =>
      option
        .setName("days")
        .setDescription("予測に使う履歴日数")
        .setMinValue(14)
        .setMaxValue(1095)
        .setRequired(false),
    ),
  new SlashCommandBuilder()
    .setName("brief")
    .setDescription("Pro weekly operating brief を表示します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addIntegerOption((option) =>
      option
        .setName("days")
        .setDescription("Brief に使う分析期間")
        .setMinValue(7)
        .setMaxValue(1095)
        .setRequired(false),
    )
    .addBooleanOption((option) =>
      option
        .setName("deliver")
        .setDescription("設定済みの運用チャンネルへ送信する")
        .setRequired(false),
    ),
  new SlashCommandBuilder()
    .setName("media-kit")
    .setDescription("Pro community media kit を表示します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addIntegerOption((option) =>
      option
        .setName("days")
        .setDescription("Media Kit に使う分析期間")
        .setMinValue(7)
        .setMaxValue(1095)
        .setRequired(false),
    ),
  new SlashCommandBuilder()
    .setName("risks")
    .setDescription("Pro retention risk report を表示します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addIntegerOption((option) =>
      option
        .setName("take")
        .setDescription("表示する優先メンバー数")
        .setMinValue(1)
        .setMaxValue(25)
        .setRequired(false),
    ),
  new SlashCommandBuilder()
    .setName("events")
    .setDescription("Business Event Explorer の直近メタデータイベントを表示します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addStringOption((option) =>
      option
        .setName("kind")
        .setDescription("表示するイベント種別")
        .setRequired(false)
        .addChoices(...eventKindChoices()),
    )
    .addIntegerOption((option) =>
      option
        .setName("limit")
        .setDescription("表示するイベント数")
        .setMinValue(1)
        .setMaxValue(25)
        .setRequired(false),
    )
    .addUserOption((option) => option.setName("user").setDescription("対象ユーザー").setRequired(false))
    .addChannelOption((option) =>
      option
        .setName("channel")
        .setDescription("対象チャンネル")
        .addChannelTypes(
          ChannelType.GuildText,
          ChannelType.GuildAnnouncement,
          ChannelType.GuildVoice,
          ChannelType.GuildStageVoice,
          ChannelType.GuildForum,
          ChannelType.GuildMedia,
        )
        .setRequired(false),
    )
    .addStringOption((option) =>
      option
        .setName("q")
        .setDescription("action type や event type などの検索語")
        .setMaxLength(120)
        .setRequired(false),
    ),
  new SlashCommandBuilder()
    .setName("roles")
    .setDescription("ロール別の活動・維持率セグメントを表示します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName("segment")
    .setDescription("Pro custom segment を全体平均との差分で比較します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) =>
      subcommand
        .setName("compare")
        .setDescription("role/channel/invite/campaign をguild全体と比較します")
        .addIntegerOption((option) =>
          option
            .setName("days")
            .setDescription("比較する分析期間")
            .setMinValue(7)
            .setMaxValue(1095)
            .setRequired(false),
        )
        .addRoleOption((option) =>
          option
            .setName("role")
            .setDescription("比較するロール")
            .setRequired(false),
        )
        .addChannelOption((option) =>
          option
            .setName("channel")
            .setDescription("比較するチャンネル")
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
              ChannelType.GuildVoice,
              ChannelType.GuildStageVoice,
              ChannelType.GuildForum,
              ChannelType.GuildMedia,
            )
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("invite")
            .setDescription("比較する招待コード")
            .setMaxLength(64)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("campaign")
            .setDescription("比較するキャンペーン名またはID")
            .setMaxLength(100)
            .setRequired(false),
        ),
    ),
  new SlashCommandBuilder()
    .setName("moderation")
    .setDescription("監査ログからモデレーション運用状況を表示します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName("channel")
    .setDescription("指定チャンネルのPro drilldownを表示します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addChannelOption((option) =>
      option
        .setName("channel")
        .setDescription("分析するチャンネル")
        .addChannelTypes(
          ChannelType.GuildText,
          ChannelType.GuildAnnouncement,
          ChannelType.GuildVoice,
          ChannelType.GuildStageVoice,
          ChannelType.GuildForum,
          ChannelType.GuildMedia,
        )
        .setRequired(true),
    ),
  new SlashCommandBuilder()
    .setName("member")
    .setDescription("指定メンバーのPro drilldownを表示します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addUserOption((option) => option.setName("user").setDescription("分析するメンバー").setRequired(true)),
  new SlashCommandBuilder()
    .setName("cohort")
    .setDescription("指定週のPro retention cohort drilldownを表示します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addStringOption((option) =>
      option
        .setName("start")
        .setDescription("週開始日 YYYY-MM-DD")
        .setRequired(true),
    ),
  new SlashCommandBuilder()
    .setName("campaign")
    .setDescription("Pro invite campaigns を管理します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand.setName("list").setDescription("invite campaigns を表示します"))
    .addSubcommand((subcommand) =>
      subcommand
        .setName("show")
        .setDescription("invite campaign drilldown を表示します")
        .addStringOption((option) =>
          option
            .setName("campaign")
            .setDescription("campaign name または id")
            .setMaxLength(100)
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("create")
        .setDescription("invite campaign を作成します")
        .addStringOption((option) =>
          option
            .setName("name")
            .setDescription("campaign name")
            .setMaxLength(80)
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("source")
            .setDescription("creator, ad, event など")
            .setMaxLength(80)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("owner")
            .setDescription("campaign owner")
            .setMaxLength(80)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("notes")
            .setDescription("campaign notes")
            .setMaxLength(500)
            .setRequired(false),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("assign")
        .setDescription("invite code を campaign に割り当てます")
        .addStringOption((option) =>
          option
            .setName("code")
            .setDescription("invite code")
            .setMaxLength(32)
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("campaign")
            .setDescription("campaign name または id")
            .setMaxLength(100)
            .setRequired(true),
        ),
    ),
  new SlashCommandBuilder()
    .setName("annotation")
    .setDescription("Pro operational annotations を管理します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand.setName("list").setDescription("最近の annotations を表示します"))
    .addSubcommand((subcommand) =>
      subcommand
        .setName("impact")
        .setDescription("annotation前後7日のImpact Reviewを表示します")
        .addStringOption((option) =>
          option
            .setName("annotation")
            .setDescription("annotation id。未指定なら最新")
            .setMaxLength(100)
            .setRequired(false),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("add")
        .setDescription("運用メモをタイムラインに追加します")
        .addStringOption((option) =>
          option
            .setName("title")
            .setDescription("annotation title")
            .setMaxLength(100)
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("category")
            .setDescription("annotation category")
            .setRequired(true)
            .addChoices(...annotationChoices()),
        )
        .addStringOption((option) =>
          option
            .setName("date")
            .setDescription("YYYY-MM-DD。省略時は今日")
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("body")
            .setDescription("context note")
            .setMaxLength(500)
            .setRequired(false),
        ),
    ),
  new SlashCommandBuilder()
    .setName("digest")
    .setDescription("Discord digest 通知を管理します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand.setName("status").setDescription("Digest 設定を表示します"))
    .addSubcommand((subcommand) =>
      subcommand
        .setName("set-channel")
        .setDescription("Digest の送信先を設定します")
        .addChannelOption((option) =>
          option
            .setName("channel")
            .setDescription("送信先チャンネル")
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(false),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("set-frequency")
        .setDescription("Digest の配信頻度を設定します")
        .addStringOption((option) =>
          option
            .setName("frequency")
            .setDescription("配信頻度")
            .setRequired(true)
            .addChoices(...digestFrequencyChoices()),
        ),
    )
    .addSubcommand((subcommand) => subcommand.setName("send-now").setDescription("ダイジェストを今すぐ送信します"))
    .addSubcommand((subcommand) => subcommand.setName("disable").setDescription("Digest を停止します")),
  new SlashCommandBuilder()
    .setName("counters")
    .setDescription("Pro stat counters を管理します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) =>
      subcommand
        .setName("set")
        .setDescription("カウンターをチャンネルに設定します")
        .addStringOption((option) =>
          option
            .setName("metric")
            .setDescription("表示する指標")
            .setRequired(true)
            .addChoices(...counterChoices()),
        )
        .addChannelOption((option) =>
          option
            .setName("channel")
            .setDescription("名前を更新するチャンネル")
            .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(true),
        )
        .addStringOption((option) =>
          option
            .setName("template")
            .setDescription("例: {label}: {value}")
            .setRequired(false),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("remove")
        .setDescription("カウンターを無効化します")
        .addStringOption((option) =>
          option
            .setName("metric")
            .setDescription("無効化する指標")
            .setRequired(true)
            .addChoices(...counterChoices()),
        ),
    )
    .addSubcommand((subcommand) => subcommand.setName("list").setDescription("有効なカウンターを表示します"))
    .addSubcommand((subcommand) => subcommand.setName("update-now").setDescription("カウンターを今すぐ更新します")),
  new SlashCommandBuilder()
    .setName("targets")
    .setDescription("Pro KPI targets を管理します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand.setName("list").setDescription("KPI targets を表示します"))
    .addSubcommand((subcommand) =>
      subcommand
        .setName("set")
        .setDescription("KPI target を設定します")
        .addStringOption((option) =>
          option
            .setName("metric")
            .setDescription("対象KPI")
            .setRequired(true)
            .addChoices(...kpiTargetChoices()),
        )
        .addIntegerOption((option) =>
          option
            .setName("target")
            .setDescription("目標値 0-100")
            .setMinValue(0)
            .setMaxValue(100)
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("remove")
        .setDescription("KPI target を無効化します")
        .addStringOption((option) =>
          option
            .setName("metric")
            .setDescription("対象KPI")
            .setRequired(true)
            .addChoices(...kpiTargetChoices()),
        ),
    )
    .addSubcommand((subcommand) => subcommand.setName("send-now").setDescription("未達KPI target alert を今すぐ送信します")),
  new SlashCommandBuilder()
    .setName("monitor")
    .setDescription("Pro custom monitors を管理します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand.setName("status").setDescription("Custom monitors の状態を表示します"))
    .addSubcommand((subcommand) =>
      subcommand
        .setName("set")
        .setDescription("Custom monitor を追加します")
        .addStringOption((option) =>
          option
            .setName("metric")
            .setDescription("監視する指標")
            .setRequired(true)
            .addChoices(...customMonitorMetricChoices()),
        )
        .addStringOption((option) =>
          option
            .setName("condition")
            .setDescription("通知条件")
            .setRequired(true)
            .addChoices(...customMonitorOperatorChoices()),
        )
        .addNumberOption((option) =>
          option
            .setName("threshold")
            .setDescription("しきい値")
            .setMinValue(0)
            .setRequired(true),
        )
        .addIntegerOption((option) =>
          option
            .setName("days")
            .setDescription("監視期間")
            .setMinValue(1)
            .setMaxValue(1095)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("name")
            .setDescription("monitor name")
            .setMaxLength(80)
            .setRequired(false),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("remove")
        .setDescription("Custom monitor を無効化します")
        .addStringOption((option) =>
          option
            .setName("id")
            .setDescription("monitor id")
            .setRequired(true),
        ),
    )
    .addSubcommand((subcommand) => subcommand.setName("send-now").setDescription("Custom monitor alert を今すぐ送信します")),
  new SlashCommandBuilder()
    .setName("snapshot")
    .setDescription("Pro report snapshots を作成・表示します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) =>
      subcommand
        .setName("create")
        .setDescription("現在の分析サマリーを保存します")
        .addStringOption((option) =>
          option
            .setName("title")
            .setDescription("snapshot title")
            .setMaxLength(80)
            .setRequired(false),
        )
        .addIntegerOption((option) =>
          option
            .setName("days")
            .setDescription("保存する分析期間")
            .setMinValue(7)
            .setMaxValue(1095)
            .setRequired(false),
        ),
    )
    .addSubcommand((subcommand) => subcommand.setName("list").setDescription("最近の report snapshots を表示します")),
  new SlashCommandBuilder()
    .setName("view")
    .setDescription("Pro saved dashboard views を管理します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand.setName("list").setDescription("保存済み dashboard views を表示します"))
    .addSubcommand((subcommand) =>
      subcommand
        .setName("save")
        .setDescription("dashboard view を保存します")
        .addStringOption((option) =>
          option
            .setName("section")
            .setDescription("開きたい dashboard section")
            .setRequired(true)
            .addChoices(...savedViewChoices()),
        )
        .addStringOption((option) =>
          option
            .setName("name")
            .setDescription("view name")
            .setMaxLength(80)
            .setRequired(false),
        )
        .addIntegerOption((option) =>
          option
            .setName("days")
            .setDescription("保存する分析期間")
            .setMinValue(7)
            .setMaxValue(1095)
            .setRequired(false),
        )
        .addRoleOption((option) =>
          option
            .setName("role")
            .setDescription("任意: このロールのメンバーに絞ります")
            .setRequired(false),
        )
        .addChannelOption((option) =>
          option
            .setName("channel")
            .setDescription("任意: このチャンネルの活動者に絞ります")
            .addChannelTypes(
              ChannelType.GuildText,
              ChannelType.GuildAnnouncement,
              ChannelType.GuildVoice,
              ChannelType.GuildStageVoice,
              ChannelType.GuildForum,
              ChannelType.GuildMedia,
            )
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("invite")
            .setDescription("任意: 招待コードに絞ります")
            .setMaxLength(64)
            .setRequired(false),
        )
        .addStringOption((option) =>
          option
            .setName("campaign")
            .setDescription("任意: キャンペーン名またはIDに絞ります")
            .setMaxLength(100)
            .setRequired(false),
        ),
    ),
  new SlashCommandBuilder()
    .setName("exports")
    .setDescription("CSV export と Business API usage を表示します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand.setName("history").setDescription("最近の CSV export 履歴を表示します"))
    .addSubcommand((subcommand) => subcommand.setName("api-usage").setDescription("最近の Business API usage を表示します")),
  new SlashCommandBuilder()
    .setName("alerts")
    .setDescription("異常検知アラートを確認・送信します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand.setName("status").setDescription("異常検知アラート設定を表示します"))
    .addSubcommand((subcommand) => subcommand.setName("send-now").setDescription("未通知の異常アラートを今すぐ送信します")),
  new SlashCommandBuilder()
    .setName("backfill")
    .setDescription("Analytics の初期データ同期を実行します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) =>
      subcommand
        .setName("audit-logs")
        .setDescription("直近のAudit Logを取得してモデレーション分析を初期化します")
        .addIntegerOption((option) =>
          option
            .setName("limit")
            .setDescription("取得件数。Discord APIの上限は100です")
            .setMinValue(1)
            .setMaxValue(100)
            .setRequired(false),
        ),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("daily-rollups")
        .setDescription("raw events から日次集計を再構築します")
        .addIntegerOption((option) =>
          option
            .setName("days")
            .setDescription("再構築する日数")
            .setMinValue(7)
            .setMaxValue(1095)
            .setRequired(false),
        ),
    ),
  new SlashCommandBuilder()
    .setName("setup")
    .setDescription("Analytics のサーバー設定を同期します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName("access")
    .setDescription("ダッシュボード共有ロールを管理します")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) =>
      subcommand
        .setName("add-role")
        .setDescription("共有ロールを追加します")
        .addRoleOption((option) => option.setName("role").setDescription("共有するロール").setRequired(true)),
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("remove-role")
        .setDescription("共有ロールを削除します")
        .addRoleOption((option) => option.setName("role").setDescription("削除するロール").setRequired(true)),
    )
    .addSubcommand((subcommand) => subcommand.setName("list").setDescription("共有ロールを表示します")),
].map((command) => command.toJSON());

function counterChoices() {
  return COUNTER_METRIC_IDS.map((metric) => ({
    name: COUNTER_METRICS[metric].label,
    value: metric,
  }));
}

function digestFrequencyChoices() {
  return DIGEST_FREQUENCIES.map((frequency) => ({
    name: frequency.label,
    value: frequency.id,
  }));
}

function kpiTargetChoices() {
  return KPI_TARGET_METRIC_IDS.map((metric) => ({
    name: KPI_TARGET_METRICS[metric].label,
    value: metric,
  }));
}

function customMonitorMetricChoices() {
  return CUSTOM_MONITOR_METRIC_IDS.map((metric) => ({
    name: CUSTOM_MONITOR_METRICS[metric].label,
    value: metric,
  }));
}

function customMonitorOperatorChoices() {
  return CUSTOM_MONITOR_OPERATOR_IDS.map((operator) => ({
    name: CUSTOM_MONITOR_OPERATORS[operator].label,
    value: operator,
  }));
}

function savedViewChoices() {
  return SAVED_VIEW_SECTION_IDS.map((section) => ({
    name: SAVED_VIEW_SECTIONS[section].label,
    value: section,
  }));
}

function eventKindChoices() {
  return EVENT_EXPLORER_KINDS.map((kind) => ({
    name: kind === "all" ? "All" : kind,
    value: kind,
  }));
}

function annotationChoices() {
  return ANNOTATION_CATEGORY_IDS.map((category) => ({
    name: ANNOTATION_CATEGORIES[category].label,
    value: category,
  }));
}

const rest = new REST({ version: "10" }).setToken(token);

await rest.put(Routes.applicationCommands(clientId), { body: commands });
console.log(`[analytics-bot] registered ${commands.length} global commands`);
