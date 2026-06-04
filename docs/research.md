# DiscordBotJp Analytics 調査メモ

調査日: 2026-06-03

2026-06-03 再確認:

- Discord OAuth2 docs では `identify`、`email`、`guilds`、`bot`、`applications.commands` scopes と authorization code / refresh token flow が現行導線として確認できる。
- Discord Gateway docs では privileged intents が `GUILD_PRESENCES`、`GUILD_MEMBERS`、`MESSAGE_CONTENT` とされ、未設定/未承認の privileged intent を IDENTIFY に含めると Gateway 接続が閉じられる。
- Discord Message Resource docs では、Message Content Intent 未設定/未承認時に `content`、`embeds`、`attachments`、`components` が空、`poll` が省略される。
- Discord Rate Limits docs は、rate limit 値を hard-code せず response headers / `retry_after` を読む設計を推奨している。DiscordBotJp Analytics では `discordApiRequest` と `DiscordRestLog` を追加し、delivery、stat counters、Audit Log backfill が `Retry-After`、`X-RateLimit-Reset-After`、body `retry_after` を見て retry する。さらに直近429ログに基づく短いpreflight pacingを行い、route/bucket/status/retry count/rate-limit flag/pacing delay をLaunch Readinessで監視できるようにした。
- Discord Server Insights は visitors、communicators、new member retention、週次比較、Welcome / Engage / Growth and Activation の読み解きを軸にしている。
- Statbot / CommunityOne / Statora は message、voice、invite、heatmap、dashboard、CSV/API、premium history を中心にしている。
- Orbit / YellowWorm は health score、retention、silent member、actionable insights、no message content storage を強く打ち出しており、単なるランキングBotより運営改善SaaSに近い。
- OpenSearch / ClickHouse / OpenTelemetry 系のログ分析は「大量イベントを構造化し、検索・集計・異常検知・ダッシュボードへつなぐ」設計が標準で、DiscordBotJp Analytics の本番基盤も message event と rollup を分けるべき。

2026-06-04 実装追記:

