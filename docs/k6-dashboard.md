# k6 Web Dashboard

Synapse uses k6’s [built-in web dashboard](https://grafana.com/docs/k6/latest/results-output/web-dashboard/) for load-test visualization.

## What Synapse generates

Every load test (`synapse run` / `synapse test`, and service runs) exports:

| Artifact | Location | Purpose |
|----------|----------|---------|
| **`k6-dashboard-report.html`** | Output directory (or run `output/`) | Self-contained HTML report with charts and metrics |

You can:

- Open the file locally in a browser
- View it in the **Synapse HTTP UI** under **Reports** (iframe + “Open full page”)
- Download it from the run’s artifacts list

## Live dashboard (CLI)

To watch metrics in real time while the test runs:

```bash
synapse run --config test.yml --dashboard
# → http://127.0.0.1:5665

synapse test --url "https://api.example.com" --concurrent 5 --requests 50 --dashboard
```

`--dashboard` sets `K6_WEB_DASHBOARD_OPEN=true` and binds the live UI on port **5665** (override with env vars below).

Without `--dashboard`, Synapse still exports the HTML report but sets the dashboard HTTP port to **`-1`** so the process exits cleanly (required for CI and the Synapse service).

## Environment variables

Synapse sets these for every k6 invocation (you can override via the environment):

| Variable | Synapse default | Meaning |
|----------|-----------------|---------|
| `K6_WEB_DASHBOARD` | `true` | Enable dashboard / export |
| `K6_WEB_DASHBOARD_EXPORT` | `{outputDir}/k6-dashboard-report.html` | HTML report path |
| `K6_WEB_DASHBOARD_PORT` | `-1` (or `5665` with `--dashboard`) | Live UI port; `-1` disables HTTP server |
| `K6_WEB_DASHBOARD_PERIOD` | `1s` | Aggregation period for charts |
| `K6_WEB_DASHBOARD_OPEN` | `true` only with `--dashboard` | Open the default browser |
| `K6_WEB_DASHBOARD_HOST` | k6 default (`localhost`) | Bind host for live UI |

Example override:

```bash
K6_WEB_DASHBOARD_PERIOD=5s synapse run --config test.yml --dashboard
```

## Viewing in the Synapse service

1. Trigger a load test (not `--compare-only` — that skips k6).
2. Open the run page → **Reports** → **k6 dashboard (k6-dashboard-report.html)**.
3. Or open the artifact under **Artifacts** → View.

Comparison-only runs do not produce a k6 dashboard report.

### Theme

k6’s exported HTML is always **light** (Grafana’s native look). Synapse’s `THEME` / `--theme` only affects Synapse UI pages (runs, comparison cards, etc.), not this file.

## Charts and short tests

k6 only includes graphs in the HTML report when the test duration is greater than about **three times** `K6_WEB_DASHBOARD_PERIOD`. Synapse defaults the period to `1s` so brief runs are more likely to get charts. Very short smoke tests may still show limited graphs — increase iterations/duration or lower the period further if needed.

## Related

- [Output Files](output-files.md) — all report artifacts
- [CLI Reference](cli-reference.md) — `--dashboard` flag
- [K6 Options](k6-options.md) — thresholds, scenarios, VUs
- [HTTP / Docker Service](service.md) — browsing run reports in the UI
