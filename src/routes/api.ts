import { Router, Request, Response } from 'express';
import multer from 'multer';
import { ConfigResolver } from '../service/configResolver';
import { JobQueue, parseRunOptions } from '../service/jobQueue';
import { RunStore } from '../service/runStore';
import { TriggerSource } from '../service/types';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

export function createApiRouter(
  store: RunStore,
  queue: JobQueue,
  configs: ConfigResolver
): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      queueDepth: queue.depth,
      running: queue.running
    });
  });

  router.get('/configs', (_req, res) => {
    res.json({ configs: configs.listMounted() });
  });

  router.get('/runs', (_req, res) => {
    res.json({ runs: store.list() });
  });

  // Trigger routes before /runs/:id
  router.get('/runs/trigger/:configName', async (req, res) => {
    try {
      const resolved = configs.fromMountedName(req.params.configName);
      const run = enqueueResolved(
        store,
        queue,
        resolved.content,
        resolved.name,
        'api-get',
        parseRunOptions(req.query as Record<string, unknown>)
      );
      res.status(202).json({ id: run.id, status: run.status });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  router.get('/runs/trigger', async (req, res) => {
    try {
      const options = parseRunOptions(req.query as Record<string, unknown>);
      let content: string;
      let name: string;
      let trigger: TriggerSource = 'api-get';

      if (typeof req.query.config === 'string' && req.query.config) {
        const resolved = configs.fromMountedName(req.query.config);
        content = resolved.content;
        name = resolved.name;
        trigger = 'config-mount';
      } else if (typeof req.query.configUrl === 'string' && req.query.configUrl) {
        const resolved = await configs.fromRemoteUrl(req.query.configUrl);
        content = resolved.content;
        name = resolved.name;
      } else {
        return res.status(400).json({
          error: 'Provide config name via /runs/trigger/:configName, ?config=, or ?configUrl='
        });
      }

      const run = enqueueResolved(store, queue, content, name, trigger, options);
      res.status(202).json({ id: run.id, status: run.status });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  router.post('/runs', upload.single('config'), async (req: Request, res: Response) => {
    try {
      const options = parseRunOptions({
        ...req.query,
        ...(typeof req.body === 'object' && req.body ? req.body : {})
      });

      let content: string | undefined;
      let name = 'uploaded.yml';
      let trigger: TriggerSource = 'api-post';

      if (req.file) {
        const resolved = configs.fromUpload(req.file.buffer, req.file.originalname);
        content = resolved.content;
        name = resolved.name;
      } else if (typeof req.body?.configName === 'string' && req.body.configName) {
        const resolved = configs.fromMountedName(req.body.configName);
        content = resolved.content;
        name = resolved.name;
        trigger = 'config-mount';
      } else if (typeof req.body?.configUrl === 'string' && req.body.configUrl) {
        const resolved = await configs.fromRemoteUrl(req.body.configUrl);
        content = resolved.content;
        name = resolved.name;
      } else if (typeof req.body?.yaml === 'string') {
        const resolved = configs.fromContent(req.body.yaml, req.body.name || 'body.yml');
        content = resolved.content;
        name = resolved.name;
      } else if (typeof req.body === 'string' && req.body.trim()) {
        const resolved = configs.fromContent(req.body);
        content = resolved.content;
      } else if (
        req.is('application/json') &&
        req.body &&
        typeof req.body === 'object' &&
        typeof req.body.baseUrl === 'string'
      ) {
        content = JSON.stringify(req.body, null, 2);
        name = 'uploaded.json';
      }

      if (!content) {
        return res.status(400).json({
          error:
            'Provide multipart file "config", body.yaml, body.configName, body.configUrl, or raw YAML'
        });
      }

      const run = enqueueResolved(store, queue, content, name, trigger, options);
      res.status(202).json({ id: run.id, status: run.status });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  router.get('/runs/:id', (req, res) => {
    const run = store.get(req.params.id);
    if (!run) return res.status(404).json({ error: 'Run not found' });
    res.json(run);
  });

  router.get('/runs/:id/report', (req, res) => {
    const run = store.get(req.params.id);
    if (!run) return res.status(404).json({ error: 'Run not found' });
    res.json({
      id: run.id,
      status: run.status,
      summary: run.summary,
      artifacts: run.artifacts,
      error: run.error
    });
  });

  router.get('/runs/:id/config', (req, res) => {
    const run = store.get(req.params.id);
    if (!run) return res.status(404).json({ error: 'Run not found' });
    const yaml = store.readConfig(req.params.id);
    if (yaml == null) return res.status(404).json({ error: 'Config not found' });
    res.type('text/yaml').send(yaml);
  });

  router.get('/runs/:id/files', (req, res) => {
    const relative = typeof req.query.path === 'string' ? req.query.path : '';
    if (!relative) return res.status(400).json({ error: 'Query path is required' });
    const full = store.resolveArtifact(req.params.id, relative);
    if (!full) return res.status(404).json({ error: 'File not found' });
    const download = req.query.download === '1' || req.query.download === 'true';
    const ext = relative.split('.').pop()?.toLowerCase();
    const type =
      ext === 'csv'
        ? 'text/csv; charset=utf-8'
        : ext === 'json'
          ? 'application/json; charset=utf-8'
          : ext === 'html' || ext === 'htm'
            ? 'text/html; charset=utf-8'
            : ext === 'log' || ext === 'txt'
              ? 'text/plain; charset=utf-8'
              : ext === 'yml' || ext === 'yaml'
                ? 'text/yaml; charset=utf-8'
                : undefined;
    if (type) res.type(type);
    res.setHeader(
      'Content-Disposition',
      `${download ? 'attachment' : 'inline'}; filename="${relative.split('/').pop()}"`
    );
    res.sendFile(full);
  });

  router.post('/runs/:id/share', (req, res) => {
    const run = store.get(req.params.id);
    if (!run) return res.status(404).json({ error: 'Run not found' });
    const shared = store.ensureShareToken(req.params.id);
    const base = `${req.protocol}://${req.get('host')}`;
    res.json({
      shareToken: shared.shareToken,
      shareUrl: `${base}/share/${shared.shareToken}`
    });
  });

  return router;
}

function enqueueResolved(
  store: RunStore,
  queue: JobQueue,
  content: string,
  configName: string,
  trigger: TriggerSource,
  options: ReturnType<typeof parseRunOptions>
) {
  const run = store.create({
    trigger,
    configName,
    configContent: content,
    options
  });
  queue.enqueue(run.id);
  return run;
}