- 競合のpremium dashboard / custom dashboard導線に対抗するため、Pro saved dashboard views をWebAppとBot `/view` に追加した。頻繁に見るActivity、Retention、Acquisition、Roles、Moderationなどの開始地点を、プラン上限つき履歴窓とセットで保存できる。
- Statbot系のcustom dashboard / filter操作とproduct analyticsのsegment操作に対抗するため、Pro custom segments をWebApp、CSV/API、Bot `/view save` に追加した。role、channel、invite code、invite campaignをAND条件で適用し、保存済みビューから同じ条件を再現できる。
- Discord公式Server Insightsの週次/retention読み解きと product analytics のsegment breakdownをDiscord運営向けに統合し、Pro segment comparison をWebApp、Business metrics API `compare=baseline`、Bot `/segment compare` に追加した。選択セグメントをguild全体のbaselineと比較し、health、messages、active、voice、joins、activation、D7 retention、moderation actionsの差分を返す。
- Mixpanel / Amplitude / PostHog 系のcohort drilldownをDiscord運営向けに翻訳し、Pro retention cohort drilldowns をWebAppとBot `/cohort` に追加した。週次コホートから invite、role、first-action channel、member D1/D7 状態へ潜れる。
- Grafana / Datadog / product analytics の annotations / incident timeline をDiscord運営向けに翻訳し、Pro operational annotations をWebAppとBot `/annotation` に追加した。campaign、event、incident、moderation、release、note を指標変化の文脈として残せる。
- Product analytics / observability の「annotation後に何が変わったか」をDiscord運営向けに翻訳し、Pro impact reviews をWebAppとBot `/annotation impact` に追加した。annotation前後7日のmessages、active member-days、voice、joins、activation、D7 retention、moderation actionsを比較し、施策や障害対応の短期効果を確認できる。
- Observability / BI 系の export audit trail をDiscord運営向けに翻訳し、Pro CSV export history をWebAppとBot `/exports history` に追加した。Web session / API token のどちらから出したか、kind、期間、行数、ファイル名、完了時刻を残せる。
- Business API を有償提供に耐える外部連携に近づけるため、per-token API usage log と 120 req/min の軽量rate limitを追加した。WebApp の API Access と Bot `/exports api-usage` で route、status、window、export kind、token、rate limit 状態を確認できる。
- OpenSearch / ClickHouse / Observability 系のイベント検索導線をDiscord運営向けに翻訳し、Business Event Explorer をWebApp、Business API、Bot `/events` に追加した。message content は返さず、message / voice / audit / operational event のメタデータを kind、user、channel、検索語、cursor で調査できる。
- Datadog / Grafana Alerting 系の user-defined monitor をDiscord運営向けに翻訳し、Pro custom monitors をWebApp、Bot `/monitor`、`pnpm monitors:send` に追加した。messages、active members、voice hours、joins、activation、D7 retention、moderation、health に対して above / below のしきい値を保存し、Discordの運営チャンネルへ重複抑制つきで通知できる。
- CommunityOne の prediction / actionable insight 訴求と observability 系の forecasting をDiscord運営向けに翻訳し、Pro Forecasts をWebAppとBot `/forecast` に追加した。message、active member、voice、join、moderation の次7日を日次メタデータから予測し、risk label、confidence、早期アクションを返す。
- BI / product analytics の weekly business review と observability の alert triage をDiscord運営向けに統合し、Pro Weekly Operating Brief をWebAppとBot `/brief` に追加した。Forecasts、playbooks、retention risks、KPI targets、custom monitorsを1つのscore / wins / risks / actionsへまとめ、ダッシュボードを読む前に今週の判断材料を返す。さらに Web Settings の手動送信/status、`/brief deliver:true`、`pnpm briefs:send` で同じBriefをDiscord運営チャンネルへ戻せるようにし、WBRがWeb閲覧だけで止まらない運用導線にした。
- 有償SaaSとしての公開事故を減らすため、Launch Readiness、Operational Health、`pnpm ops:alerts` を追加した。Discord OAuth、Bot token / install URL、Guild Members intent、Message Content posture、Stripe billing、policy URLs、scheduled jobs、Discord REST telemetry、Stripe webhook telemetry、monitoring、database、session secret をCLI、health summary、保護可能なAPI、開発/運用ダッシュボードで確認でき、`STRICT_HEALTH_CHECK=true` では監視向けに劣化状態をHTTP 503へ変換できる。`OPS_ALERT_WEBHOOK_URL` を設定すると、SaaS運営者向けに scheduled job / Discord REST / Stripe webhook の異常集中をDiscord webhookへ通知できる。
- Orbit / YellowWorm 系が打ち出す silent member / retention 改善を既存メンバー運用へ広げるため、Pro retention risk reporting を追加した。Web、Business API、Bot `/risks` が同じ `getGuildRetentionRisks` を使い、silent newcomers、14日/30日以上のinactive member、role risk、invite campaign risk、次アクションを本文非保存のメタデータから返す。
- Statbot / Statora の invite/growth 分析と product analytics の campaign attribution をDiscord運営向けに統合し、Pro invite campaigns と campaign drilldown をWebAppとBot `/campaign show` に追加した。招待コードを launch、creator、ad、event、collab 単位に束ね、invite code quality、first-action channel、member activation、D7 retention へ潜れる。
- Orbit / YellowWorm / CommunityOne の「何を直すべきか」訴求を、DiscordBotJp Analytics では Pro growth playbooks として実装した。WebApp と Bot `/playbooks` が同じルールエンジンを使い、activation、silent newcomer、D7 retention、invite campaign quality、channel concentration、role segment、weekly drop、moderation reason coverage から、根拠・次アクション・担当ヒント・drilldownリンクを返す。
- OpenSearch / ClickHouse / Observability 系の「raw event と rollup の分離」を踏まえ、daily rollup rebuild を Web-visible diagnostics、Bot `/backfill daily-rollups`、`pnpm rollups:rebuild` へ追加した。message / voice / audit / invite attribution から channel/member/invite daily metrics を再構築し、Business 長期履歴や将来の外部BI連携で raw scan 依存を減らす土台にする。

2026-06-05 再確認/実装追記:

