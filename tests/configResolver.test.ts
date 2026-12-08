import fs from 'fs';
import os from 'os';
import path from 'path';
import { ConfigResolver } from '../src/service/configResolver';

describe('ConfigResolver', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'synapse-cfg-'));

  beforeAll(() => {
    fs.writeFileSync(path.join(dir, 'ok.yml'), 'name: test\n');
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('loads mounted config by name', () => {
    const resolver = new ConfigResolver(dir);
    const resolved = resolver.fromMountedName('ok.yml');
    expect(resolved.name).toBe('ok.yml');
    expect(resolved.content).toContain('name: test');
  });

  it('sanitizes traversal to basename and rejects invalid names', () => {
    const resolver = new ConfigResolver(dir);
    // basename('../ok.yml') === 'ok.yml' — still confined to configDir
    expect(resolver.fromMountedName('../ok.yml').name).toBe('ok.yml');
    expect(() => resolver.fromMountedName('..')).toThrow(/Invalid config name/);
    expect(() => resolver.fromMountedName('missing.yml')).toThrow(/Config not found/);
  });

  it('lists mounted yaml/json', () => {
    const resolver = new ConfigResolver(dir);
    expect(resolver.listMounted()).toEqual(['ok.yml']);
  });
});
