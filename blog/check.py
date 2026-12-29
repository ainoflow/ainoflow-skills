#!/usr/bin/env python3
"""Fail the blog tree on dash, claim, front-matter, branding, and publish-gate checks."""

from __future__ import annotations

import argparse
import re
import sys
from collections.abc import Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SKIP_DIR_NAMES = {
    "_site",
    ".jekyll-cache",
    ".sass-cache",
    "vendor",
    ".bundle",
    ".git",
    "__pycache__",
}
SKIP_FILE_NAMES = {"Gemfile.lock"}
SKIP_SUFFIXES = {
    ".woff",
    ".woff2",
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".ico",
    ".pyc",
    ".pyo",
}
POST_SUFFIXES = {".md", ".markdown"}

EM_DASH = "\u2014"
EN_DASH = "\u2013"
FORBIDDEN = re.compile(
    r"exactly-once|exactly once|GDPR|never leaves|OCR|Marketplace listing|Memory node",
    re.IGNORECASE,
)
POSTS_DIR = ROOT / "_posts"
DRAFTS_DIR = ROOT / "_drafts"
FRONT_MATTER_RE = re.compile(r"\A---\s*\n(.*?)\n---\s*\n", re.DOTALL)
FENCE_RE = re.compile(r"```.*?```", re.DOTALL)
INLINE_CODE_RE = re.compile(r"`[^`]+`")
URL_RE = re.compile(r"https?://[^\s)>\]]+")
PATHISH_RE = re.compile(
    r"(?i)(?<![A-Za-z0-9])[A-Za-z0-9._/-]*ainoflow[A-Za-z0-9._/-]*(?![A-Za-z0-9])"
)
LOWER_AINOFLOW_RE = re.compile(r"ainoflow")
HTML_COMMENT_RE = re.compile(r"<!--(.*?)-->", re.DOTALL)
NOTE_LINE_RE = re.compile(r"^(?:>\s*)?Note:\s+(.*)$", re.IGNORECASE)
DATE_POST_RE = re.compile(r"^\d{4}-\d{2}-\d{2}-")
# Marker token plus visible unverified wording. Keep this tight so ordinary
# prose such as "not a packaged integration" does not match.
UNVERIFIED_PHRASE_RE = re.compile(
    r"TO-VALIDATE"
    r"|\buntested\b"
    r"|\bunverified\b"
    r"|not yet tested"
    r"|\bnot tested\b"
    r"|has not been tested"
    r"|have not been tested"
    r"|has not been re-tested"
    r"|have not been re-tested"
    r"|was not re-tested"
    r"|were not re-tested"
    r"|not re-tested"
    r"|not been run end to end"
    r"|not been tested end to end",
    re.IGNORECASE,
)


def iter_files() -> list[Path]:
    files: list[Path] = []
    for path in ROOT.rglob("*"):
        if not path.is_file():
            continue
        if any(part in SKIP_DIR_NAMES for part in path.parts):
            continue
        if path.name in SKIP_FILE_NAMES:
            continue
        if path.suffix.lower() in SKIP_SUFFIXES:
            continue
        files.append(path)
    return sorted(files)


def markdown_posts(directory: Path) -> list[Path]:
    if not directory.is_dir():
        return []
    files: list[Path] = []
    for path in directory.rglob("*"):
        if path.is_file() and path.suffix.lower() in POST_SUFFIXES:
            files.append(path)
    return sorted(files)


def is_publishable_post(path: Path) -> bool:
    return DATE_POST_RE.match(path.name) is not None


def fail(message: str, failures: list[str]) -> None:
    failures.append(message)


def warn(message: str, warnings: list[str]) -> None:
    warnings.append(message)


def check_dashes(path: Path, text: str, failures: list[str]) -> None:
    rel = path.relative_to(ROOT)
    for lineno, line in enumerate(text.splitlines(), 1):
        if EM_DASH in line or EN_DASH in line:
            fail(f"{rel}:{lineno}: em dash or en dash", failures)