- Discord Application Commands docs では `applications.commands` scope、global/guild command、HTTP registration、guild command create rate limit が現行導線として再確認できる。Bot 側は引き続き slash command 中心で拡張する。
- Discord privileged intents の最新ヘルプでは、Presence / Guild Members / Message Content が privileged intent として整理され、verified app は 75 servers 以上で申請が必要になる。Statora や一部競合の game/status activity は魅力的だが Presence に寄るため、初期の競争軸には置きすぎない。
- Discord Server Insights は visitors / communicators / new member retention / weekly updates を運営者の標準語彙にしている。DiscordBotJp Analytics でも active member share を「communicator share」として外向きレポートに翻訳する。
- Orbit は creator/community 向けに Media Kit をナビゲーション上の価値として打ち出している。CommunityOne / ServerLens も AI insights、forecasting、peak activity、channel growth、growth engine を訴求しており、単なる管理者向けダッシュボードより「報告・提案・外部共有」に転用できる成果物が有償価値になる。
- YellowWorm は health score、retention、engagement depth、dead channel、quiet member、moderation を「member count is lying」の文脈で訴求している。DiscordBotJp Analytics は本文非保存を維持しながら、health / retention / activation / channel placement を sponsor-ready な言葉に変換する必要がある。
- Server Ninja / Statora / Statbot 系は counters、leaderboards、voice、invite、game activity、history/API が強い。DiscordBotJp Analytics では既に stat counters、CSV/API、voice/invite、history window を持つため、次の差分として Community Media Kit を追加した。
- 実装として Pro Community Media Kit を WebApp と Bot `/media-kit` に追加した。`buildCommunityMediaKit` が同じ GuildAnalytics から audience proof、communicator share、message pace、voice depth、activation、D7 retention、peak timing、top placement channels、acquisition story、privacy disclosures を生成する。スポンサー、クリエイター、パートナー、社内月次報告に使える外向きサマリーを、Message Content Intent なしで作る方針。

## 結論

有償提供で勝ち筋を作るには、既存の「発言数グラフ」だけでは足りない。Discord の制約を前提に、以下を中核にする。

- Message Content Intent に依存しない、本文非保存のメタデータ分析
- 新規参加者の activation、D1/D7 retention、沈黙化、チャンネル偏りの検出
- Voice、Audit Log、Channel、Member 行動を同じダッシュボードで見る
- Discord role をセグメントとして扱い、ロール別の活動・維持率・導線の弱さを見る
- Discord OAuth ログインによる Manage Server 権限チェック
- Free/Pro/Business の履歴・エクスポート・API・異常検知ゲート
- 将来の AI インサイトは「本文を読む」ではなく、時系列・構造・変化点から出す

## 競合から取り込むべき点

| ツール | 強い点 | 取り込むべき点 |
| --- | --- | --- |
| Statbot | Message/Voice、Dashboard、Channel Counters、Statroles、CSV/API、履歴課金 | 詳細 drilldown、長期履歴、CSV/API、ロール・チャンネル単位 |
| CommunityOne | engagement heatmap、role/channel performance、moderator tracking、topic/sentiment、XP/Quest、API | heatmap、moderation 指標、改善提案、API |
| Statora | messages、voice、invites、growth、game activity、live dashboard/counters | voice と invite/growth を同じ画面に統合し、Discord内counterも提供 |
| Orbit / YellowWorm / Pulse | health score、retention、onboarding funnel、AI insights、no message content stored | 「何を直すべきか」まで出す運営向け insight |
| ServerLens / Server Ninja | Discord内で分かるAI insights、peak activity、widgets/counters、leaderboard、growth bot | WebだけでなくBotに戻す report、peak timing、placement候補、外向きMedia Kit |
| Discord native Server Insights | member/message/visitor/channel/retention/invite の標準指標 | Native だけでは見えない cohort、segment、moderation、long history を補う |
| Mixpanel / Amplitude / PostHog 系 | retention cohort、funnel、segmentation、self-serve 分析 | Discord を community product と見なし、activation/retention/funnel を導入 |
| Loki / ClickHouse / OpenSearch 系 | 大量ログの保持、検索、時系列集計 | 将来の本番基盤では Atlas + ClickHouse などの分離を検討 |

