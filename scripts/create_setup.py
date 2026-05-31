#!/usr/bin/env python3
"""
GitHub labels / milestones / issues 作成補助スクリプト。

前提:
- GitHub CLI `gh` がインストールされている
- `gh auth login` 済み
- 対象リポジトリへの write 権限がある

使い方:
  python scripts/create_setup.py --repo DiscordBotJP/analytics --dry-run
  python scripts/create_setup.py --repo DiscordBotJP/analytics
"""
from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def run(cmd: list[str], dry_run: bool) -> None:
    print("+", " ".join(cmd))
    if not dry_run:
        subprocess.run(cmd, check=False)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", required=True, help="owner/repo, e.g. DiscordBotJP/analytics")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    config = json.loads((ROOT / "project_config.json").read_text(encoding="utf-8"))
    issues = json.loads((ROOT / "issues.json").read_text(encoding="utf-8"))

    for label in config["labels"]:
        run([
            "gh", "label", "create", label["name"],
            "--repo", args.repo,
            "--description", label["description"],
            "--color", label["color"],
            "--force",
        ], args.dry_run)

    for milestone in config["milestones"]:
        run([
            "gh", "api", f"repos/{args.repo}/milestones",
            "-f", f"title={milestone['title']}",
            "-f", f"description={milestone['description']}",
        ], args.dry_run)

    for issue in issues:
        body_file = ROOT / issue["body_file"]
        cmd = [
            "gh", "issue", "create",
            "--repo", args.repo,
            "--title", issue["title"],
            "--body-file", str(body_file),
            "--milestone", issue["milestone"],
        ]
        for label in issue["labels"]:
            cmd.extend(["--label", label])
        run(cmd, args.dry_run)


if __name__ == "__main__":
    main()