def check_forbidden(path: Path, text: str, failures: list[str]) -> None:
    rel = path.relative_to(ROOT)
    for lineno, line in enumerate(text.splitlines(), 1):
        match = FORBIDDEN.search(line)
        if match:
            fail(f"{rel}:{lineno}: forbidden phrase {match.group(0)!r}", failures)


def strip_allowed_ainoflow(text: str) -> str:
    stripped = FENCE_RE.sub(" ", text)
    stripped = INLINE_CODE_RE.sub(" ", stripped)
    stripped = URL_RE.sub(" ", stripped)

    def pathish_repl(match: re.Match[str]) -> str:
        token = match.group(0)
        # Keep the bare brand word so lowercase "ainoflow" still fails.
        # Strip hyphenated names, hostnames, env vars, and paths.
        if token.lower() == "ainoflow":
            return token
        return " "

    return PATHISH_RE.sub(pathish_repl, stripped)


def iter_non_fence_lines(text: str) -> Iterator[tuple[int, str]]:
    in_fence = False
    for lineno, line in enumerate(text.splitlines(), 1):
        if line.strip().startswith("```"):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        yield lineno, line


def check_lowercase_ainoflow(path: Path, text: str, failures: list[str]) -> None:
    rel = path.relative_to(ROOT)
    for lineno, line in iter_non_fence_lines(text):
        remainder = strip_allowed_ainoflow(line)
        if LOWER_AINOFLOW_RE.search(remainder):
            fail(
                f"{rel}:{lineno}: lowercase 'ainoflow' outside URLs/paths/code",
                failures,
            )


def has_front_matter_key(front: str, key: str) -> bool:
    return re.search(rf"^{re.escape(key)}\s*:", front, re.MULTILINE) is not None


def check_front_matter(path: Path, failures: list[str]) -> None:
    text = path.read_text(encoding="utf-8")
    match = FRONT_MATTER_RE.match(text)
    rel = path.relative_to(ROOT)
    if not match:
        fail(f"{rel}: missing YAML front matter", failures)
        return
    front = match.group(1)
    if not has_front_matter_key(front, "canonical_url"):
        fail(f"{rel}: missing canonical_url", failures)
    if not has_front_matter_key(front, "description"):
        fail(f"{rel}: missing description", failures)


def is_unverified_marker(line: str) -> bool:
    stripped = line.strip()
    if not stripped:
        return False
    if "TO-VALIDATE" in stripped:
        return True
    for comment in HTML_COMMENT_RE.findall(stripped):
        if UNVERIFIED_PHRASE_RE.search(comment):
            return True
    note = NOTE_LINE_RE.match(stripped)
    if note and UNVERIFIED_PHRASE_RE.search(note.group(1)):
        return True
    # Visible notes: a blockquote, or a line whose main claim is the
    # unverified wording. Do not scan every occurrence of "unverified"
    # in ordinary prose ("treat the block as unverified").
    if stripped.startswith(">") and UNVERIFIED_PHRASE_RE.search(stripped):
        return True
    if re.fullmatch(
        r"(?:this (?:path|config|step|header|import) )?is not yet tested\.?",
        stripped,
        re.IGNORECASE,
    ):
        return True
    if re.fullmatch(
        r"(?:the import )?was not re-tested\.?",
        stripped,
        re.IGNORECASE,
    ):
        return True
    return False


def check_to_validate(
    path: Path, *, published: bool, failures: list[str], warnings: list[str]
) -> None:
    text = path.read_text(encoding="utf-8")
    rel = path.relative_to(ROOT)
    for lineno, line in enumerate(text.splitlines(), 1):
        if is_unverified_marker(line):
            message = f"{rel}:{lineno}: unverified marker"
            if published:
                fail(f"{message} in a post that would be published", failures)
            else:
                warn(f"{message} in a draft (not published)", warnings)


