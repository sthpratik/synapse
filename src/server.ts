#!/usr/bin/env node
import path from 'path';
import fs from 'fs';
import express from 'express';
import { ConfigResolver } from './service/configResolver';
import { JobQueue } from './service/jobQueue';
import { purgeExpiredRuns, startRetentionLoop } from './service/retention';
import { RunStore } from './service/runStore';
import { createApiRouter } from './routes/api';
import { createUiRouter } from './routes/ui';
import { artifactBadge, reportLabel } from './service/fileView';
import { resolveUiTheme } from './service/theme';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
const CONFIG_DIR = path.resolve(process.env.CONFIG_DIR || './configs');
const MAX_CONCURRENT_RUNS = Math.max(1, Number(process.env.MAX_CONCURRENT_RUNS || 2));
const REPORT_TTL_DAYS = Number(process.env.REPORT_TTL_DAYS || 30);
const THEME = resolveUiTheme();

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(CONFIG_DIR, { recursive: true });

const store = new RunStore(DATA_DIR);
const queue = new JobQueue(store, MAX_CONCURRENT_RUNS);
const configs = new ConfigResolver(CONFIG_DIR);

const removed = purgeExpiredRuns(store, REPORT_TTL_DAYS);
if (removed > 0) {
  console.log(`Purged ${removed} expired run(s)`);
}
startRetentionLoop(store, REPORT_TTL_DAYS);

const app = express();
const viewsDir = path.join(__dirname, 'views');

app.set('view engine', 'ejs');
app.set('views', viewsDir);
app.locals.artifactBadge = artifactBadge;
app.locals.reportLabel = reportLabel;
app.locals.theme = THEME;
app.locals.shortId = (id: string) => (id && id.length > 12 ? `${id.slice(0, 8)}…` : id);
app.locals.formatDuration = (start?: string | null, end?: string | null) => {
  if (!start || !end) return null;
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
};
app.use(express.json({ limit: '2mb' }));
app.use(express.text({ type: ['text/yaml', 'application/x-yaml', 'text/plain'], limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use('/static', express.static(path.join(__dirname, 'public')));
app.use((_req, res, next) => {
  res.locals.theme = THEME;
  next();
});

app.use('/api', createApiRouter(store, queue, configs));
app.use(createUiRouter(store, configs, queue));

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  if (res.headersSent) return;
  res.status(500).json({ error: err.message || 'Internal error' });
});

app.listen(PORT, () => {
  console.log(`Synapse service listening on :${PORT}`);
  console.log(`  DATA_DIR=${DATA_DIR}`);
  console.log(`  CONFIG_DIR=${CONFIG_DIR}`);
  console.log(`  MAX_CONCURRENT_RUNS=${MAX_CONCURRENT_RUNS}`);
  console.log(`  REPORT_TTL_DAYS=${REPORT_TTL_DAYS}`);
  console.log(`  THEME=${THEME}`);
});
