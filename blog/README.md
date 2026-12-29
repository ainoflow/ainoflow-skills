# Ainoflow Blog

Static Jekyll site for `https://blog.ainoflow.io`. The files live in this `/blog` folder because GitHub Pages' built-in sources are repo root or `/docs`. Publishing is **not** enabled: Pages and DNS wait for a maintainer.

## Preview locally

From this `blog/` directory:

```sh
bundle install
bundle exec jekyll serve
```

Open `http://127.0.0.1:4000/`. Canonical tags still point at `https://blog.ainoflow.io/...` because `_config.yml` sets `url: https://blog.ainoflow.io` and `baseurl: ""`.

## Add a post

1. Create `blog/_posts/YYYY-MM-DD-slug.md`.
2. Set front matter: `layout: post`, `title`, `description` (about 140-160 characters), and `canonical_url` matching the permalink `https://blog.ainoflow.io/<slug>/`.
3. Permalinks are `/:title/` (the slug from the filename after the date).
4. Run `./check.py` from this directory, then `bundle exec jekyll build`.

## Cross-posts (dev.to and similar)

If you republish on [dev.to](https://dev.to), set that platform's canonical field to the **blog.ainoflow.io** URL, not the syndicate URL. Example for the first article:

`https://blog.ainoflow.io/share-context-claude-code-codex-cursor-mcp/`

dev.to front matter uses `canonical_url` for this. Search engines should treat `blog.ainoflow.io` as the original.

## Go-live checklist (maintainer only)

Do not run these steps from a drive-by PR. Publishing waits for maintainer go.

1. In the GitHub repo, enable Pages with **GitHub Actions** as the source (not `/docs` or branch root).
2. Add a DNS CNAME record: `blog.ainoflow.io` -> the GitHub Pages host GitHub shows for this repo.
3. Confirm `blog/CNAME` is exactly `blog.ainoflow.io`.
4. Run the workflow `.github/workflows/blog-pages.yml` via **workflow_dispatch**. It has no push trigger on purpose.
5. Check that a live page includes `<link rel="canonical" href="https://blog.ainoflow.io/...">`.