def check_posts(
    failures: list[str], warnings: list[str], *, deploy: bool
) -> None:
    posts = markdown_posts(POSTS_DIR)
    drafts = markdown_posts(DRAFTS_DIR)
    publishable = [path for path in posts if is_publishable_post(path)]
    if deploy and not publishable:
        fail("_posts contains no publishable post (YYYY-MM-DD-*.md)", failures)
    for path in posts:
        check_front_matter(path, failures)
        check_to_validate(path, published=True, failures=failures, warnings=warnings)
    for path in drafts:
        check_front_matter(path, failures)
        check_to_validate(path, published=False, failures=failures, warnings=warnings)


def run_self_test() -> None:
    should_match = [
        "<!-- TO-VALIDATE: Claude Code config -->",
        "> Note: TO-VALIDATE - this config has not been tested end to end yet.",
        "> Note: this header syntax is untested.",
        "Note: unverified against a live key.",
        "This path is not yet tested.",
        "The import was not re-tested.",
        "<!-- untested header interpolation -->",
    ]
    should_not_match = [
        "Do not invent a session store.",
        "This is a remote MCP URL plus a header, not a packaged integration.",
        "Instruction files are the contract. They are not the archive.",
        "Chat history can resume in the same client.",
        "Encode each slash in the key as %2F.",
        "Keep overlapping rules in AGENTS.md.",
        "If the Memory tools do not appear, stop and treat the block as unverified.",
        "Single quotes around the header keep the shell from expanding the variable.",
    ]
    for line in should_match:
        if not is_unverified_marker(line):
            raise AssertionError(f"self-test: expected a marker: {line!r}")
    for line in should_not_match:
        if is_unverified_marker(line):
            raise AssertionError(f"self-test: false positive: {line!r}")
    if is_publishable_post(Path("_posts/.gitkeep")):
        raise AssertionError("self-test: .gitkeep must not be publishable")
    if not is_publishable_post(
        Path("_posts/2026-12-30-share-context-claude-code-codex-cursor-mcp.md")
    ):
        raise AssertionError("self-test: dated markdown must be publishable")
    comment_remainder = strip_allowed_ainoflow(
        "<!-- claude mcp add ainoflow-memory https://mcp.ainoflow.io/mcp -->"
    )
    if LOWER_AINOFLOW_RE.search(comment_remainder):
        raise AssertionError(
            "self-test: hyphenated server name must not count as lowercase brand"
        )
    if not LOWER_AINOFLOW_RE.search(strip_allowed_ainoflow("connect with ainoflow Memory")):
        raise AssertionError("self-test: bare lowercase brand must still fail")
    if LOWER_AINOFLOW_RE.search(strip_allowed_ainoflow("Use Ainoflow Memory")):
        raise AssertionError("self-test: capitalized brand must not fail")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--deploy",
        action="store_true",
        help="Also fail when _posts has no dated publishable post.",
    )
    parser.add_argument(
        "--self-test",
        action="store_true",
        help="Run matcher self-test and exit (also runs before every check).",
    )
    args = parser.parse_args(argv)
    try:
        run_self_test()
    except AssertionError as exc:
        print(f"check.py self-test failed: {exc}", file=sys.stderr)
        return 1
    if args.self_test:
        print("check.py self-test passed")
        return 0

    failures: list[str] = []
    warnings: list[str] = []
    for path in iter_files():
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            fail(f"{path.relative_to(ROOT)}: not valid UTF-8 text", failures)
            continue
        check_dashes(path, text, failures)
        if path.name == "check.py":
            continue
        check_forbidden(path, text, failures)
        check_lowercase_ainoflow(path, text, failures)
    check_posts(failures, warnings, deploy=args.deploy)
    for item in warnings:
        print(f"check.py warning: {item}", file=sys.stderr)
    if failures:
        print("check.py failed:", file=sys.stderr)
        for item in failures:
            print(f"  {item}", file=sys.stderr)
        return 1
    print("check.py passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
