import { SynapseConfig, GeneratedParameter } from '../types/config';
import { ParameterGenerator } from './parameterGenerator';
import { UrlConstructor } from './urlConstructor';
import * as fs from 'fs';
import csv from 'csv-parser';

export class K6Generator {
  private parameterGenerator: ParameterGenerator;
  private urlConstructor: UrlConstructor;

  constructor(private config: SynapseConfig) {
    this.parameterGenerator = new ParameterGenerator();
    this.urlConstructor = new UrlConstructor(config);
  }

  async generateK6Script(): Promise<string> {
    const script = `
import http from 'k6/http';
import { check, sleep } from 'k6';

${this.generateOptions()}

${await this.generateTestData()}

${this.generateMainFunction()}
`;
    return script;
  }

  private generateOptions(): string {
    const execution = this.config.execution;
    const k6Options = this.config.k6Options || {};
    
    let options: any = {};

    // Set execution options
    if (execution.concurrent) {
      options.vus = execution.concurrent;
    }
    
    if (execution.iterations) {
      options.iterations = execution.iterations;
    }
    
    if (execution.duration) {
      options.duration = execution.duration;
    }

    // Merge with k6Options
    options = { ...options, ...k6Options };

    return `export let options = ${JSON.stringify(options, null, 2)};`;
  }

  private async generateTestData(): Promise<string> {
    const urlData =
      this.config.execution.mode === 'batch'
        ? await this.generateBatchData()
        : await this.generateConstructData();
    const bodyBuilder = await this.generateBodyBuilder();
    return `${urlData}\n\n${bodyBuilder}`;
  }

  private async generateBodyBuilder(): Promise<string> {
    const bodyParams = this.config.bodyParameters;
    if (!bodyParams?.length) {
      return `
function buildBody(template) {
  return template == null || template === '' ? null : template;
}`;
    }

    const generators = bodyParams
      .map((param) => this.parameterGeneratorSnippet(param, 'Body'))
      .join('\n');

    const substitutions = bodyParams
      .map(
        (param) =>
          `  body = body.split('{{${param.name}}}').join(String(${param.name}));`
      )
      .join('\n');

    const csvLoaders = await Promise.all(
      bodyParams
        .filter((param) => param.type === 'csv')
        .map(async (param) => {
          const data = await this.loadCsvColumn(param.file!, param.column!);
          return `const ${param.name}BodyData = ${JSON.stringify(data)};`;
        })
    );

    return `
${csvLoaders.join('\n')}

function buildBody(template) {
  if (template == null || template === '') return null;
${generators}
  let body = String(template);
${substitutions}
  return body;
}`;
  }

  private parameterGeneratorSnippet(param: {
    name: string;
    type: string;
    min?: number;
    max?: number;
    length?: number;
    charset?: string;
    customChars?: string;
    values?: (string | number)[];
    file?: string;
    value?: string | number;
  }, dataSuffix = ''): string {
    switch (param.type) {
      case 'integer':
        return `
  const ${param.name} = Math.floor(Math.random() * (${param.max || 100} - ${param.min || 0} + 1)) + ${param.min || 0};`;
      case 'string': {
        const charset = this.getCharsetForScript(param.charset || 'alphanumeric', param.customChars);
        return `
  const ${param.name}Charset = '${charset}';
  let ${param.name} = '';
  for (let i = 0; i < ${param.length || 10}; i++) {
    ${param.name} += ${param.name}Charset.charAt(Math.floor(Math.random() * ${param.name}Charset.length));
  }`;
      }
      case 'array':
        return `
  const ${param.name}Values = ${JSON.stringify(param.values)};
  const ${param.name} = ${param.name}Values[Math.floor(Math.random() * ${param.name}Values.length)];`;
      case 'csv':
        return `
  const ${param.name} = ${param.name}${dataSuffix}Data[Math.floor(Math.random() * ${param.name}${dataSuffix}Data.length)];`;
      case 'static':
        return `
  const ${param.name} = ${JSON.stringify(param.value)};`;
      default:
        return `  const ${param.name} = 'default';`;
    }
  }

  private async generateBatchData(): Promise<string> {
    if (!this.config.batch) {
      throw new Error('Batch mode requires batch configuration');
    }

    const requests = await this.loadBatchRequests();

    return `
const testRequests = ${JSON.stringify(requests, null, 2)};

function getRandomRequest() {
  return testRequests[Math.floor(Math.random() * testRequests.length)];
}

function getRandomUrl() {
  return getRandomRequest().url;
}`;
  }

