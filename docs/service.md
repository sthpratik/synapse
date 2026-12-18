# Synapse Service

HTTP service around the Synapse runner. Trigger load/comparison jobs via API, store reports on disk, and browse or share them in a simple Express UI.

Cron jobs and deploy hooks live **outside** this app — they call the same HTTP endpoints.

> **Internal use:** there is no authentication. Run only on trusted networks.

## Requirements

- **Node.js 26+**
- K6 (auto-install script / Homebrew / apt, or bundled in the Docker image)
- Chromium for screenshot / visual-text comparisons (bundled in Docker)

## Quick start

```bash
npm install
npm run build
CONFIG_DIR=./configs DATA_DIR=./data npm run server
```

Dev (TypeScript via `tsx`):

```bash
CONFIG_DIR=./configs DATA_DIR=./data npm run server:dev
```

Open `http://localhost:3000`.

Seed configs go in `./configs` (example: `configs/default.yml`).

### Docker run (recommended — Compose not required)

CI pushes to GitHub Container Registry on every `main` commit and `v*` tag:

[`ghcr.io/sthpratik/synapse`](https://github.com/sthpratik/synapse/pkgs/container/synapse)

You only need Docker. Pull the image and run a container:

```bash
docker pull ghcr.io/sthpratik/synapse:latest

mkdir -p configs data
docker run --rm -p 3000:3000 \
  -v "$(pwd)/configs:/configs" \
  -v "$(pwd)/data:/data" \
  ghcr.io/sthpratik/synapse:latest
```

Background:

```bash
docker run -d --name synapse -p 3000:3000 --restart unless-stopped \
  -v "$(pwd)/configs:/configs" \
  -v "$(pwd)/data:/data" \
  ghcr.io/sthpratik/synapse:latest
```

Map a different host port (`8080` → container `3000`):

```bash
docker run --rm -p 8080:3000 \
  -v "$(pwd)/configs:/configs" \
  -v "$(pwd)/data:/data" \
  ghcr.io/sthpratik/synapse:latest
```

Tags: `latest` (main), `sha-<commit>`, and semver when a `v*` tag is pushed (e.g. `1.2.0`).

Pin a version:

```bash
docker run --rm -p 3000:3000 \
  -v "$(pwd)/configs:/configs" \
  -v "$(pwd)/data:/data" \
  ghcr.io/sthpratik/synapse:1.2.0
```

### Optional: Docker Compose

Uses the same image (`ghcr.io/sthpratik/synapse:latest`). Host port defaults to `3000`; override with `PORT`.

```bash
docker compose pull && docker compose up -d   # published image
docker compose up --build                     # build from this repo
PORT=8080 docker compose up -d                # host :8080 → container :3000
```

| Volume | Purpose |
|--------|---------|
| `/configs` | Mounted YAML/JSON configs |
| `/data` | Run history, artifacts, share index |

Image includes Node 26, K6 (GitHub release binary for amd64/arm64), and Chromium (`PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium`).

## Environment

| Variable | Default | Meaning |
|----------|---------|---------|
| `PORT` | `3000` | HTTP port |
| `CONFIG_DIR` | `./configs` | Mounted config folder |
| `DATA_DIR` | `./data` | Run + report storage |
| `MAX_CONCURRENT_RUNS` | `2` | Parallel job cap (raise if needed; K6 + Puppeteer are heavy) |
| `REPORT_TTL_DAYS` | `30` | Auto-delete older runs (`0` disables) |
| `THEME` | `dark` | Synapse UI theme: `dark` or `light` (alias: `SYNAPSE_THEME`). Does not change k6 HTML reports. |
| `PUPPETEER_EXECUTABLE_PATH` | (Puppeteer bundled) | Chromium path in containers |

### UI theme

Default Synapse UI is **dark**. Override for runs/health/comparison pages:

```bash
# Env (Docker / Compose)
THEME=light docker compose up -d

# CLI when starting the server
node dist/server.js --theme light
THEME=light npm run server
```

`--theme` wins over `THEME` / `SYNAPSE_THEME`. Invalid values fall back to `dark`.

**k6 dashboard HTML** (`k6-dashboard-report.html`) is always the native **light** Grafana export. `THEME` does not restyle it.

## How a run works

Interactive diagrams (Archify): [How a run works](run-flow.md) · [Architecture](architecture-diagram.md) · [full-screen flow](diagrams/synapse-run-flow.html)

```text
API trigger → RunStore (queued) → JobQueue → SynapseRunner → artifacts + summary → succeeded|failed
```

1. Resolve config (mount name, upload, YAML body, or remote URL).
2. Snapshot config under `/data/runs/{id}/config.yml`.
3. Enqueue job; return `202 { id, status: "queued" }`.
4. Runner writes outputs to `/data/runs/{id}/output/`.
5. Summary + artifact list stored in `meta.json`.
6. UI and share links read that metadata.

### On-disk layout

```text
DATA_DIR/
  index.json
  runs/
    {runId}/
      meta.json
      config.yml
      output/          # K6 results, k6-dashboard-report.html, comparison CSVs, screenshots, …
```

### Reports in the UI

After a successful load test, the run page **Reports** section links to:

- **`k6-dashboard-report.html`** — k6 web dashboard export (charts / metrics). Open in an iframe or full page. See [k6 Web Dashboard](k6-dashboard.md).
- Comparison CSV/JSON reports when `--compare` / `?compare=true` was used.

Comparison-only jobs skip k6, so they will not include a dashboard HTML report.


## Config sources

| Source | How |
|--------|-----|
| Mounted folder | `GET /api/runs/trigger/:configName` or `?config=` / POST `{ "configName": "…" }` |
| Uploaded file | `POST /api/runs` multipart field `config` |
| YAML in JSON | `POST /api/runs` with `{ "yaml": "…" }` |
| Raw YAML body | `Content-Type: text/yaml` (or `text/plain`) |
| Synapse JSON object | JSON body that includes `baseUrl` |
| Remote URL | `?configUrl=` or POST `{ "configUrl": "https://…" }` |

Config names are basename-sanitized (no path escape outside `CONFIG_DIR`).

## Trigger API

All triggers return **`202`** with `{ "id": "<uuid>", "status": "queued" }`.

### Mounted config (cron / deploy)

```bash
curl -X GET "http://localhost:3000/api/runs/trigger/default.yml?compare=true"

curl -X GET "http://localhost:3000/api/runs/trigger?config=default.yml&compareOnly=true"
```

### Remote config URL

```bash
curl -X GET "http://localhost:3000/api/runs/trigger?configUrl=https://example.com/synapse.yml"
```

### POST uploaded file

```bash
curl -X POST "http://localhost:3000/api/runs?compare=true" \
  -F "config=@./synapse.yml"
```

### POST YAML in JSON

```bash
curl -X POST "http://localhost:3000/api/runs" \
  -H "Content-Type: application/json" \
  -d '{"yaml":"name: t\nbaseUrl: https://example.com\nexecution:\n  mode: construct\n  concurrent: 1\n  iterations: 1\n"}'
```

### POST mounted name

```bash
curl -X POST "http://localhost:3000/api/runs" \
  -H "Content-Type: application/json" \
  -d '{"configName":"default.yml","compare":true}'
```

### Run options

Pass as query params and/or JSON body. Truthy values: `true`, `1`, `yes`.

| Option | Maps to CLI |
|--------|-------------|
| `compare` | `--compare` |
| `compareOnly` | `--compare-only` |
| `saveScreenshots` | `--save-screenshots` |
| `dryRun` | `--dry-run` |
| `keepScript` | `--keep-script` |

### UI trigger buttons

Configs with `comparison.enabled` show **Trigger** (k6 load test + compare) and **Compare only** (`compareOnly=true`, skips k6). The API returns `202` immediately; runs appear as `queued` / `running`. Default `MAX_CONCURRENT_RUNS=2` so a second trigger can start while another is in flight (raise via env if needed).

## Reports, UI, and sharing

| Endpoint | Purpose |
|----------|---------|
| `GET /` | UI — run list + mounted configs |
| `GET /runs/:id` | UI — run detail, summary, artifacts |
| `GET /share/:token` | UI — shared read-only view |
| `GET /api/runs` | JSON run list |
| `GET /api/runs/:id` | JSON run metadata |
| `GET /api/runs/:id/report` | Summary + artifacts |
| `GET /api/runs/:id/files?path=…` | Download one artifact (relative path) |
| `POST /api/runs/:id/share` | Create/reuse share token → `{ shareToken, shareUrl }` |
| `GET /api/health` | `{ ok, queueDepth, running }` |
| `GET /api/configs` | List files in `CONFIG_DIR` |

Share links stay valid until the run is purged by retention.

## External cron

```cron
*/30 * * * * curl -fsS "http://synapse:3000/api/runs/trigger/prod.yml?compare=true"
```

## Deploy hook

After each deployment:

```bash
curl -fsS -X GET "$SYNAPSE_URL/api/runs/trigger/${CONFIG_NAME}?compare=true"
```

Poll status:

```bash
curl -s "$SYNAPSE_URL/api/runs/$RUN_ID"
```

## npm scripts

| Script | Purpose |
|--------|---------|
| `npm run build` | Compile TypeScript + copy views/static |
| `npm run server` | Start compiled service (`dist/server.js`) |
| `npm run server:dev` | Start with `tsx` (no separate build step) |

## Related docs

- [Config schema](config-schema.md)
- [Output files](output-files.md)
- [Architecture](architecture.md)
- [Deployment](deployment.md)