## Discord 仕様上の重要制約

- OAuth2 は `identify` で基本プロフィール、`guilds` でユーザー所属ギルド一覧を取得できる。Bot 追加は `bot applications.commands` の install link を使う。
- OAuth2 user token は短命で refresh が必要。Discord の token endpoint に `grant_type=refresh_token` を送って access token を更新する。
- サーバーインストール型 app は、原則として Manage Server 権限を持つユーザーが認可する。
- Message Content Intent は privileged。未承認の場合、message object の `content`、`embeds`、`attachments`、`components`、`poll` は空になる。
- `GUILD_MEMBERS` も privileged。join/leave、詳細 retention には必要だが、コアの message count / voice / channel activity は Message Content なしで成立する。
- Rate limit は固定値を hard-code せず、Discord のレスポンスヘッダーに従う設計にする。
- Slash command / context command が主要インタラクションで、message prefix command 依存は避ける。

## 競合比較からのプロダクト判断

- Statbot は Discord ログイン、権限チェック、Web dashboard、message/voice/invite drilldown、heatmap、premium history、CSV/API の完成度が高い。DiscordBotJp Analytics では dashboard、export/API、member/channel/cohort drilldown、report snapshots、saved dashboard views、custom segments、segment comparison を取り込み済みで、今後は自動施策評価や実験レポートが差分になる。
- CommunityOne は role/channel performance、moderator tracking、topic/sentiment、CSV/API、prediction/actionable insight を前面に出している。DiscordBotJp Analytics は Message Content Intent に依存しない方針なので、topic/sentiment は opt-in enterprise に限定し、まずは role segment、moderation ops、weekly trend、onboarding 改善提案で勝つ。
- Moderation tracking は導入直後に空だと価値が伝わりにくい。Discord Audit Log のREST取得は最大100件単位なので、リアルタイム収集に加えて `/backfill audit-logs` と scheduled job を用意し、初回から action mix / moderator load / reason coverage が見える状態に寄せる。
- Statora は messages、voice、invites、member growth、game activity、statdock channel、slash command の分かりやすさが強い。現状は game activity / live statdock が未実装なので、ゲーミングコミュニティ向け有料機能として候補に残す。
- Orbit / YellowWorm は health score、retention、silent member、exactly what to fix、no message content storage が強く、DiscordBotJp Analytics の方向性に近い。日本語運営者向けには、WebだけでなくDiscord内 `/health`、`/roles`、`/moderation`、週次digestへ改善提案を戻すことが差別化になる。
- Discord native Server Insights は visitors / communicators / new member retention / channel engagement / voice / growth activation を提供するが、長期履歴、ロール別セグメント、モデレーション運用、CSV/API、外部BI連携、細かいプラン別運用まではSaaS側の余地がある。

## 非Discordログ分析から取り入れるべき点

