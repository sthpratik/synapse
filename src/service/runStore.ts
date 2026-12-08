import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { CreateRunInput, RunMeta, RunStatus, RunSummary } from './types';

interface IndexFile {
  runs: Array<{ id: string; createdAt: string; shareToken?: string }>;
}

export class RunStore {
  private readonly runsDir: string;
  private readonly indexPath: string;

  constructor(private readonly dataDir: string) {
    this.runsDir = path.join(dataDir, 'runs');
    this.indexPath = path.join(dataDir, 'index.json');
    fs.mkdirSync(this.runsDir, { recursive: true });
    if (!fs.existsSync(this.indexPath)) {
      this.writeIndex({ runs: [] });
    }
  }

  create(input: CreateRunInput): RunMeta {
    const id = crypto.randomUUID();
    const meta: RunMeta = {
      id,
      status: 'queued',
      trigger: input.trigger,
      configName: input.configName,
      createdAt: new Date().toISOString(),
      options: input.options,
      artifacts: []
    };

    const runDir = this.runDir(id);
    fs.mkdirSync(path.join(runDir, 'output'), { recursive: true });
    fs.writeFileSync(path.join(runDir, 'config.yml'), input.configContent);
    this.writeMeta(meta);

    const index = this.readIndex();
    index.runs.unshift({ id, createdAt: meta.createdAt });
    this.writeIndex(index);
    return meta;
  }

  get(id: string): RunMeta | null {
    const metaPath = path.join(this.runDir(id), 'meta.json');
    if (!fs.existsSync(metaPath)) return null;
    return JSON.parse(fs.readFileSync(metaPath, 'utf8')) as RunMeta;
  }

  list(): RunMeta[] {
    const index = this.readIndex();
    return index.runs
      .map((r) => this.get(r.id))
      .filter((m): m is RunMeta => Boolean(m));
  }

  updateStatus(id: string, status: RunStatus, patch: Partial<RunMeta> = {}): RunMeta {
    const meta = this.require(id);
    Object.assign(meta, patch, { status });
    this.writeMeta(meta);
    return meta;
  }

  setResult(
    id: string,
    status: 'succeeded' | 'failed',
    artifacts: string[],
    summary?: RunSummary,
    error?: string
  ): RunMeta {
    return this.updateStatus(id, status, {
      finishedAt: new Date().toISOString(),
      artifacts,
      summary,
      error
    });
  }

  ensureShareToken(id: string): RunMeta {
    const meta = this.require(id);
    if (!meta.shareToken) {
      meta.shareToken = crypto.randomBytes(16).toString('hex');
      this.writeMeta(meta);
      const index = this.readIndex();
      const row = index.runs.find((r) => r.id === id);
      if (row) row.shareToken = meta.shareToken;
      this.writeIndex(index);
    }
    return meta;
  }

  findByShareToken(token: string): RunMeta | null {
    const index = this.readIndex();
    const hit = index.runs.find((r) => r.shareToken === token);
    if (hit) return this.get(hit.id);
    // fallback scan if index missing token
    for (const row of index.runs) {
      const meta = this.get(row.id);
      if (meta?.shareToken === token) return meta;
    }
    return null;
  }

  runDir(id: string): string {
    return path.join(this.runsDir, id);
  }

  configPath(id: string): string {
    return path.join(this.runDir(id), 'config.yml');
  }

  readConfig(id: string): string | null {
    const p = this.configPath(id);
    if (!fs.existsSync(p)) return null;
    return fs.readFileSync(p, 'utf8');
  }

  outputDir(id: string): string {
    return path.join(this.runDir(id), 'output');
  }

  resolveArtifact(id: string, relativePath: string): string | null {
    const base = path.resolve(this.outputDir(id));
    const full = path.resolve(base, relativePath);
    if (!full.startsWith(base + path.sep) && full !== base) return null;
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return null;
    return full;
  }

  deleteRun(id: string): void {
    const dir = this.runDir(id);
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    const index = this.readIndex();
    index.runs = index.runs.filter((r) => r.id !== id);
    this.writeIndex(index);
  }

  private require(id: string): RunMeta {
    const meta = this.get(id);
    if (!meta) throw new Error(`Run not found: ${id}`);
    return meta;
  }

  private writeMeta(meta: RunMeta): void {
    fs.writeFileSync(
      path.join(this.runDir(meta.id), 'meta.json'),
      JSON.stringify(meta, null, 2)
    );
  }

  private readIndex(): IndexFile {
    try {
      return JSON.parse(fs.readFileSync(this.indexPath, 'utf8')) as IndexFile;
    } catch {
      return { runs: [] };
    }
  }

  private writeIndex(index: IndexFile): void {
    fs.writeFileSync(this.indexPath, JSON.stringify(index, null, 2));
  }
}