  private async generateConstructData(): Promise<string> {
    if (!this.config.parameters) {
      return `
function constructUrl() {
  return '${this.config.baseUrl}';
}`;
    }

    const parameterGenerators = this.config.parameters
      .map((param) => this.parameterGeneratorSnippet(param))
      .join('\n');

    // Generate CSV data loading
    const csvDataLoaders = await Promise.all(
      this.config.parameters
        .filter(param => param.type === 'csv')
        .map(async param => {
          const data = await this.loadCsvColumn(param.file!, param.column!);
          return `const ${param.name}Data = ${JSON.stringify(data)};`;
        })
    );

    return `
${csvDataLoaders.join('\n')}

function constructUrl() {
${parameterGenerators}
  
  let url = '${this.config.baseUrl}';
  const params = [];
${this.config.parameters.map(param => 
  `  params.push('${param.name}=' + encodeURIComponent(${param.name}));`
).join('\n')}
  
  if (params.length > 0) {
    url += '?' + params.join('&');
  }
  
  return url;
}`;
  }

  private generateMainFunction(): string {
    const method = (this.config.request?.method || 'GET').toUpperCase();
    const headers = this.config.request?.headers || {};
    const staticBody = this.config.request?.body;
    const batchBodies = Boolean(this.config.batch?.bodyColumn);
    const httpMethod = method.toLowerCase();
    const isBodyMethod = ['post', 'put', 'patch'].includes(httpMethod);
    const headerLiteral = JSON.stringify(headers);
    const useBatch = this.config.execution.mode === 'batch';
    const staticBodyLiteral = JSON.stringify(staticBody ?? null);

    if (this.config.comparison?.enabled) {
      return this.generateComparisonFunction(
        httpMethod,
        isBodyMethod,
        headerLiteral,
        staticBodyLiteral,
        useBatch,
        batchBodies
      );
    }

    if (useBatch && batchBodies) {
      return `
export default function() {
  const req = getRandomRequest();
  const url = req.url;
  const body = buildBody(req.body);
  const params = { headers: ${headerLiteral} };
  const response = http.${httpMethod}(url, body, params);
  
  check(response, {
    'status is 200': (r) => r.status === 200,
    'response time < 500ms': (r) => r.timings.duration < 500,
  });
  
  sleep(1);
}`;
    }

    const urlExpr = useBatch ? 'getRandomUrl()' : 'constructUrl()';
    const bodyExpr = isBodyMethod ? `buildBody(${staticBodyLiteral})` : 'null';
    const hasParams = Object.keys(headers).length > 0 || isBodyMethod;
    const paramsArg = hasParams ? `, { headers: ${headerLiteral} }` : '';

    if (isBodyMethod) {
      return `
export default function() {
  const url = ${urlExpr};
  const body = ${bodyExpr};
  const response = http.${httpMethod}(url, body${paramsArg});
  
  check(response, {
    'status is 200': (r) => r.status === 200,
    'response time < 500ms': (r) => r.timings.duration < 500,
  });
  
  sleep(1);
}`;
    }

    const getParams = Object.keys(headers).length > 0 ? `, { headers: ${headerLiteral} }` : '';
    return `
export default function() {
  const url = ${urlExpr};
  const response = http.${httpMethod}(url${getParams});
  
  check(response, {
    'status is 200': (r) => r.status === 200,
    'response time < 500ms': (r) => r.timings.duration < 500,
  });
  
  sleep(1);
}`;
  }

