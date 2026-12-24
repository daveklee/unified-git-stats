# Unified Git Stats

[![npm version](https://img.shields.io/npm/v/unified-git-stats?color=34d399)](https://www.npmjs.com/package/unified-git-stats)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js >= 18.18](https://img.shields.io/badge/node-%3E%3D18.18.0-34d399.svg)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-a78bfa.svg)](#)

Generate a **free, auto-updating, zero-dependency** code activity dashboard that unifies commits, exact `+/-` line diffs, languages, streaks, and coding rhythms across **multiple GitHub accounts** — hosted for free on **GitHub Pages** and refreshed automatically via **GitHub Actions**.

- **Multi-account & unified:** Inspect all of your GitHub accounts combined (`Personal + Work + Studio`) or filter per account, by year (`Last 12 Months`, `2026`, `All Time`), and by commit or line volume.
- **Exact git-level metrics:** Computes real additions/deletions, per-language lines touched (with lockfiles/minified files excluded), day-of-week & hour-of-day coding rhythms, and streaks from bare git history.
- **Zero-trust privacy by default:** Runs inside *your* own GitHub Actions workflow (or locally) and aggregates private repositories as `"Private Repos (N)"` without exposing private repository names (`exposePrivateRepoNames: false`).
- **Embeddable anywhere:** Includes a standalone static page (`site/index.html`) plus a zero-dependency `<github-yearly-stats>` Web Component you can embed on your personal website in either **Full Dashboard** or **Compact Calendar** mode.

**Requirements:** Node.js `>= 18.18.0` and `git` (plus optional [`gh` CLI](https://cli.github.com/) for 1-click secret/Pages provisioning).

---

## Live Showcase & Examples

Explore the promotional landing page and live output examples hosted via GitHub Pages at **[daveklee.github.io/unified-git-stats](https://daveklee.github.io/unified-git-stats/)** (or clone this repo and run `npm run preview:showcase`):

- **Interactive Landing Page** (`showcase/index.html`) — switch between 2-account and 3-account datasets and toggle Full Dashboard vs. Compact Calendar mode live.
- **2-Account Full Dashboard** (`showcase/examples/duo-builder.html`) — Personal + Work/Studio combined with stacked velocity and aggregated private repos.
- **3-Account Multi-Year Stack** (`showcase/examples/triple-stack.html`) — Open Source + Startup + Studio across 3 calendar years (`2024–2026`).
- **Portfolio Calendar Embed** (`showcase/examples/portfolio-embed.html`) — demonstrates dropping `<github-yearly-stats mode="calendar">` into a personal site.

> When deployed on `daveklee/unified-git-stats`, the GitHub Actions workflow automatically deploys `showcase/` to GitHub Pages. When **you** click **[Use this template](https://github.com/daveklee/unified-git-stats/generate)**, the same workflow automatically detects your repository and builds/deploys `site/` with your own GitHub stats.

---

## Quick Start (Choose Either Path)

### Option A: 60-Second Interactive CLI (`npx`)

Run the setup wizard anywhere with Node 18.18+ and `git`:

```bash
npx unified-git-stats
```

The wizard lets you connect **1 or more GitHub accounts** using whichever auth method is easiest:
1. **`gh` CLI auto-detect** — automatically detects accounts already signed into `gh auth login`.
2. **GitHub OAuth Device Flow** — one-time browser verification code (open in separate browser profiles/incognito for multiple accounts).
3. **Guided Fine-Grained PAT** — least-privilege read-only token (`Contents: Read`, `Metadata: Read`). The wizard opens a prefilled GitHub form for each account.
4. **Public repositories only** — zero token needed.

GitHub does not allow apps to mint personal access tokens automatically. The wizard opens the token form, you click **Generate token**, then paste it back into the terminal. Tokens are written to `.env` (gitignored, `0600`) and, on deploy, uploaded to Actions secrets over stdin.

Then it writes `accounts.config.json`, generates your local dashboard, and can **automatically create your public GitHub Pages repo, set your Actions secrets, enable Pages, and kick off the first build**.

Use a dedicated **git-stats** repo for your live dashboard. This `unified-git-stats` repository is the template/showcase.

---

### Option B: 2-Minute "Use this template" on GitHub (No Terminal Required)

1. Click **[Use this template](https://github.com/daveklee/unified-git-stats/generate) → "Create a new repository"** at the top of this repo (name it e.g. `git-stats`).
2. Go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Trigger **Actions → Refresh Unified Git Stats → Run workflow** (or push a change).
   - **Single account, public repos only:** Literally **zero configuration** needed! When `accounts` in `accounts.config.json` is empty, the workflow automatically reads `GITHUB_REPOSITORY_OWNER` and builds your public stats using the built-in `GITHUB_TOKEN`.
   - **Multiple accounts and/or private repos:** the easiest path is still Option A. Clone your new `git-stats` repo, then run `npx unified-git-stats` or `npx unified-git-stats auth --repo <you>/git-stats`. If you prefer the GitHub UI:
     1. Create a read-only **Fine-Grained PAT** per account (`Contents: Read-only`, `Metadata: Read-only`, **All repositories**) at [github.com/settings/personal-access-tokens/new](https://github.com/settings/personal-access-tokens/new). Prefer this over `gh` login tokens: `gh` tokens can write to repos and are invalidated when you sign in again.
     2. Add each token in **Settings → Secrets and variables → Actions** as `GH_TOKEN_1`, `GH_TOKEN_2`, etc. From a terminal, pipe the token on stdin: `gh secret set GH_TOKEN_1 --repo <you>/git-stats`.
     3. Edit `accounts.config.json` to list your accounts (referencing `"tokenEnv": "GH_TOKEN_1"`, `"GH_TOKEN_2"`, etc.).

Your dashboard goes live at `https://<your-username>.github.io/<repo-name>/` and refreshes automatically every Monday at `06:00 UTC` without adding bot commits to your git history.

---

## CLI Commands

```bash
npx unified-git-stats                 # Interactive setup wizard (default)
npx unified-git-stats refresh         # Fetch repos & rebuild site/data/github-stats.json
npx unified-git-stats preview         # Serve site/ locally at http://127.0.0.1:4173
npx unified-git-stats deploy          # Provision/update your GitHub Pages repo from config
npx unified-git-stats auth            # Rotate read-only PATs and update .env / Actions secrets
npx unified-git-stats demo            # Regenerate sample multi-account dataset
```

If a GitHub Action fails with `401 Bad credentials`, the stored `GH_TOKEN_*` secret is expired or was revoked. From your `git-stats` checkout:

```bash
npx unified-git-stats auth --repo <you>/git-stats
```

That command opens a prefilled read-only PAT form for each account, writes the new tokens to `.env`, and uploads them to Actions secrets when `gh` is signed in. Then re-run **Refresh Unified Git Stats**.

### Updating an existing dashboard

Your `git-stats` repo keeps its own copy of the page files. npm upgrades do not rewrite that repo automatically.

1. Copy the latest `site/github-stats-widget.js`, `site/index.html`, `site/styles.css`, and `site/page.js` from this package or from [daveklee/unified-git-stats](https://github.com/daveklee/unified-git-stats) into your `git-stats` checkout.
2. Commit and push. **Refresh Unified Git Stats** will rebuild GitHub Pages.
3. If tokens need replacing, run `npx unified-git-stats@latest auth --repo <you>/git-stats` from that checkout.

Useful `refresh` flags:
- `--demo` — generate sample data without hitting GitHub
- `--no-fetch` — re-aggregate from `.cache/github-stats-repos` offline
- `--allow-public-fallback` — fall back to public repos if a token env var is unset
- `--include-forks` / `--include-merges` / `--include-lockfiles`
- `--expose-private-names` — show private repo names instead of aggregating them
- `--timezone America/New_York` — override timezone
- `--new-tech` — print newly used technologies, plugins, tools, and libraries on the CLI (off by default)
- `--since last-12-months` — time window for `--new-tech` (also accepts `2026`, `YYYY-MM-DD`, `90d`, `12m`, `1y`, or `all-time`; passing `--since` enables the new-tech list)

---

## Embedding on Your Personal Site

Click the **Embed** button on your deployed stats page to copy pre-filled snippets pointing to your live `github-stats-widget.js` and `data/github-stats.json`, or paste:

```html
<script type="module" src="https://<user>.github.io/git-stats/github-stats-widget.js"></script>

<!-- Full dashboard -->
<github-yearly-stats
  src="https://<user>.github.io/git-stats/data/github-stats.json"
  default-year="last-12-months"
  default-account="all">
</github-yearly-stats>

<!-- Or compact calendar card -->
<github-yearly-stats
  src="https://<user>.github.io/git-stats/data/github-stats.json"
  mode="calendar"
  href="https://<user>.github.io/git-stats/"
  cta-label="Explore Full Stats">
</github-yearly-stats>
```

---

## Programmatic & Web Component Usage

You can also install `unified-git-stats` as a package to run refreshes from Node or bundle the Shadow DOM Web Component directly:

```js
// Programmatic refresh
import { refreshStats } from 'unified-git-stats';
await refreshStats({ cwd: process.cwd() });

// Register <github-yearly-stats> custom element in a frontend bundle
import 'unified-git-stats/widget';
```

---

## `accounts.config.json` Reference

```json
{
  "profile": {
    "name": "Alex Rivera",
    "title": "Yearly Code Activity",
    "subtitle": "Unified commits, lines, and git stats across @alex and @alex-studio",
    "website": "https://example.com",
    "accent": "#34d399"
  },
  "timezone": "auto",
  "options": {
    "includePrivate": true,
    "includeForks": false,
    "includeMerges": false,
    "ignoreLockfiles": true,
    "exposePrivateRepoNames": false,
    "concurrency": 4,
    "excludeRepos": ["owner/repo-to-skip"],
    "authorFilter": []
  },
  "accounts": [
    {
      "id": "personal",
      "username": "alex",
      "label": "Personal",
      "color": "#34d399",
      "auth": { "method": "env", "tokenEnv": "GH_TOKEN_1" },
      "extraRepos": ["some-org/shared-repo"],
      "authorFilter": ["alex@example.com"]
    },
    {
      "id": "work",
      "username": "alex-studio",
      "label": "Studio",
      "color": "#a78bfa",
      "auth": { "method": "env", "tokenEnv": "GH_TOKEN_2" }
    }
  ]
}
```

### Auth Methods
- `{ "method": "env", "tokenEnv": "GH_TOKEN_1" }` — reads from `.env` locally or GitHub Actions Secrets in CI. Use a read-only fine-grained PAT here.
- `{ "method": "gh" }` — reads locally from `gh auth token --user <username>`. Fine for local refreshes. Do not copy these tokens into Actions secrets.
- `{ "method": "none" }` — public repositories only (unauthenticated).
- `{ "method": "github_actions_default" }` — uses `GITHUB_TOKEN` in GitHub Actions for public repositories of `username`.

### Enabling GitHub OAuth Device Flow (Optional)
If you host your own OAuth App for `npx unified-git-stats --client-id <id>` (or fork and set `DEFAULT_OAUTH_CLIENT_ID` in `src/lib/auth-wizard.mjs`):
1. Create an OAuth App at [github.com/settings/developers](https://github.com/settings/developers).
2. Enable **Device Flow** on the app settings page (no client secret is required by the CLI).
3. Pass `--client-id <YOUR_CLIENT_ID>` or set `UNIFIED_GIT_STATS_OAUTH_CLIENT_ID`.

---

## License

MIT © 2026 Dave Klee
