import { Comparator } from '../dist/comparison/index.js';

const ASSET = 'https://v2.example.com/largewebptest/animwebp6.webp';
const enc = encodeURIComponent(ASSET);
const mk = (host, w = 160, h = 160) =>
  `https://${host}/?img=${enc}&w=${w}&h=${h}&scale=inside`;

const cases = [
  {
    name: 'animwebp6 160×160 — first frame only (dev vs stage)',
    frameMode: 'first',
    maxFrames: 1,
    u1: mk('ais-dev.cnvr.in'),
    u2: mk('ais-stage.cnvr.in')
  },
  {
    name: 'animwebp6 160×160 — 20 frames (dev vs stage)',
    frameMode: 'all',
    maxFrames: 20,
    u1: mk('ais-dev.cnvr.in'),
    u2: mk('ais-stage.cnvr.in')
  },
  {
    name: 'animwebp6 dim mismatch — should fail',
    frameMode: 'first',
    maxFrames: 1,
    u1: mk('ais-dev.cnvr.in', 160, 160),
    u2: mk('ais-stage.cnvr.in', 200, 200)
  }
];

for (const t of cases) {
  console.log(`\n▶ ${t.name}`);
  console.log(`  ${t.u1}`);
  console.log(`  ${t.u2}`);
  const c = new Comparator({
    type: 'image',
    frameMode: t.frameMode,
    maxFrames: t.maxFrames,
    timeout: 120000,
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
