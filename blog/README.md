# Ainoflow Blog

Static Jekyll site for `https://blog.ainoflow.io`. The files live in this `/blog` folder because GitHub Pages' built-in sources are repo root or `/docs`. Publishing is **not** enabled: Pages and DNS wait for a maintainer.

## Preview locally

From this `blog/` directory:

```sh
bundle install
bundle exec jekyll serve --drafts
```

`--drafts` includes files under `_drafts/`. Open `http://127.0.0.1:4000/`. Canonical tags still point at `https://blog.ainoflow.io/...` because `_config.yml` sets `url: https://blog.ainoflow.io` and `baseurl: ""`. While `preview: true`, pages include `<meta name="robots" content="noindex">`.

From the repo root, `python3 blog/check.py` must pass before a Pages deploy. Drafts may print unverified-marker warnings. A marker in `_posts/` is a failure. The deploy workflow runs `python3 blog/check.py --deploy`, which also fails when `_posts` has no dated post.

## Add a post

1. Draft in `blog/_drafts/YYYY-MM-DD-slug.md` until live validation is done.
2. Set front matter: `layout: post`, `title`, `description` (about 140-160 characters), and `canonical_url` matching the permalink `https://blog.ainoflow.io/<slug>/`.
3. Permalinks are `/:title/` (the slug from the filename after the date).
4. Run `python3 blog/check.py` from the repo root, then `bundle exec jekyll build` from this directory. Move the file to `blog/_posts/` only after TO-VALIDATE items are cleared.

## Cross-posts (dev.to and similar)

If you republish on [dev.to](https://dev.to), set that platform's canonical field to the **blog.ainoflow.io** URL, not the syndicate URL. Example for the first article:

`https://blog.ainoflow.io/share-context-claude-code-codex-cursor-mcp/`

dev.to front matter uses `canonical_url` for this. Search engines should treat `blog.ainoflow.io` as the original.

## Go-live checklist (maintainer only)

Do not run these steps from a drive-by PR. Publishing waits for maintainer go.

1. In the GitHub repo, enable Pages with **GitHub Actions** as the source (not `/docs` or branch root).
2. In repo **Settings > Pages**, set the custom domain to `blog.ainoflow.io`. Actions-based deploys use that setting.
3. Add a DNS CNAME record: `blog.ainoflow.io` -> the GitHub Pages host GitHub shows for this repo.
4. Confirm `blog/CNAME` is exactly `blog.ainoflow.io`.
5. Complete **live validation** of every TO-VALIDATE item in the draft (Claude Code config, Codex config, cross-agent recall, Cursor `AGENTS.md` load, Claude Code `@AGENTS.md` import, n8n GET/PUT/POST including `%2F` keys, Cursor `${env:VAR}` headers). For Claude Code, after `export AINOFLOW_API_KEY=...`, run:

   `claude mcp add --transport http ainoflow-memory https://mcp.ainoflow.io/mcp/v1/memory --header 'Authorization: Bearer ${AINOFLOW_API_KEY}'`

6. After each item is validated, remove **both** the HTML-comment `<!-- TO-VALIDATE: ... -->` marker **and** the visible `Note: TO-VALIDATE` blockquote for that item.
7. Move the post from `blog/_drafts/` to `blog/_posts/` and set the final date in the filename.
8. Set `preview: false` in `blog/_config.yml` so the noindex meta is dropped.
9. Run `python3 blog/check.py` from the repo root. It must pass with no unverified markers left in `_posts`. Then confirm `python3 blog/check.py --deploy` also passes (dated post present).
10. Run the workflow `.github/workflows/blog-pages.yml` via **workflow_dispatch**. It has no push trigger on purpose. The deploy job runs `python3 blog/check.py --deploy` before deploy.
11. Check that a live page includes `<link rel="canonical" href="https://blog.ainoflow.io/...">` and does not include `<meta name="robots" content="noindex">`.
