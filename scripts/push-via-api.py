#!/usr/bin/env python3
"""Push the local HEAD commit to GitHub via the Git Data API.

Plain `git push` does not work from the build VM (no credential helper),
so commits are pushed as: blobs for changed files -> new tree on top of
the remote HEAD tree -> commit -> ref update. The created tree SHA is
verified against the local commit's tree before the ref moves, so what
lands on GitHub is byte-identical to the local commit.

Usage: make a local commit first, then run this script. It pushes
exactly one commit (HEAD) whose parent must be the current remote main.
"""
import base64
import os
import subprocess
import sys

sys.path.insert(0, os.path.expanduser("~/workspace/custom-connectors/custom.github/bin"))
import github_api  # noqa: E402

REPO = "XirGabby/sentinel-agent"
os.chdir(os.path.expanduser("~/workspace/sentinel-agent"))


def git(*args: str) -> str:
    return subprocess.check_output(["git", *args], text=True).strip()


def main() -> int:
    local_tree = git("rev-parse", "HEAD^{tree}")
    message = git("log", "-1", "--format=%B")
    parent_local = git("rev-parse", "HEAD^")

    status, ref = github_api.call("GET", f"/repos/{REPO}/git/ref/heads/main")
    assert status == 200, (status, ref)
    remote_head = ref["object"]["sha"]
    assert remote_head == parent_local, (
        f"remote main {remote_head[:10]} != local parent {parent_local[:10]} "
        "— fetch and rebase before pushing"
    )

    entries = []
    for line in git("diff", "--name-status", "HEAD^", "HEAD").splitlines():
        parts = line.split("\t")
        change, path = parts[0], parts[-1]
        if change == "D":
            entries.append({"path": path, "mode": "100644", "type": "blob", "sha": None})
            continue
        with open(path, "rb") as f:
            raw = f.read()  # raw bytes, never stripped/text-mode
        status, blob = github_api.call(
            "POST",
            f"/repos/{REPO}/git/blobs",
            {"content": base64.b64encode(raw).decode("ascii"), "encoding": "base64"},
        )
        assert status == 201, (status, blob)
        mode = "100755" if os.access(path, os.X_OK) else "100644"
        entries.append({"path": path, "mode": mode, "type": "blob", "sha": blob["sha"]})

    status, parent_commit = github_api.call("GET", f"/repos/{REPO}/git/commits/{remote_head}")
    assert status == 200, (status, parent_commit)
    status, tree = github_api.call(
        "POST",
        f"/repos/{REPO}/git/trees",
        {"base_tree": parent_commit["tree"]["sha"], "tree": entries},
    )
    assert status == 201, (status, tree)
    assert tree["sha"] == local_tree, f"tree mismatch: remote {tree['sha']} local {local_tree}"

    status, commit = github_api.call(
        "POST",
        f"/repos/{REPO}/git/commits",
        {"message": message, "tree": tree["sha"], "parents": [remote_head]},
    )
    assert status == 201, (status, commit)
    status, _ = github_api.call(
        "PATCH", f"/repos/{REPO}/git/refs/heads/main", {"sha": commit["sha"]}
    )
    assert status == 200, status
    print(f"pushed {commit['sha'][:10]} (tree {tree['sha'][:10]} verified == local)")

    # The API commit has a different SHA (server-side author dates) but the
    # identical tree; move local main onto it so the next commit stacks.
    subprocess.check_call(["git", "fetch", "-q", "origin", "main"])
    subprocess.check_call(["git", "reset", "-q", "--soft", "origin/main"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