- OpenSearch / Loki / ClickHouse / SigNoz 系は、raw event の保持、rollup、検索、異常検知、アラート、ダッシュボード、API を分離している。DiscordBotJp Analytics も本番では Next.js request path に重い集計を寄せず、日次rollupとバックグラウンドjobを増やす。
- ClickHouse 系 observability は大容量イベントの集計コストと速度に強い。Atlas の operational store だけで高トラフィック Discord を全量集計すると限界が早いため、Business 以上の長期履歴や外部BIは columnar store 候補を前提にする。
- OpenTelemetry / Data Prepper 的な考え方として、Bot ingestion、REST backfill、scheduled digest、export audit trail を明確な pipeline として扱うと、欠損・遅延・権限不足の説明責任を果たしやすい。
- Daily rollup rebuild も pipeline として扱う。raw event は監査可能な原本、daily metrics はダッシュボード/API/CSV/将来のwarehouse sync向けの集計層と位置づけ、`GuildInstallEvent` に完了/失敗と行数を残す。
- Business向けには、集計済みKPIだけでなく metadata-only raw event を検索できる調査導線も必要。DiscordBotJp Analytics では Event Explorer を暫定のread modelとして持ち、将来はClickHouse / OpenSearch / warehouseへ移す候補にする。
- ログ分析SaaSの価値は「検索できる」だけではなく、変化点・異常・原因候補・次のアクションを出すこと。DiscordBotJp Analytics では weekly comparison、saved insights、anomaly alerts、digest、role/moderation segment をPro価値として束ねる。
- Prediction / forecasting は「AIっぽい文章」よりも、次の運営サイクルに向けて早めに動けることが重要。DiscordBotJp Analytics ではまず説明可能な7日予測を採用し、本文を読まずに activity / acquisition / voice / moderation の落ち込みや急増を知らせる。
- Observability SaaSでは、機械検知だけでなくユーザーが事業上のしきい値を決める monitor / alert rule が有償価値になる。DiscordBotJp Analytics でも、運営者ごとの「この数を下回ったら危険」「この数を超えたら荒れている」を Custom Monitors として保存できる必要がある。
- Observability / product analytics では、デプロイ、キャンペーン、障害、運用変更をチャート上の注釈として残すことで「なぜ変わったか」を説明しやすくしている。DiscordBotJp Analytics でも運営イベント、荒らし対応、ルール変更、コラボ施策をOperational Annotationsとして記録する必要がある。
- さらに、注釈を残すだけでは有償価値として弱い。前後比較、差分、ハイライトを同じ画面とBotに戻し、施策後レビューやスポンサー報告にそのまま使える形へ寄せる。
- WBR/MBR系のBI運用では、指標一覧よりも「今週の勝ち、リスク、担当アクション」に要約されていることが定着率を上げる。DiscordBotJp Analytics では Weekly Operating Brief をWebとBotの入口に置き、個別パネルへ潜る前の判断レイヤーにする。Discord中心の運営チームには、Webで読むだけでなく設定済み運営チャンネルへ配信されることが重要。

## 足りていなかったら売れないもの

- Discord ログインと権限判定
- Manage Server 権限を全員に渡さず、運営ロールに読み取り共有できるチームアクセス
- Bot が入っていないサーバーへの明確な招待導線
- 30日以上の履歴、CSV/JSON/API 出力
- Business向けの metadata-only event explorer / raw event API。集計済みKPIだけだと、障害調査、監査、外部BI連携、運営問い合わせの一次確認で既存ログ分析SaaSに見劣りする
- 有償履歴をダッシュボード上で直接切り替えられること。Pro/Businessの長期履歴がAPIやCSVだけに閉じると、Statbot系のpremium historyに見劣りする
- Onboarding/activation/retention のコホート
- ロール別の member count、active、message、voice、activation、D7 retention
- 時間帯ヒートマップと投稿タイミングの判断材料
- invite code 別の流入量だけでなく activation / D7 retention の質を見る acquisition 分析
- invite code を施策単位へ束ねる campaign attribution。コラボ、広告、イベント、スポンサー施策ごとに「数」ではなく activation と D7 retention を比較できないと、有償の成長分析として弱い
- 活動低下・チャンネル偏り・新規沈黙化などの自動 insight
- 次の7日で悪化しそうな活動・流入・voice・moderationを早めに見せる forecasts。週次比較だけだと「起きた後」のレビューになり、予防運営の価値が弱い
- forecasts、playbooks、retention risk、KPI target、custom monitor が別々の画面に散らばらず、定例運用の最初に wins / risks / actions として読める weekly operating brief。数字を読める人だけが使える状態だと有償SaaSとして定着しにくい
- sponsor、creator、partner、社内報告へそのまま貼れる community media kit。運営改善だけでは予算化しづらい顧客にも、協賛価値・活性時間・配置チャンネル・獲得品質を説明できる成果物が必要
- 新規だけでなく既存メンバーの離脱予兆。14日/30日以上のinactive streak、role単位、invite campaign単位で誰を戻すべきかが見えないと、運営改善SaaSとして弱い
- insight を単発表示で終わらせず保存・dismiss・Bot から確認できる運用フロー
- product analytics の goals/targets のように、health score、activation、retention、moderation quality に目標値を置き、現状との差分を運営者が毎週確認できること
- 目標未達をWeb内に閉じず、Discordの運営チャンネルへ戻すこと。運営者が毎日ダッシュボードを開かなくても、KPI breach を見逃さない導線が必要
- 自動insightだけに依存せず、運営者が自分でしきい値を決める custom monitors。イベント前の最低投稿数、荒れそうなmoderation actions、スポンサー施策のjoin数など、サーバー固有の条件を通知できないと運用SaaSとして弱い
- 定例レビュー、施策前後比較、スポンサー報告に使える point-in-time report snapshots。履歴グラフだけでは「この時点の運営判断」を残しにくい
- 定例運用で毎回同じ場所から見始められる saved dashboard views。WebだけでなくBotから保存・一覧できないと、Discord中心の運営チームには定着しにくい
- 施策・イベント・障害・ルール変更を指標変化と結びつける operational annotations。注釈がないと、週次比較やsnapshotが「数字の記録」だけになり、運営判断の根拠が残りにくい
- 重要な insight を Discord 内の運営チャンネルへ戻すダイジェスト通知。週次固定だけでなく、活発なサーバー向けにはdaily cadenceも必要
- チャンネル/メンバー単位の drilldown。全体スコアから原因チャンネル・主要メンバーへ潜れないと、競合のStatbot系に見劣りする
- コホート単位の drilldown。維持率グラフだけでは「どの招待・ロール・初回チャンネルが悪いのか」が分からず、product analytics系に見劣りする
- Discord内の stat counters / statdock。Webを開かない運営者にも member count、active、health を見せる導線が必要
- Privacy と Message Content Intent に関する説明
- Bot 権限、Privileged Intent、invite sync、audit log 収集の導入診断
- 導入診断を単なる権限表示で終わらせず、WebとBot `/setup` で同じSetup Readiness scoreを出し、未設定の運用アクションを優先順位付きで返すこと
- Bot通知、ログ転送、運営専用チャンネルを分析から除外できる対象制御
- Billing とプラン制限
- Discord OAuth、Bot、Stripe、法務URL、監視、ジョブ設定をまとめて確認できる公開前 readiness。サーバー単位のSetup Readinessだけでは、SaaS自体が販売可能かは判断できない
- 支払い方法変更・解約・請求書への Customer Portal
- データ保持期間の実適用、削除操作、監査証跡
- Bot/WebApp の同一 DB 連携

