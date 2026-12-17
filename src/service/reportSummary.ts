import fs from 'fs';
import path from 'path';
import { RunSummary } from './types';

export function createRunSummary(outputDir: string): RunSummary {
  const artifacts = listFiles(outputDir);
  const csvReports = artifacts.filter((f) => f.endsWith('.csv'));
  const jsonReports = artifacts.filter((f) => f.endsWith('.json'));
  const htmlReports = artifacts.filter((f) => /\.html?$/i.test(f));
  const screenshots = artifacts.filter((f) =>
    /\.(png|jpe?g|webp|gif)$/i.test(f)
  );

  const summary: RunSummary = {
    totalArtifacts: artifacts.length,
    csvReports,
    jsonReports,
    htmlReports: [
      ...htmlReports.filter((f) => f.includes('k6-dashboard')),
      ...htmlReports.filter((f) => !f.includes('k6-dashboard'))
    ],
    screenshots
  };

  // Prefer detailed comparison CSV for stats (has width/height / Pixelmatch_*)
  const comparisonCsv =
    csvReports.find((f) => f.includes('detailed-comparison')) ||
    csvReports.find((f) => f.includes('comparison')) ||
    csvReports[0];
  // Surface detailed reports first in the UI Reports list
  summary.csvReports = [
    ...csvReports.filter((f) => f.includes('detailed-comparison')),
    ...csvReports.filter((f) => !f.includes('detailed-comparison'))
  ];
  if (comparisonCsv) {
    try {
      const content = fs.readFileSync(path.join(outputDir, comparisonCsv), 'utf8');
      const headerLine = content.split('\n')[0] || '';
      const headers = splitCsvLine(headerLine);
      const lines = content.trim().split('\n').slice(1).filter(Boolean);
      summary.comparisonRows = lines.length;
      const successIdx = headers.findIndex(
        (h) => h === 'Pixelmatch_Success' || h === 'Success'
      );
      if (successIdx >= 0) {
        let ok = 0;
        let fail = 0;
        for (const line of lines) {
          const cols = splitCsvLine(line);
          const v = (cols[successIdx] || '').toLowerCase();
          if (v === 'true') ok++;
          else fail++;
        }
        summary.successful = ok;
        summary.failed = fail;
      }
    } catch {
      // shortcut: summary stats optional when CSV is malformed
    }
  }

  return summary;
}

function listFiles(dir: string, prefix = ''): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(path.join(dir, entry.name), rel));
    else out.push(rel);
  }
  return out.sort();
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === ',' && !inQuotes) {
      result.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  result.push(current);
  return result;
}
