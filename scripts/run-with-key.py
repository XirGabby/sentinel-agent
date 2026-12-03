#!/usr/bin/env python3
"""Run a command with PRIVATE_KEY loaded from the farming-wallet JSON.

Reads ['evm']['private_key_hex'] from
~/workspace/goals/make-100-1-000-in-november/hidden_files/farming-wallet.json
and puts it in the PRIVATE_KEY env var for the child process. The key is
never printed, logged, or written anywhere by this script.

Usage: python3 scripts/run-with-key.py npm run agent -- --once
"""
import json
import os
import subprocess
import sys
from pathlib import Path

WALLET_FILE = Path.home() / "workspace/goals/make-100-1-000-in-november/hidden_files/farming-wallet.json"


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: run-with-key.py <command> [args...]", file=sys.stderr)
        return 2
    with open(WALLET_FILE) as f:
        data = json.load(f)
    private_key = data["evm"]["private_key_hex"]
    env = dict(os.environ)
    env["PRIVATE_KEY"] = private_key
    result = subprocess.run(sys.argv[1:], env=env)
    return result.returncode


if __name__ == "__main__":
    raise SystemExit(main())
