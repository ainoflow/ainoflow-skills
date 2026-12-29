#!/usr/bin/env python3
"""Fail the blog tree on dash, claim, front-matter, branding, and publish-gate checks."""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SKIP_DIR_NAMES = {
    "_site",
    ".jekyll-cache",
    ".sass-cache",
    "vendor",
    ".bundle",
    ".git",
}
SKIP_FILE_NAMES = {"Gemfile.lock"}
SKIP_SUFFIXES = {".woff", ".woff2", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico"}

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
TO_VALIDATE_RE = re.compile(r"TO-VALIDATE")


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
    return sorted(directory.glob("*.md"))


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
        if "/" in token or "." in token:
            return " "
        return token

    return PATHISH_RE.sub(pathish_repl, stripped)


def check_lowercase_ainoflow(path: Path, text: str, failures: list[str]) -> None:
    rel = path.relative_to(ROOT)
    remainder = strip_allowed_ainoflow(text)
    for lineno, line in enumerate(remainder.splitlines(), 1):
        if LOWER_AINOFLOW_RE.search(line):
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


def check_to_validate(
    path: Path, *, published: bool, failures: list[str], warnings: list[str]
) -> None:
    text = path.read_text(encoding="utf-8")
    rel = path.relative_to(ROOT)
    for lineno, line in enumerate(text.splitlines(), 1):
        if TO_VALIDATE_RE.search(line):
            message = f"{rel}:{lineno}: TO-VALIDATE marker"
            if published:
                fail(f"{message} in a post that would be published", failures)
            else:
                warn(f"{message} in a draft (not published)", warnings)


def check_posts(failures: list[str], warnings: list[str]) -> None:
    posts = markdown_posts(POSTS_DIR)
    drafts = markdown_posts(DRAFTS_DIR)
    if POSTS_DIR.is_dir():
        for path in posts:
            check_front_matter(path, failures)
            check_to_validate(
                path, published=True, failures=failures, warnings=warnings
            )
    for path in drafts:
        check_front_matter(path, failures)
        check_to_validate(path, published=False, failures=failures, warnings=warnings)


def main() -> int:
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
    check_posts(failures, warnings)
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
