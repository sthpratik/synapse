import { ConfigValidator } from '../src/validators/configValidator';
import { K6Generator } from '../src/generators/k6Generator';
import { applyBodyTemplate } from '../src/utils/bodyTemplate';
import { SynapseConfig } from '../src/types/config';

function config(overrides: Partial<SynapseConfig> = {}): SynapseConfig {
  return {
    name: 'body-params',
    baseUrl: 'https://rofu-kino-dev.cnvr.in/rofu/',
    execution: { mode: 'construct', concurrent: 1, iterations: 1 },
    bodyParameters: [
      { name: 'rwidth', type: 'integer', min: 300, max: 300 },
      { name: 'rheight', type: 'integer', min: 250, max: 250 }
    ],
    request: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"rwidth":{{rwidth}},"rheight":{{rheight}}}'
    },
    ...overrides
  };
}

describe('bodyParameters', () => {
  it('substitutes placeholders', () => {
    expect(applyBodyTemplate('{"rwidth":{{rwidth}}}', { rwidth: 728 })).toBe(
      '{"rwidth":728}'
    );
  });

  it('validates bodyParameters configs', async () => {
    await expect(new ConfigValidator().validate(config())).resolves.toBeUndefined();
  });

  it('allows construct with only bodyParameters', async () => {
    await expect(
      new ConfigValidator().validate(config({ parameters: undefined }))
    ).resolves.toBeUndefined();
  });

  it('rejects bodyParameters on GET', async () => {
    await expect(
      new ConfigValidator().validate(config({ request: { method: 'GET' } }))
    ).rejects.toThrow(/bodyParameters requires/);
  });

  it('embeds buildBody in k6 script', async () => {
    const script = await new K6Generator(config()).generateK6Script();
    expect(script).toContain('function buildBody');
    expect(script).toContain("{{rwidth}}");
    expect(script).toContain('http.post');
  });
});
