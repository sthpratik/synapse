# How a Synapse run works

Step-by-step flow inside the app when you trigger a load/comparison job.

<iframe
  src="diagrams/synapse-run-flow.html"
  title="Synapse run flow"
  style="width:100%;height:78vh;min-height:640px;border:1px solid #e5e7eb;border-radius:8px;background:#0b1220;"
  loading="lazy"
></iframe>

[Open full-screen flow](diagrams/synapse-run-flow.html ':ignore') · [Component architecture](architecture-diagram.md)

Use the viewer’s **trace** / guided views to walk the happy path.

---

## Walkthrough

### 1. Trigger (client → Express)

Something outside the container calls the HTTP API:

- Cron / deploy hook: `GET /api/runs/trigger/:configName`
- Upload or YAML body: `POST /api/runs`
- Browser: same APIs, or the UI pages

Express accepts the request and returns **`202 { id, status: "queued" }`** right away so callers are not blocked on K6/Puppeteer.

### 2. Resolve config

`ConfigResolver` picks one source:

| Source | Example |
|--------|---------|
| Mounted file | `CONFIG_DIR/default.yml` via path or `configName` |
| Upload | multipart field `config` |
| Body | JSON `{ "yaml": "…" }` or raw YAML |
| Remote | `?configUrl=` / `{ "configUrl": "…" }` |

Invalid names or missing mounts fail with `400` before a run is created.

### 3. Create run + enqueue

`RunStore` creates `/data/runs/{id}/` with:

- `config.yml` — snapshot of what will run  
- `meta.json` — `queued`, options, timestamps  
- `output/` — empty until the job finishes  

`JobQueue` then picks up `runId` when under `MAX_CONCURRENT_RUNS` and sets status to **`running`**.

### 4. Execute (`SynapseRunner`)

The same engine as the CLI:

1. Validate config  
2. Generate / run **K6** (unless `--compare-only` / `compareOnly`)  
3. Optional **comparison** (image / text / screenshot / visual-text) via Puppeteer/Chromium  
4. Write artifacts into `output/` (CSV, JSON, screenshots, …)

### 5. Summarize + persist

`createRunSummary()` scans artifacts. `RunStore` updates `meta.json` to **`succeeded`** or **`failed`** (with `error`), plus artifact list and summary counts.

### 6. View / share

- UI: `/` list, `/runs/:id` detail  
- API: `GET /api/runs/:id`, `…/report`, `…/files?path=`  
- Share: `POST /api/runs/:id/share` → `/share/:token`  

Retention later deletes runs older than `REPORT_TTL_DAYS`.

---

## Status lifecycle

```text
queued → running → succeeded
                 ↘ failed
```

| Status | Meaning |
|--------|---------|
| `queued` | Accepted; waiting for a free queue slot |
| `running` | `SynapseRunner` is active |
| `succeeded` | Artifacts + summary written |
| `failed` | Error recorded; partial artifacts may still exist |

---

## What maps to code

| Step | Code |
|------|------|
| HTTP entry | `src/server.ts`, `src/routes/api.ts`, `src/routes/ui.ts` |
| Config resolve | `src/service/configResolver.ts` |
| Queue | `src/service/jobQueue.ts` |
| Runner | `src/runner.ts` |
| Summary | `src/service/reportSummary.ts` |
| Persistence | `src/service/runStore.ts` |

Spec for regenerating the diagram: [`archify-src/synapse-run-flow.workflow.json`](archify-src/synapse-run-flow.workflow.json)
