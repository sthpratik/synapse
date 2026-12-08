import { Router } from 'express';
import { ConfigResolver } from '../service/configResolver';
import { RunStore } from '../service/runStore';

export function createUiRouter(store: RunStore, configs: ConfigResolver): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.render('runs', {
      title: 'Synapse Runs',
      runs: store.list(),
      configs: configs.listMounted()
    });
  });

  router.get('/runs/:id', (req, res) => {
    const run = store.get(req.params.id);
    if (!run) return res.status(404).render('error', { title: 'Not found', message: 'Run not found' });
    res.render('run-detail', {
      title: `Run ${run.id}`,
      run,
      shareUrl: run.shareToken ? `/share/${run.shareToken}` : null
    });
  });

  router.get('/share/:token', (req, res) => {
    const run = store.findByShareToken(req.params.token);
    if (!run) return res.status(404).render('error', { title: 'Not found', message: 'Share link not found' });
    res.render('run-detail', {
      title: `Shared run ${run.id}`,
      run,
      shareUrl: `/share/${req.params.token}`,
      shared: true
    });
  });

  return router;
}