## 現在実装した差別化の芯

- Metadata-first: message content は保存しない
- Guild dashboard: health score、message/active/voice、channel mix、retention cohorts
- Discord OAuth: 管理権限のある guild のみ表示
- Role-based access: 管理者が選んだDiscordロールにWebダッシュボード閲覧を共有。課金・APIキー・削除・設定はManage Serverに限定
- Bot ingestion: message, voice session, audit log, slash commands
- Billing gate: Free/Pro/Business と Stripe Checkout/Webhook
- Export/API: Pro CSV export、Business API token、authenticated JSON metrics endpoint
- API governance: Business bearer token の usage log、rate limit、429 Retry-After response、Web/Bot usage visibility
- Business Event Explorer: Web、Business API、`/events` で、message / voice / audit / operational event のメタデータを検索・絞り込みできる。本文非保存を保ったまま、運営調査と外部連携に使えるraw event導線を提供
- Heatmap/onboarding: 投稿集中時間、新規参加者の初回行動、silent member を可視化
- Invite acquisition: invite code、inviter、join、activation、D7 retention を統合
- Invite campaigns: Web と `/campaign` で invite code を launch、creator、ad、event、collab へ割り当て、campaign単位の join、activation、D7 retention を表示・CSV/API化し、drilldown で invite quality、first-action channel、member status へ潜れる
- Custom segments: Web、CSV/API、`/view save` で role、channel、invite code、invite campaign を指定し、message/voice/activity、onboarding、acquisition、role segment、可能な範囲のmoderation targetを同じ条件で絞り込む
- Segment comparison: Web、Business API `compare=baseline`、`/segment compare` で custom segment をguild baselineと比較し、施策・招待・ロールの強弱をその場で判断できる
- Role segments: current Discord role snapshot からロール別活動、activation、D7 retention を表示・CSV/API化
- Moderation ops: audit log から action mix、moderator load、reason coverage、高リスク操作を表示・CSV/API化
- Audit Log backfill: `/backfill audit-logs` と `pnpm audit:backfill` で直近監査ログを同期し、導入初日のPro moderation analyticsを空にしない
- Daily rollups: `/backfill daily-rollups` と `pnpm rollups:rebuild` で raw event から channel/member/invite daily metrics を再構築し、Collection Health / Setup Readiness に最新状態を表示
- Weekly comparison: current 7 days と previous 7 days の差分を Web/Bot/API/CSV に反映
- History windows: Webダッシュボード、JSON、CSVで 7/30/90/365/1095 日をプラン上限に応じて切り替え、Free/Pro/Businessの履歴差分を実体験できるようにした
- Pro drilldowns: channel/member 単位の activity trend、top contributors、profile context、channel mix をWebで表示
- Pro cohort drilldowns: 週次retention cohortから activation path、invite quality、role quality、first-action channel、member-level D1/D7 status をWebと `/cohort` で確認
- Pro invite campaigns: Web と `/campaign` で invite code を施策単位に束ね、source、owner、notes と成果指標を管理し、`/campaign show` とWeb詳細で原因チャンネル・メンバー状態を確認できる
- Pro growth playbooks: Web と `/playbooks` で、検知された問題を「改善作戦」として提示。各playbookは優先度、根拠、対象metric、目標値、次ステップ、担当ヒント、Bot command hint、Web drilldownを持つ
- Pro forecasts: Web と `/forecast` で次7日の activity / acquisition / voice / moderation を予測し、risk label、confidence、次アクションを返す。週次比較とplaybookの間に置くことで、起きた変化だけでなく起きそうな変化へ先回りできる
- Pro weekly operating briefs: Web と `/brief` で forecasts、playbooks、retention risks、KPI targets、custom monitors を束ね、score、wins、risks、actions として返す。`/brief deliver:true` と `pnpm briefs:send` でDiscord運営チャンネルへ配信し、ダッシュボード横断の読み解きを定例運用の商品価値にする
- Pro community media kit: Web と `/media-kit` で、members、active members、communicator share、message pace、voice depth、activation、D7 retention、peak timing、top placement channels、acquisition story、privacy disclosures を sponsor-ready な外向きサマリーにする。運営改善SaaSに加え、スポンサー/パートナー/社内報告に使える成果物として販売価値を広げる
- Pro retention risks: Web、Business API、`/risks` で、silent newcomers、inactive members、role risk、campaign risk、recommended actions を表示し、既存メンバーの離脱予兆へ先回りできる
- Pro stat counters: member count、active members、health score、7-day messages をDiscord channel nameへ反映。値が変わらない場合は更新せず、Discord API負荷を抑制
- Pro KPI targets: health score、activation、D7 retention、moderation reason rate に目標値を設定し、Web と `/targets` で達成/未達と差分を確認。未達KPIは `/targets send-now` と `pnpm targets:send` でDiscordの運営チャンネルへ戻す
- Pro custom monitors: Web と `/monitor` で activity / growth / retention / moderation / health のabove/belowしきい値を保存し、`pnpm monitors:send` でDiscord運営チャンネルへ戻す。KPI targetより短期・運用寄りの異常条件をチームごとに定義できる
- Pro report snapshots: Web と `/snapshot` で health、activity、onboarding、top channels、weekly change、KPI state を保存し、週次レビューや施策前後比較に使える
- Pro saved dashboard views: Web と `/view` で overview、activity、channels、retention、acquisition、roles、moderation、settings への開始地点とcustom segmentを保存し、定例運用やチーム共有に使える
- Pro operational annotations: Web と `/annotation` で campaign、event、incident、moderation、release、note を保存し、weekly comparison / snapshots / alerts の解釈に使える
- Pro impact reviews: Web と `/annotation impact` で annotation 前後7日の主要指標を比較し、施策・イベント・障害・ルール変更の影響をレビューできる
- Pro export history: Web と `/exports history` で CSV/API export の requester type、kind、window、row count、filename、completion time を確認できる
- Business API usage: Web と `/exports api-usage` で token別の route、status、window、export kind、rate limit 状態を確認できる
- Bot operational commands: `/roles`、`/moderation`、`/channel`、`/member` でWebを開かずに運営分析を確認
- Counter operations: `/counters` と `pnpm counters:update` でPro stat countersを管理・更新
- Access operations: `/access` と Settings から dashboard sharing roles を管理
- Billing ops: Stripe Checkout、Webhook、`StripeWebhookLog` telemetry、Customer Portal、subscription status 表示、subscription status-aware effective plan gates
- Launch readiness / operational health: `pnpm readiness:launch`、`pnpm ops:alerts`、`/api/health` summary、保護可能な `/api/launch-readiness`、開発/運用ダッシュボードで、Discord OAuth、Bot、Stripe、法務URL、scheduled jobs、Discord REST telemetry、Stripe webhook telemetry、monitoring、privileged intent posture を確認
- Data governance: retention purge、audit trail、Privacy/Terms draft、health endpoint
- Persistent insight engine: plan limits、anomaly-alert gate、Web 生成、Bot `/insights`、scheduled job
- Growth playbook engine: plan limits、Web panel、Bot `/playbooks`、deterministic recommendations from current GuildAnalytics
- Anomaly alert delivery: WATCH/CRITICAL insight をDiscordの運営チャンネルへ即時通知し、`GuildInstallEvent` で重複送信を抑制
- Discord digest and brief cadence: Web 設定、Bot `/digest status` / `set-frequency`、Pro 以上のdaily/weekly digest配信 job、Pro operating brief配信 job
- Collection diagnostics: Bot 権限不足、Guild Members Intent、Message Content mode、invite sync、audit log readiness を Web/Bot に表示
- Setup readiness: Bot接続、必須権限、イベント収集、Members Intent、invite sync、Audit Log、daily rollups、Discord通知、共有ロール、stat counters、KPI targets、report snapshots、saved views、annotations、channel controls を同じチェックリストでWebと `/setup` に表示
- Channel controls: ignored channels を activity、health score、CSV、API、insight generation に反映

