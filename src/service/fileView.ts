import fs from 'fs';
import path from 'path';

export type FileViewKind = 'csv' | 'json' | 'yaml' | 'text' | 'image' | 'html' | 'binary';

export interface ComparisonRowView {
  iteration: string | number;
  url1: string;
  url2: string;
  responseTime?: string | number;
  url1Status?: string | number;
  url2Status?: string | number;
  url1Size?: string | number;
  url2Size?: string | number;
  sizeMatch?: boolean | string;
  /** Prefer pixelmatch similarity when detailedComparison is present */
  similarity?: number;
  width1?: number;
  height1?: number;
  width2?: number;
  height2?: number;
  diffPixels?: number;
  frameCount?: number;
  frameCount1?: number;
  frameCount2?: number;
  detailedSuccess?: boolean;
  error?: string;
  timestamp?: string;
}

export interface FileViewModel {
  path: string;
  kind: FileViewKind;
  text?: string;
  jsonPretty?: string;
  json?: unknown;
  comparisonRows?: ComparisonRowView[];
  csv?: { headers: string[]; rows: string[][] };
  imageUrl?: string;
  htmlUrl?: string;
  downloadUrl: string;
}

export function classifyArtifact(relativePath: string): FileViewKind {
  const ext = path.extname(relativePath).toLowerCase();
  if (ext === '.csv') return 'csv';
  if (ext === '.json') return 'json';
  if (ext === '.yml' || ext === '.yaml') return 'yaml';
  if (ext === '.html' || ext === '.htm') return 'html';
  if (/\.(png|jpe?g|webp|gif)$/i.test(ext)) return 'image';
  if (/\.(log|txt|js|md)$/i.test(ext)) return 'text';
  return 'binary';
}

export function artifactBadge(relativePath: string): string {
  const kind = classifyArtifact(relativePath);
  if (kind === 'csv') return 'CSV';
  if (kind === 'json') return 'JSON';
  if (kind === 'yaml') return 'YAML';
  if (kind === 'html') return 'HTML';
  if (kind === 'image') return 'Image';
  if (kind === 'text') return path.extname(relativePath).slice(1).toUpperCase() || 'Text';
  return 'File';
}

export function reportLabel(relativePath: string): string {
  const base = path.basename(relativePath);
  if (base.startsWith('k6-dashboard') || base === 'k6-dashboard-report.html') {
    return `k6 dashboard (${base})`;
  }
  if (base.startsWith('detailed-comparison')) return `Detailed report (${base})`;
  if (base.startsWith('basic-comparison')) return `Basic report (${base})`;
  if (base.includes('comparison')) return `Comparison (${base})`;
  return base;
}

export function buildFileView(
  absolutePath: string,
  relativePath: string,
  runId: string
): FileViewModel {
  const kind = classifyArtifact(relativePath);
  const downloadUrl = `/api/runs/${runId}/files?path=${encodeURIComponent(relativePath)}&download=1`;
  const base: FileViewModel = { path: relativePath, kind, downloadUrl };

  if (kind === 'image') {
    return {
      ...base,
      imageUrl: `/api/runs/${runId}/files?path=${encodeURIComponent(relativePath)}`
    };
  }

  if (kind === 'html') {
    return {
      ...base,
      htmlUrl: `/api/runs/${runId}/files?path=${encodeURIComponent(relativePath)}`
    };
  }

  if (kind === 'binary') return base;

  const raw = fs.readFileSync(absolutePath, 'utf8');
  if (kind === 'json') {
    try {
      const parsed = JSON.parse(raw);
      return {
        ...base,
        json: parsed,
        jsonPretty: JSON.stringify(parsed, null, 2),
        comparisonRows: extractComparisonRows(parsed)
      };
    } catch {
      return { ...base, kind: 'text', text: raw };
    }
  }
  if (kind === 'csv') {
    const csv = parseCsv(raw);
    return {
      ...base,
      csv,
      text: raw,
      comparisonRows: extractComparisonRowsFromCsv(csv)
    };
  }
  return { ...base, text: raw };
}

export function extractComparisonRows(parsed: unknown): ComparisonRowView[] | undefined {
  if (!Array.isArray(parsed) || !parsed.length) return undefined;
  const first = parsed[0];
  if (!first || typeof first !== 'object') return undefined;
  const row = first as Record<string, unknown>;
  const hasBasic = 'url1' in row && ('similarity' in row || 'sizeMatch' in row || 'detailedComparison' in row);
  if (!hasBasic) return undefined;

  return parsed.map((item, i) => {
    const r = item as Record<string, unknown>;
    const d =
      r.detailedComparison && typeof r.detailedComparison === 'object'
        ? (r.detailedComparison as Record<string, unknown>)
        : undefined;

    const pixelSim = d?.similarity != null ? Number(d.similarity) : NaN;
    const basicSim = r.similarity != null ? Number(r.similarity) : NaN;
    const similarity = Number.isFinite(pixelSim)
      ? pixelSim
      : Number.isFinite(basicSim)
        ? basicSim
        : undefined;

    return {
      iteration: (r.iteration as string | number) ?? (r.row as string | number) ?? i,
      url1: String(r.url1 ?? ''),
      url2: String(r.url2 ?? ''),
      responseTime: (d?.responseTime as string | number | undefined) ?? (r.responseTime as string | number | undefined),
      url1Status: (d?.url1Status as string | number | undefined) ?? (r.url1Status as string | number | undefined),
      url2Status: (d?.url2Status as string | number | undefined) ?? (r.url2Status as string | number | undefined),
      url1Size: (d?.url1Size as string | number | undefined) ?? (r.url1Size as string | number | undefined),
      url2Size: (d?.url2Size as string | number | undefined) ?? (r.url2Size as string | number | undefined),
      sizeMatch: r.sizeMatch as boolean | string | undefined,
      similarity,
      width1: numOrUndef(d?.width1),
      height1: numOrUndef(d?.height1),
      width2: numOrUndef(d?.width2),
      height2: numOrUndef(d?.height2),
      diffPixels: numOrUndef(d?.diffPixels),
      frameCount: numOrUndef(d?.frameCount),
      frameCount1: numOrUndef(d?.frameCount1),
      frameCount2: numOrUndef(d?.frameCount2),
      detailedSuccess: typeof d?.success === 'boolean' ? d.success : undefined,
      error: d?.error != null ? String(d.error) : undefined,
      timestamp: r.timestamp != null ? String(r.timestamp) : undefined
    };
  });
}

