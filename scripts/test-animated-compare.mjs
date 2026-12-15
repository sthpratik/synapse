/**
 * Manual smoke test for animated frame comparison.
 * Replace ASSET / hosts with your own reachable URLs before running.
 */
import { Comparator } from '../dist/comparison/index.js';

const ASSET = 'https://example.com/assets/animated.webp';
const enc = encodeURIComponent(ASSET);
const mk = (host, w = 160, h = 160) =>
  `https://${host}/resize?img=${enc}&w=${w}&h=${h}&scale=inside`;

const cases = [
  {
    name: 'animated — all frames (default)',
    u1: mk('cdn-v1.example.com'),
    u2: mk('cdn-v2.example.com')
  },
  {
    name: 'animated — first frame only',
    frameMode: 'first',
    u1: mk('cdn-v1.example.com'),
    u2: mk('cdn-v2.example.com')
  },
  {
    name: 'dim mismatch — should fail',
    frameMode: 'first',
    u1: mk('cdn-v1.example.com', 160, 160),
    u2: mk('cdn-v2.example.com', 200, 200)
  }
];

for (const t of cases) {
  console.log(`\n▶ ${t.name}`);
  console.log(`  ${t.u1}`);
  console.log(`  ${t.u2}`);
  const c = new Comparator({
    type: 'image',
    frameMode: t.frameMode,
    timeout: 300000,
    threshold: 0.1
  });
  const started = Date.now();
  const r = await c.compare(t.u1, t.u2);
  console.log(
    JSON.stringify(
      {
        ms: Date.now() - started,
        success: r.success,
        similarity: r.similarity,
        framesCompared: r.frameCount,
        pages: [r.frameCount1, r.frameCount2],
        dims: `${r.width1 ?? '?'}x${r.height1 ?? '?'} vs ${r.width2 ?? '?'}x${r.height2 ?? '?'}`,
        diffPixels: r.diffPixels,
        error: r.error,
        errorDetails: r.errorDetails
      },
      null,
      2
    )
  );
}