  private generateComparisonFunction(
    httpMethod: string,
    isBodyMethod: boolean,
    headerLiteral: string,
    staticBodyLiteral: string,
    useBatch: boolean,
    batchBodies: boolean
  ): string {
    const comparison = this.config.comparison!;
    const pickUrl = useBatch
      ? batchBodies
        ? `const req = getRandomRequest();\n  const url1 = req.url;\n  const body = buildBody(req.body);`
        : `const url1 = getRandomUrl();\n  const body = buildBody(${staticBodyLiteral});`
      : `const url1 = constructUrl();\n  const body = buildBody(${staticBodyLiteral});`;

    const call1 = isBodyMethod
      ? `http.${httpMethod}(url1, body, { headers: ${headerLiteral} })`
      : `http.${httpMethod}(url1, { headers: ${headerLiteral} })`;
    const call2 = isBodyMethod
      ? `http.${httpMethod}(url2, body, { headers: ${headerLiteral} })`
      : `http.${httpMethod}(url2, { headers: ${headerLiteral} })`;

    return `
import { SharedArray } from 'k6/data';

// Shared array to collect comparison results
const comparisonData = new SharedArray('comparison-results', function () {
  return [];
});

export default function() {
  ${pickUrl}
  const url2 = url1.replace('${this.config.baseUrl}', '${comparison.baseUrl2}');
  
  const startTime = Date.now();
  
  // Make both requests
  const response1 = ${call1};
  const response2 = ${call2};
  
  const responseTime = Date.now() - startTime;
  
  // Basic checks
  check(response1, {
    'url1 status is 200': (r) => r.status === 200,
  });
  
  check(response2, {
    'url2 status is 200': (r) => r.status === 200,
  });
  
  // Log comparison data (K6 will capture this)
  console.log(JSON.stringify({
    type: 'comparison',
    iteration: __ITER,
    url1: url1,
    url2: url2,
    responseTime: responseTime,
    url1Status: response1.status,
    url2Status: response2.status,
    url1Size: response1.body ? response1.body.length : 0,
    url2Size: response2.body ? response2.body.length : 0,
    sizeMatch: response1.status === 200 && response2.status === 200 ? response1.body.length === response2.body.length : false,
    similarity: response1.status === 200 && response2.status === 200 ? (response1.body.length === response2.body.length ? 100 : 0) : 0,
    timestamp: new Date().toISOString()
  }));
  
  sleep(1);
}`;
  }

  private generateTextComparison(): string {
    return `
  // Text comparison
  if (response1.status === 200 && response2.status === 200) {
    result.textMatch = response1.body === response2.body;
    result.similarity = result.textMatch ? 100 : 0;
  }`;
  }

  private generateImageComparison(): string {
    return `
  // Image comparison (basic size comparison in K6)
  if (response1.status === 200 && response2.status === 200) {
    result.sizeMatch = response1.body.length === response2.body.length;
    // Note: Detailed image comparison requires post-processing
    result.similarity = result.sizeMatch ? 100 : 0;
  }`;
  }

  private resolveBatchUrl(value: string): string {
    const path = value.trim();
    if (/^https?:\/\//i.test(path)) return path;
    const base = this.config.baseUrl.replace(/\/$/, '');
    return path.startsWith('/') ? `${base}${path}` : `${base}/${path}`;
  }

  private async loadBatchRequests(): Promise<Array<{ url: string; body?: string }>> {
    if (!this.config.batch) throw new Error('Batch mode requires batch configuration');
    const { file, column, bodyColumn } = this.config.batch;
    const rows = await this.loadCsvRows(file);
    const baseUrl = this.config.baseUrl;

    return rows
      .map((row) => {
        const pathOrUrl = column ? (row[column] || '').trim() : '';
        const body = bodyColumn ? (row[bodyColumn] || '').trim() : undefined;
        if (column && !pathOrUrl) return null;
        if (bodyColumn && !body) return null;
        const url = pathOrUrl ? this.resolveBatchUrl(pathOrUrl) : baseUrl;
        return body !== undefined ? { url, body } : { url };
      })
      .filter((r): r is { url: string; body?: string } => r != null);
  }

  private loadCsvRows(filePath: string): Promise<Record<string, string>[]> {
    return new Promise((resolve, reject) => {
      const rows: Record<string, string>[] = [];
      fs.createReadStream(filePath)
        .pipe(csv())
        .on('data', (data: Record<string, string>) => rows.push(data))
        .on('end', () => resolve(rows))
        .on('error', reject);
    });
  }

  private async loadUrlsFromCsv(filePath: string, column: string): Promise<string[]> {
    const rows = await this.loadCsvRows(filePath);
    return rows.map((r) => r[column]).filter(Boolean).map((v) => this.resolveBatchUrl(v));
  }

  private async loadCsvColumn(filePath: string, column: string): Promise<string[]> {
    const rows = await this.loadCsvRows(filePath);
    return rows.map((r) => r[column]).filter((v) => v != null && String(v).length > 0);
  }

  private getCharsetForScript(type: string, customChars?: string): string {
    switch (type) {
      case 'alpha':
        return 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
      case 'numeric':
        return '0123456789';
      case 'alphanumeric':
        return 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      case 'custom':
        return customChars || 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      default:
        return 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    }
  }
}
