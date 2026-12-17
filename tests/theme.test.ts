import { resolveUiTheme } from '../src/service/theme';

describe('resolveUiTheme', () => {
  it('defaults to dark (Synapse UI; k6 HTML report stays light separately)', () => {
    expect(resolveUiTheme([], {})).toBe('dark');
  });

  it('reads THEME env', () => {
    expect(resolveUiTheme([], { THEME: 'light' })).toBe('light');
  });

  it('prefers --theme over env', () => {
    expect(resolveUiTheme(['--theme', 'dark'], { THEME: 'light' })).toBe('dark');
    expect(resolveUiTheme(['--theme=light'], { THEME: 'dark' })).toBe('light');
  });

  it('ignores invalid values', () => {
    expect(resolveUiTheme(['--theme', 'neon'], { THEME: 'weird' })).toBe('dark');
  });
});
