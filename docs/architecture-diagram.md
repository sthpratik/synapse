# Architecture Diagram

Interactive Archify diagram of the Synapse HTTP service — triggers, job queue, runner engines, and report storage.

For the step-by-step **in-app run flow**, see [How a run works](run-flow.md).

<iframe
  src="diagrams/synapse-service-architecture.html"
  title="Synapse HTTP Service architecture"
  style="width:100%;height:78vh;min-height:640px;border:1px solid #e5e7eb;border-radius:8px;background:#0b1220;"
  loading="lazy"
></iframe>

[Open full-screen diagram](diagrams/synapse-service-architecture.html ':ignore')

## How to read it

1. **Triggers** — external cron/deploy callers and the browser hit the Express API/UI.
2. **Config** — `ConfigResolver` loads YAML from `/configs`, upload, body, or a remote URL.
3. **Queue** — `JobQueue` enqueues a `runId` and runs under `MAX_CONCURRENT_RUNS`.
4. **Execution** — `SynapseRunner` drives K6 and Chromium against target APIs.
5. **Persistence** — `RunStore` writes `meta.json` and artifacts under `/data`; the UI and share links read that registry.

Source specification (for regenerating): [`archify-src/synapse-service.architecture.json`](archify-src/synapse-service.architecture.json)

Related: [HTTP / Docker Service](service.md) · [Architecture notes](architecture.md)
