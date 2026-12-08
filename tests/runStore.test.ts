import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunStore } from '../src/service/runStore';
import { purgeExpiredRuns } from '../src/service/retention';

describe('RunStore', () => {
  let dataDir: string;
  let store: RunStore;

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'synapse-data-'));
    store = new RunStore(dataDir);
  });

  afterEach(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('creates, lists, shares, and deletes runs', () => {
    const run = store.create({
      trigger: 'api-post',
      configName: 't.yml',
      configContent: 'name: t\n',
      options: { compare: true }
    });
    expect(store.get(run.id)?.status).toBe('queued');
    expect(store.list()).toHaveLength(1);

    const shared = store.ensureShareToken(run.id);
    expect(shared.shareToken).toBeTruthy();
    expect(store.findByShareToken(shared.shareToken!).id).toBe(run.id);

    store.deleteRun(run.id);
    expect(store.list()).toHaveLength(0);
  });

  it('purges expired runs', () => {
    const run = store.create({
      trigger: 'api-get',
      configName: 'old.yml',
      configContent: 'name: old\n',
      options: {}
    });
    const metaPath = path.join(store.runDir(run.id), 'meta.json');
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    meta.createdAt = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString();
    fs.writeFileSync(metaPath, JSON.stringify(meta));

    const removed = purgeExpiredRuns(store, 30);
    expect(removed).toBe(1);
    expect(store.get(run.id)).toBeNull();
  });
});
