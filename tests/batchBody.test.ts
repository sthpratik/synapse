import fs from 'fs';
import os from 'os';
import path from 'path';
import { ConfigValidator } from '../src/validators/configValidator';
import { K6Generator } from '../src/generators/k6Generator';
import { SynapseConfig } from '../src/types/config';

describe('batch bodyColumn', () => {
  let dir: string;
  let csvPath: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'synapse-rofu-'));
    csvPath = path.join(dir, 'bodies.csv');
    fs.writeFileSync(
      csvPath,
      'body\n' + JSON.stringify({ rwidth: 300, rheight: 250 }) + '\n'
    );
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function config(): SynapseConfig {
    return {
      name: 'rofu-test',
      baseUrl: 'https://ais-dev.cnvr.in/rofu/',
      execution: { mode: 'batch', concurrent: 1, iterations: 1 },
      batch: { file: csvPath, bodyColumn: 'body' },
      request: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      },
      comparison: {
        enabled: true,
        type: 'image',
        baseUrl2: 'https://ais-stage.cnvr.in/rofu/'
      }
    };
  }

  it('validates bodyColumn configs', async () => {
    await expect(new ConfigValidator().validate(config())).resolves.toBeUndefined();
  });

  it('rejects bodyColumn without POST', async () => {
    const c = config();
    c.request = { method: 'GET' };
    await expect(new ConfigValidator().validate(c)).rejects.toThrow(/bodyColumn requires/);
  });

  it('embeds per-row bodies in k6 script', async () => {
    const script = await new K6Generator(config()).generateK6Script();
    expect(script).toContain('getRandomRequest');
    expect(script).toMatch(/rwidth\\?":\s*300|\\"rwidth\\":300/);
    expect(script).toContain('http.post');
  });
});
