export type UiTheme = 'dark' | 'light';

/** Resolve Synapse UI theme: CLI `--theme` wins, then THEME / SYNAPSE_THEME env, default dark.
 *  k6 HTML reports stay light (native export); they are not themed by this setting. */
export function resolveUiTheme(
  argv: string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env
): UiTheme {
  const fromArg = readFlag(argv, '--theme');
  const fromEnv = env.THEME || env.SYNAPSE_THEME;
  return normalizeTheme(fromArg ?? fromEnv) ?? 'dark';
}

function readFlag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  if (i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('-')) return argv[i + 1];
  const pref = `${name}=`;
  const paired = argv.find((a) => a.startsWith(pref));
  return paired ? paired.slice(pref.length) : undefined;
}

function normalizeTheme(raw: string | undefined): UiTheme | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase();
  if (v === 'dark' || v === 'light') return v;
  return undefined;
}
