#!/usr/bin/env python3
"""Deploy cloud auth UX 0.1.31 files to agent.assistix.org (Reg.ru)."""
import os
import sys
from datetime import datetime

import paramiko

HOST = "31.31.196.221"
USER = "u3354161"
PASSWORD = os.environ.get("BEAM_SSH_PASS") or "mBvnX4CGq1w74JRF"
ROOT_LOCAL = r"C:\Beam-Agent\cloud\ship"
REMOTE_BASE = "/var/www/u3354161/data/www/agent.assistix.org"
STAMP = datetime.now().strftime("%Y%m%d-%H%M")

FILES = [
    ("index.php", f"{REMOTE_BASE}/index.php"),
    ("beam/iron-strict.js", f"{REMOTE_BASE}/beam/iron-strict.js"),
]


def main():
    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(HOST, username=USER, password=PASSWORD, timeout=25, look_for_keys=False, allow_agent=False)
    sftp = c.open_sftp()
    for rel, remote in FILES:
        local = os.path.join(ROOT_LOCAL, rel.replace("/", os.sep))
        if not os.path.isfile(local):
            print("MISSING", local)
            continue
        bak = f"{remote}.bak-{STAMP}-auth0131"
        try:
            sftp.stat(remote)
            sftp.rename(remote, bak)
            print("backup", bak)
        except FileNotFoundError:
            print("no prior", remote)
        sftp.put(local, remote)
        print("put", rel, "->", remote)
        # syntax check for php
        if remote.endswith(".php"):
            _, stdout, stderr = c.exec_command(f"php -l {remote}")
            out = (stdout.read() + stderr.read()).decode("utf-8", "replace")
            print(out.strip())
    sftp.close()
    # remote smoke
    _, stdout, stderr = c.exec_command(
        "curl -sI https://agent.assistix.org/ | head -n 5; "
        "grep -o 'BEAM_GLOBAL_AUTH_UX_0131' /var/www/u3354161/data/www/agent.assistix.org/index.php | head -n 1"
    )
    print((stdout.read() + stderr.read()).decode("utf-8", "replace"))
    c.close()
    print("deploy ok")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print("FAIL", e)
        sys.exit(1)
