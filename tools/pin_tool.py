"""Create and verify the pin file that ties a project's vendored tooling copy to a tag.

make:   python tooling/pin_tool.py make --tag tooling-vX.Y.Z      (run in the shared repo)
verify: python tools/pin_tool.py verify                           (run in a project)

The pin records, per vendored file, the SHA-256 of its content with CRLF folded to LF, so
a Windows checkout (autocrlf) and a Linux checkout hash the same. Verify needs no network
and no credential.

Scope: this guards against accidental drift of a vendored copy. It cannot stop a pull
request that edits the tools, this verifier and the pin together; that is caught by
reviewing the bump like code (compare the pin with the one published at the tag).
"""
import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

TOOLS = ("jira", "github", "confluence", "sonarcloud")
PIN_NAME = "TOOLING-PIN.json"


class PinError(Exception):
    pass


def digest(path):
    data = Path(path).read_bytes().replace(b"\r\n", b"\n")
    return hashlib.sha256(data).hexdigest()


def _ignored(rel_parts):
    name = rel_parts[-1]
    return "__pycache__" in rel_parts or name.endswith(".local.json")


def tracked_files(base):
    """Vendored set under base: every file below the tool folders (recursive), sorted, minus
    git-ignored local state. A symlink is refused, never followed."""
    found = []
    for tool in TOOLS:
        folder = Path(base) / tool
        if not folder.is_dir():
            continue
        for path in sorted(folder.rglob("*")):
            rel = path.relative_to(base).parts
            if _ignored(rel):
                continue
            if path.is_symlink():
                raise PinError(f"symlink not allowed: {'/'.join(rel)}")
            if path.is_file():
                found.append("/".join(rel))
    if (Path(base) / "pin_tool.py").is_file():
        found.append("pin_tool.py")
    return found


def build(base, tag, commit):
    files = {rel: digest(Path(base) / rel) for rel in tracked_files(base)}
    return {"source": "MWSoftworks/tooling", "tag": tag, "commit": commit, "files": files}


def verify(base, pin):
    """Return a list of problems; empty means the vendored copy matches the pin."""
    expected = pin.get("files") if isinstance(pin, dict) else None
    if not isinstance(expected, dict) or not expected:
        return ["pin lists no files"]
    actual = {rel: digest(Path(base) / rel) for rel in tracked_files(base)}
    problems = []
    for rel, want in sorted(expected.items()):
        if rel not in actual:
            problems.append(f"missing: {rel}")
        elif actual[rel] != want:
            problems.append(f"changed: {rel}")
    problems += [f"unpinned: {rel}" for rel in sorted(set(actual) - set(expected))]
    return problems


def _git(repo, *args):
    done = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True)
    if done.returncode != 0:
        raise PinError(f"git {args[0]} failed")
    return done.stdout.strip()


def make(base, tag):
    if not isinstance(tag, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._/-]{0,200}", tag, flags=re.ASCII):
        raise PinError("tag must be a safe git reference")
    repo = Path(base).parent
    commit = _git(repo, "rev-list", "-n", "1", tag)
    if _git(repo, "rev-parse", "HEAD") != commit:
        raise PinError(f"HEAD is not {tag}; check the tag out first")
    if _git(repo, "status", "--porcelain", "--", str(base)):
        raise PinError("tooling/ has uncommitted changes")
    pin = build(base, tag, commit)
    (Path(base) / PIN_NAME).write_text(json.dumps(pin, indent=2, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
    return pin


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="cmd", required=True)
    made = sub.add_parser("make")
    made.add_argument("--tag", required=True)
    sub.add_parser("verify")
    args = parser.parse_args(argv)
    here = Path(__file__).resolve().parent
    try:
        if args.cmd == "make":
            pin = make(here, args.tag)
            print(f"Wrote {here / PIN_NAME} for {args.tag} ({pin['commit'][:12]}), {len(pin['files'])} files")
            return 0
        pin_path = here / PIN_NAME
        if not pin_path.is_file():
            raise PinError(f"No {PIN_NAME} next to this script")
        try:
            pin = json.loads(pin_path.read_text(encoding="utf-8"))
        except ValueError:
            raise PinError(f"{PIN_NAME} is not valid JSON") from None
        problems = verify(here, pin)
    except PinError as error:
        print(str(error), file=sys.stderr)
        return 1
    for line in problems:
        print(line, file=sys.stderr)
    if problems:
        print(f"Vendored tooling does not match pin {pin.get('tag')}", file=sys.stderr)
        return 1
    print(f"Vendored tooling matches pin {pin.get('tag')} ({len(pin['files'])} files)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
