#!/usr/bin/env python3
"""0.1.30 VPS deploy: gate hardening + per-user bridge attribution.

Run from the repo root with credentials in the environment:

    set VPS_HOST=84.22.148.107
    set VPS_PW=...
    python cloud/runtime/deploy-0130.py

Actions (idempotent):
  - backup gate/beam_gate.py and bridge/server.mjs on the server;
  - upload the local versions and syntax-check them;
  - restart beam-gate (systemd);
  - docker cp the new bridge into beam-bridge and restart it;
  - optionally recreate per-user containers so they receive their own
    bridge key (--recreate-users; volumes keep home/workspace data).

Never prints the password. Uses only the files in this repo.
"""
from __future__ import annotations

import os
import sys

import paramiko

HOST = os.environ.get("VPS_HOST", "")
PW = os.environ.get("VPS_PW", "")
GATE_LOCAL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "gate", "beam_gate.py")
BRIDGE_LOCAL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "anthropic-bridge", "server.mjs")
GATE_REMOTE = "/opt/beam-cloud/gate/beam_gate.py"
BRIDGE_REMOTE = "/opt/beam-cloud/anthropic-bridge/server.mjs"
RECREATE = "--recreate-users" in sys.argv


def run(c, cmd: str, timeout: int = 120) -> int:
    _, out, err = c.exec_command(cmd, timeout=timeout)
    text = out.read().decode("utf-8", "replace")
    errt = err.read().decode("utf-8", "replace")
    code = out.channel.recv_exit_status()
    if text.strip():
        print(text.rstrip()[-4000:])
    if errt.strip():
        print("STDERR:", errt.rstrip()[-1500:])
    print(f"[exit {code}] {cmd[:110]}")
    return code


def main() -> int:
    if not HOST or not PW:
        print("VPS_HOST / VPS_PW are not set")
        return 2
    missing = [p for p in (GATE_LOCAL, BRIDGE_LOCAL) if not os.path.exists(p)]
    if missing:
        print("missing local files:", missing)
        return 2

    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(HOST, username="root", password=PW, timeout=20,
              look_for_keys=False, allow_agent=False)
    sftp = c.open_sftp()
    try:
        run(c, "mkdir -p /opt/beam-cloud/anthropic-bridge /opt/beam-cloud/gate")
        run(c, f"cp -p {GATE_REMOTE} {GATE_REMOTE}.bak-20261205-0130 2>/dev/null || true")
        run(c, f"cp -p {BRIDGE_REMOTE} {BRIDGE_REMOTE}.bak-20261205-0130 2>/dev/null || true")
        sftp.put(GATE_LOCAL, GATE_REMOTE)
        sftp.put(BRIDGE_LOCAL, BRIDGE_REMOTE)
        run(c, f"python3 -m py_compile {GATE_REMOTE} && echo GATE_PY_OK")
        run(c, f"node --check {BRIDGE_REMOTE} && echo BRIDGE_JS_OK")
        run(c, "systemctl restart beam-gate && sleep 1 && systemctl is-active beam-gate")
        run(c, "docker cp /opt/beam-cloud/anthropic-bridge/server.mjs beam-bridge:/opt/beam/bridge/server.mjs")
        run(c, "docker restart beam-bridge && sleep 2 && curl -s http://127.0.0.1:17868/health")
        if RECREATE:
            print("→ recreating per-user containers (volumes persist)")
            run(c, "docker ps -aq --filter 'name=beam-u' | xargs -r docker rm -f", timeout=600)
        else:
            print("· per-user containers keep the old key until their next recreate; "
                  "pass --recreate-users to apply now")
        run(c, "ls -l /opt/beam-cloud/gate/bridge-keys.json 2>/dev/null || echo 'keys file will be created on first request'")
        run(c, "free -m | head -3; df -h / | tail -1")
    finally:
        sftp.close()
        c.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