function numOrUndef(v: unknown): number | undefined {
  if (v === '' || v == null) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/** Map comparison-report CSVs into the same card model used for JSON results. */
export function extractComparisonRowsFromCsv(csv: {
  headers: string[];
  rows: string[][];
}): ComparisonRowView[] | undefined {
  const col = (...names: string[]) => {
    const lower = csv.headers.map((h) => h.trim().toLowerCase());
    for (const name of names) {
      const i = lower.indexOf(name.toLowerCase());
      if (i >= 0) return i;
    }
    return -1;
  };
  const cell = (row: string[], i: number) => (i >= 0 ? (row[i] ?? '').trim() : '');

  const iUrl1 = col('URL1', 'url1');
  const iUrl2 = col('URL2', 'url2');
  if (iUrl1 < 0 || iUrl2 < 0) return undefined;

  const iRow = col('Row', 'Iteration');
  const iSuccess = col('Success', 'Pixelmatch_Success');
  const iRt = col('ResponseTime(ms)', 'Pixelmatch_ResponseTime(ms)');
  const iS1 = col('URL1_Status');
  const iS2 = col('URL2_Status');
  const iSz1 = col('URL1_Size');
  const iSz2 = col('URL2_Size');
  const iSim = col(
    'Similarity%',
    'Pixelmatch_Similarity%',
    'ScreenshotSimilarity%',
    'TextSimilarity%',
    'LoadTest_Similarity%'
  );
  const iW1 = col('Width1', 'Image_Width1');
  const iH1 = col('Height1', 'Image_Height1');
  const iW2 = col('Width2', 'Image_Width2');
  const iH2 = col('Height2', 'Image_Height2');
  const iDiff = col('DiffPixels', 'Pixelmatch_DiffPixels', 'ScreenshotDiffPixels');
  const iFrames = col('FramesCompared', 'frameCount');
  const iFc1 = col('FrameCount1');
  const iFc2 = col('FrameCount2');
  const iErr = col('Error', 'ErrorDetails');
  const iTs = col('Timestamp');
  const iSizeMatch = col('SizeMatch', 'LoadTest_SizeMatch');

  return csv.rows.map((row, i) => {
    const successRaw = cell(row, iSuccess).toLowerCase();
    const detailedSuccess =
      successRaw === 'true' ? true : successRaw === 'false' ? false : undefined;
    const sizeMatchRaw = cell(row, iSizeMatch).toLowerCase();
    const sizeMatch =
      sizeMatchRaw === 'true' ? true : sizeMatchRaw === 'false' ? false : sizeMatchRaw || undefined;
    const simRaw = cell(row, iSim);
    const similarity = simRaw !== '' && Number.isFinite(Number(simRaw)) ? Number(simRaw) : undefined;

    return {
      iteration: cell(row, iRow) || i + 1,
      url1: cell(row, iUrl1),
      url2: cell(row, iUrl2),
      responseTime: cell(row, iRt) || undefined,
      url1Status: cell(row, iS1) || undefined,
      url2Status: cell(row, iS2) || undefined,
      url1Size: cell(row, iSz1) || undefined,
      url2Size: cell(row, iSz2) || undefined,
      sizeMatch,
      similarity,
      width1: numOrUndef(cell(row, iW1)),
      height1: numOrUndef(cell(row, iH1)),
      width2: numOrUndef(cell(row, iW2)),
      height2: numOrUndef(cell(row, iH2)),
      diffPixels: numOrUndef(cell(row, iDiff)),
      frameCount: numOrUndef(cell(row, iFrames)),
      frameCount1: numOrUndef(cell(row, iFc1)),
      frameCount2: numOrUndef(cell(row, iFc2)),
      detailedSuccess,
      error: cell(row, iErr) || undefined,
      timestamp: cell(row, iTs) || undefined
    };
  });
}

function parseCsv(content: string): { headers: string[]; rows: string[][] } {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.length > 0);
  if (!lines.length) return { headers: [], rows: [] };
  const headers = splitCsvLine(lines[0]);
  const rows = lines.slice(1).map(splitCsvLine);
  return { headers, rows };
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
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
