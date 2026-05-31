# 要件定義

## 目的

Discord サーバー運営者が、サーバーの成長、アクティブ状況、チャンネル利用、モデレーション履歴、権限/設定変更を把握できる統計・ログ管理システムを提供する。

## MVP スコープ

### 統計

- メンバー数、参加、退出、純増
- メッセージ数、アクティブユーザー数、チャンネル別投稿数
- Voice 参加回数、滞在時間
- モデレーション/管理操作数
- チャンネル・ロール変更数

### ログ

- Audit Log 由来の管理操作
- Message create/update/delete のメタデータ
- Member join/leave/update
- Role/Channel create/update/delete
- Voice join/leave

### 管理画面

- Discord OAuth2 ログイン
- 管理可能 Guild 一覧
- Guild overview dashboard
- 期間指定の統計表示
- ログ検索
- Bot 権限・Intent 不足の警告

## 非スコープ / 明示的にやらないこと

- メッセージ本文の保存
- 添付ファイル内容の保存
- DM の収集
- ユーザー監視・スコアリング目的の個別プロファイリング
- Discord 規約や権限申請を迂回する実装

## Privacy baseline

| データ | MVP 保存 | 備考 |
|---|---:|---|
| guild_id | Yes | 統計の tenant key |
| channel_id | Yes | チャンネル別統計に必要 |
| user_id | Yes | active user 集計・ログ対象に必要。表示は必要最小限 |
| message_id | Yes | delete/update の重複排除に必要 |
| message content | No | 特権 Intent・プライバシー負荷が高いため MVP 対象外 |
| audit log reason | Conditional | 保存する場合は保持期間と表示権限を限定 |
| attachment URL/content | No | 件数のみ |

## 既定保持期間案

| データ種別 | 保持期間 |
|---|---:|
| raw_events | 90 days |
| audit_log_entries | 180 days |
| dashboard_access_logs | 180 days |
| hourly aggregates | 400 days |
| daily aggregates | 3 years |

各 Guild の設定で短縮可能にする。延長は privacy/security review を必要とする。