## 参照

- Discord OAuth2 and Permissions: https://docs.discord.com/developers/platform/oauth2-and-permissions
- Discord OAuth2 token refresh: https://docs.discord.com/developers/topics/oauth2
- Discord Gateway Intents / Privileged Intents: https://docs.discord.com/developers/topics/gateway
- Discord Message Resource / Message Content restrictions: https://docs.discord.com/developers/resources/message
- Discord Rate Limits: https://docs.discord.com/developers/topics/rate-limits
- Discord Application Commands: https://docs.discord.com/developers/interactions/application-commands
- Statbot: https://statbot.net/
- Statbot Dashboard docs: https://docs.statbot.net/docs/guide/dashboard/
- Statbot upgrades: https://statbot.net/upgrade
- CommunityOne Analytics: https://communityone.io/analytics
- Statora: https://statora.net/
- Orbit Analytics: https://orbitanalytics.io/
- YellowWorm: https://yellowworm.io/
- ServerLens: https://serverlens.co/
- Server Ninja: https://server.ninja/
- Discord Server Insights FAQ: https://support.discord.com/hc/en-us/articles/360032807371-Server-Insights-FAQ
- Discord community Server Insights guide: https://discord.com/community/understanding-server-insights
- OpenSearch Observability: https://opensearch.org/platform/observability/index.html
- ClickHouse open-source observability guide: https://clickhouse.com/engineering-resources/best-open-source-observability-solutions
- Datadog Monitors: https://docs.datadoghq.com/monitors/
- Datadog Forecasting monitors: https://docs.datadoghq.com/monitors/types/forecasts/
- Grafana Alerting: https://grafana.com/docs/grafana/latest/alerting/
- Grafana machine learning forecasting: https://grafana.com/docs/grafana-cloud/machine-learning/forecasting/
- Amplitude product analytics comparison: https://amplitude.com/compare/best-product-analytics-tools
- Better Stack open-source log tools comparison: https://betterstack.com/community/comparisons/open-source-log-managament/
- Prisma MongoDB docs: https://www.prisma.io/docs/orm/overview/databases/mongodb
