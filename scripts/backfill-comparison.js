const fs = require('fs');
const path = require('path');

const runId = process.argv[2];
if (!runId) {
  console.error('Usage: node backfill-comparison.js <runId>');
  process.exit(1);
}

const outputDir = `/data/runs/${runId}/output`;
const metaPath = `/data/runs/${runId}/meta.json`;
const logContent = fs.readFileSync(path.join(outputDir, 'k6.log'), 'utf8');
const comparisonResults = [];

for (const line of logContent.split('\n')) {
  if (!line.includes('\\"type\\":\\"comparison\\"') && !line.includes('"type":"comparison"')) continue;
  try {
    let jsonStr = null;
    const plainStart = line.indexOf('{"type":"comparison"');
    if (plainStart !== -1) jsonStr = line.substring(plainStart);
    else {
      const msgMatch = line.match(/msg="(\{.*\})"/);
      if (msgMatch?.[1]) jsonStr = msgMatch[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
    if (!jsonStr) continue;
    const data = JSON.parse(jsonStr);
    if (data?.type === 'comparison') comparisonResults.push(data);
  } catch {
    // skip
  }
}

console.log('parsed', comparisonResults.length);
if (!comparisonResults.length) process.exit(1);

const timestamp = new Date().toISOString().replace(/[:.]/g, '-').split('T')[0];
const csvHeaders =
  'Iteration,URL1,URL2,ResponseTime(ms),URL1_Status,URL2_Status,URL1_Size,URL2_Size,SizeMatch,Similarity%,Timestamp\n';
const csvRows = comparisonResults
  .map(
    (r) =>
      `${r.iteration},"${r.url1}","${r.url2}",${r.responseTime},${r.url1Status},${r.url2Status},${r.url1Size},${r.url2Size},${r.sizeMatch},${r.similarity},${r.timestamp}`
  )
  .join('\n');
const csvName = `basic-comparison-${timestamp}.csv`;

fs.writeFileSync(path.join(outputDir, 'comparison-results.json'), JSON.stringify(comparisonResults, null, 2));
fs.writeFileSync(path.join(outputDir, csvName), csvHeaders + csvRows);

function walk(dir, prefix = '') {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(path.join(dir, e.name), rel));
    else out.push(rel);
  }
  return out.sort();
}

const artifacts = walk(outputDir);
const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
meta.artifacts = artifacts;
meta.summary = {
  totalArtifacts: artifacts.length,
  csvReports: artifacts.filter((f) => f.endsWith('.csv')),
  jsonReports: artifacts.filter((f) => f.endsWith('.json')),
  htmlReports: artifacts.filter((f) => /\.html?$/i.test(f)),
  screenshots: artifacts.filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f)),
  comparisonRows: comparisonResults.length,
  successful: comparisonResults.filter((r) => r.url1Status === 200 && r.url2Status === 200).length,
  failed: comparisonResults.filter((r) => !(r.url1Status === 200 && r.url2Status === 200)).length
};
fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
console.log(JSON.stringify({ artifacts, summary: meta.summary }, null, 2));
