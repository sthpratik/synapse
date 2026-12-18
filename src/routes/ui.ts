import { Router } from 'express';
import { ConfigResolver } from '../service/configResolver';
import { buildFileView } from '../service/fileView';
import { JobQueue } from '../service/jobQueue';
import { RunStore } from '../service/runStore';

export function createUiRouter(store: RunStore, configs: ConfigResolver, queue: JobQueue): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.render('runs', {
      title: 'Synapse Runs',
      runs: store.list(),
      configs: configs.listMountedInfo()
    });
  });

  router.get('/health', (_req, res) => {
    res.render('health', {
      title: 'Health',
      ok: true,
      queueDepth: queue.depth,
      running: queue.running,
      maxConcurrent: Number(process.env.MAX_CONCURRENT_RUNS || 2),
      reportTtlDays: Number(process.env.REPORT_TTL_DAYS || 30)
    });
  });

  router.get('/configs', (_req, res) => {
    res.render('configs', {
      title: 'Configs',
      configs: configs.listMountedInfo()
    });
  });

  router.get('/runs/:id', (req, res) => {
    const run = store.get(req.params.id);
    if (!run) return res.status(404).render('error', { title: 'Not found', message: 'Run not found' });
    res.render('run-detail', {
      title: `Run ${run.id}`,
      run,
      configYaml: store.readConfig(run.id),
      shareUrl: run.shareToken ? `/share/${run.shareToken}` : null
    });
  });

  router.get('/runs/:id/view', (req, res) => {
    const run = store.get(req.params.id);
    if (!run) return res.status(404).render('error', { title: 'Not found', message: 'Run not found' });
    const relative = typeof req.query.path === 'string' ? req.query.path : '';
    if (!relative) {
      return res.status(400).render('error', { title: 'Missing path', message: 'Query path is required' });
    }
    const full = store.resolveArtifact(run.id, relative);
    if (!full) return res.status(404).render('error', { title: 'Not found', message: 'File not found' });
    const file = buildFileView(full, relative, run.id);
    res.render('file-view', {
      title: relative,
      run,
      file,
      shared: false
    });
  });

  router.get('/share/:token', (req, res) => {
    const run = store.findByShareToken(req.params.token);
    if (!run) return res.status(404).render('error', { title: 'Not found', message: 'Share link not found' });
    res.render('run-detail', {
      title: `Shared run ${run.id}`,
      run,
      configYaml: store.readConfig(run.id),
      shareUrl: `/share/${req.params.token}`,
      shared: true
    });
  });

  router.get('/share/:token/view', (req, res) => {
    const run = store.findByShareToken(req.params.token);
    if (!run) return res.status(404).render('error', { title: 'Not found', message: 'Share link not found' });
    const relative = typeof req.query.path === 'string' ? req.query.path : '';
    if (!relative) {
      return res.status(400).render('error', { title: 'Missing path', message: 'Query path is required' });
    }
    const full = store.resolveArtifact(run.id, relative);
    if (!full) return res.status(404).render('error', { title: 'Not found', message: 'File not found' });
    const file = buildFileView(full, relative, run.id);
    res.render('file-view', {
      title: relative,
      run,
      file,
      shared: true,
      shareToken: req.params.token
    });
  });

  // Config-only page (bookmarkable)
  router.get('/runs/:id/config', (req, res) => {
    const run = store.get(req.params.id);
    if (!run) return res.status(404).render('error', { title: 'Not found', message: 'Run not found' });
    const configYaml = store.readConfig(run.id);
    if (configYaml == null) {
      return res.status(404).render('error', { title: 'Not found', message: 'Config snapshot not found' });
    }
    res.render('config-view', { title: `Config · ${run.configName}`, run, configYaml });
  });

  return router;
}
