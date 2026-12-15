import fs from 'fs';
import path from 'path';
import YAML from 'yaml';

export interface ResolvedConfig {
  name: string;
  content: string;
  source: 'mount' | 'upload' | 'body' | 'url';
}

export interface MountedConfigInfo {
  name: string;
  comparisonEnabled: boolean;
}

export class ConfigResolver {
  constructor(private readonly configDir: string) {}

  fromMountedName(name: string): ResolvedConfig {
    const safe = sanitizeConfigName(name);
    const full = path.resolve(this.configDir, safe);
    if (!full.startsWith(path.resolve(this.configDir) + path.sep) && full !== path.resolve(this.configDir)) {
      throw new Error('Invalid config path');
    }
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      throw new Error(`Config not found in mount: ${safe}`);
    }
    return {
      name: path.basename(full),
      content: fs.readFileSync(full, 'utf8'),
      source: 'mount'
    };
  }

  fromContent(content: string, name = 'uploaded.yml'): ResolvedConfig {
    if (!content?.trim()) throw new Error('Config content is empty');
    return {
      name: sanitizeConfigName(name),
      content,
      source: 'body'
    };
  }

  fromUpload(buffer: Buffer, originalName?: string): ResolvedConfig {
    return this.fromContent(
      buffer.toString('utf8'),
      originalName || 'uploaded.yml'
    );
  }

  async fromRemoteUrl(url: string): Promise<ResolvedConfig> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('Invalid config URL');
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('Config URL must be http(s)');
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to fetch config URL: ${res.status}`);
    const content = await res.text();
    const name = path.basename(parsed.pathname) || 'remote.yml';
    return { name: sanitizeConfigName(name), content, source: 'url' };
  }

  listMounted(): string[] {
    return this.listMountedInfo().map((c) => c.name);
  }

  listMountedInfo(): MountedConfigInfo[] {
    if (!fs.existsSync(this.configDir)) return [];
    return fs
      .readdirSync(this.configDir)
      .filter((f) => /\.(ya?ml|json)$/i.test(f))
      .sort()
      .map((name) => ({
        name,
        comparisonEnabled: this.comparisonEnabledInFile(path.join(this.configDir, name))
      }));
  }

  private comparisonEnabledInFile(fullPath: string): boolean {
    try {
      const raw = fs.readFileSync(fullPath, 'utf8');
      const doc = /\.json$/i.test(fullPath) ? JSON.parse(raw) : YAML.parse(raw);
      return Boolean(doc?.comparison?.enabled);
    } catch {
      return false;
    }
  }
}

function sanitizeConfigName(name: string): string {
  const base = path.basename(name.replace(/\\/g, '/'));
  if (!base || base === '.' || base === '..') {
    throw new Error('Invalid config name');
  }
  if (!/^[\w.-]+$/.test(base)) {
    throw new Error('Config name contains invalid characters');
  }
  return base;
}
