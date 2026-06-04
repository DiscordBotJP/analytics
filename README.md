# Discord 運営向け統計/ログ管理システム Project/Issue 設計

このパッケージは `DiscordBotJP/analytics` リポジトリの GitHub Project / Issues に投入するための初期設計です。

## 使い方

1. GitHub で `DiscordBotJP/analytics` の Project v2 を作成します。
2. `PROJECT_BOARD.md` に従って Project fields / views を設定します。
3. `.github/ISSUE_TEMPLATE/*.yml` をリポジトリに追加します。
4. `scripts/create_setup.py --repo DiscordBotJP/analytics --dry-run` で作成内容を確認します。
5. 問題なければ `--dry-run` を外してラベル、マイルストーン、Issue を作成します。

```bash
python scripts/create_setup.py --repo DiscordBotJP/analytics --dry-run
python scripts/create_setup.py --repo DiscordBotJP/analytics
```

前提: GitHub CLI (`gh`) にログイン済みで、対象リポジトリへの書き込み権限が必要です。

## MVP 方針

- メッセージ本文は保存しない。
- DM は収集しない。
- Discord Gateway Events と Audit Log を中心に、運営統計と監査ログを構築する。
- raw events は短期保持、集計データは長期保持に分ける。
- Dashboard のログ閲覧はアクセスログに残す。

## 成果物

- `PROJECT_BOARD.md`: Project fields / views / labels / milestones の設定案
- `ISSUE_BACKLOG.md`: 初期 Issue 一覧と本文
- `issues.json`: GitHub CLI 投入用 Issue 定義
- `.github/ISSUE_TEMPLATE/*.yml`: Issue Forms
- `docs/requirements.md`: 要件定義
- `docs/adr/0001-tech-stack.md`: 技術スタックとデプロイ方式の ADR
- `docs/architecture.md`: アーキテクチャ
- `docs/data-model.md`: データモデル
- `docs/api.md`: API 草案
- `docs/security-review.md`: セキュリティレビューと本番公開前チェックリスト
- `scripts/create_setup.py`: labels / milestones / issues 作成補助スクリプト
