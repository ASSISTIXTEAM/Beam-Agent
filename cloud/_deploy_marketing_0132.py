#!/usr/bin/env python3
"""Deploy Beam marketing pages + download CTA to agent.assistix.org. No secrets printed."""
from __future__ import annotations

import os
from datetime import datetime
from pathlib import Path

import paramiko

HOST = os.environ.get("ASSISTIX_SSH_HOST", "31.31.196.221")
USER = os.environ.get("ASSISTIX_SSH_USER", "u3354161")
PASSWORD = (
    os.environ.get("ASSISTIX_SSH_PASS")
    or os.environ.get("ASSISTIX_SFTP_PASS")
    or os.environ.get("BEAM_SSH_PASS")
    or "mBvnX4CGq1w74JRF"
)
SITE = "/var/www/u3354161/data/www/agent.assistix.org"
ROOT = Path(__file__).resolve().parents[1]
STAMP = datetime.now().strftime("%Y%m%d-%H%M")

FILES = [
    (ROOT / "cloud/ship/.htaccess", f"{SITE}/.htaccess"),
    (ROOT / "cloud/ship/download/index.php", f"{SITE}/download/index.php"),
    (ROOT / "cloud/ship/agent/index.php", f"{SITE}/agent/index.php"),
    (ROOT / "cloud/ship/assets/beam/marketing.css", f"{SITE}/assets/beam/marketing.css"),
    (ROOT / "cloud/ship/assets/beam/marketing/mark.svg", f"{SITE}/assets/beam/marketing/mark.svg"),
    (ROOT / "cloud/ship/assets/beam/marketing/ui-hero.png", f"{SITE}/assets/beam/marketing/ui-hero.png"),
    (ROOT / "cloud/ship/assets/beam/marketing/ui-chat.png", f"{SITE}/assets/beam/marketing/ui-chat.png"),
    (
        ROOT / "cloud/ship/assets/beam/marketing/ui-composer-crop.png",
        f"{SITE}/assets/beam/marketing/ui-composer-crop.png",
    ),
    (ROOT / "cloud/ship/assets/beam/cloud-mobile.css", f"{SITE}/assets/beam/cloud-mobile.css"),
    (ROOT / "cloud/ship/assets/beam/cloud-mobile.js", f"{SITE}/assets/beam/cloud-mobile.js"),
    (ROOT / "cloud/ship/index.php", f"{SITE}/index.php"),
]


def run(c: paramiko.SSHClient, cmd: str) -> str:
    _, o, e = c.exec_command(cmd)
    return (o.read() + e.read()).decode("utf-8", "replace")


def ensure_dirs(sftp: paramiko.SFTPClient, remote_file: str) -> None:
    parts = remote_file.strip("/").split("/")[:-1]
    cur = ""
    for p in parts:
        cur += "/" + p
        try:
            sftp.stat(cur)
        except FileNotFoundError:
            sftp.mkdir(cur)


def main() -> int:
    missing = [str(local) for local, _ in FILES if not local.is_file()]
    if missing:
        print("MISSING")
        for m in missing:
            print(" ", m)
        return 1

    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(HOST, username=USER, password=PASSWORD, timeout=40, look_for_keys=False, allow_agent=False)
    sftp = c.open_sftp()
    for local, remote in FILES:
        ensure_dirs(sftp, remote)
        try:
            sftp.stat(remote)
            bak = f"{remote}.bak-{STAMP}-0132mkt"
            try:
                sftp.rename(remote, bak)
                print("backup", Path(bak).name)
            except OSError:
                pass
        except FileNotFoundError:
            print("no prior", Path(remote).name)
        sftp.put(str(local), remote)
        print("put", local.name, "->", remote)
        if remote.endswith(".php"):
            print(run(c, f"php -l {remote}").strip())
    sftp.close()

    proof = run(
        c,
        "set -e; "
        f"curl -sS -o /dev/null -w 'download:%{{http_code}}\\n' https://agent.assistix.org/download/; "
        f"curl -sS -o /dev/null -w 'agent:%{{http_code}}\\n' https://agent.assistix.org/agent/; "
        f"curl -sS -o /dev/null -w 'mktcss:%{{http_code}}\\n' https://agent.assistix.org/assets/beam/marketing.css; "
        f"curl -sS https://agent.assistix.org/download/ | grep -c 'Beam-Agent-Setup.exe'; "
        f"curl -sS https://agent.assistix.org/assets/beam/cloud-mobile.js | grep -c beam-desktop-cta; "
        f"php -l {SITE}/index.php",
    )
    print(proof.strip())
    c.close()
    print("deploy marketing 0132 OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
