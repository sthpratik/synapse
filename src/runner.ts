import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'yaml';
import { execSync, spawn } from 'child_process';
import chalk from 'chalk';
import { SynapseConfig } from './types/config';
import { ConfigValidator } from './validators/configValidator';
import { K6Generator } from './generators/k6Generator';
import { ComparisonPostProcessor } from './comparison/postProcessor.js';
import { ensureK6Installed } from './utils/k6-checker.js';

export interface RunOptions {
  outputDir: string;
  dryRun?: boolean;
  keepScript?: boolean;
  enableComparison?: boolean;
  comparisonOnly?: boolean;
  saveScreenshots?: boolean;
  /** Live k6 web dashboard (port 5665). Default exports HTML only without holding the process. */
  liveDashboard?: boolean;
}

export interface RunResult {
  success: boolean;
  outputDir: string;
  configName: string;
  artifacts: string[];
  error?: string;
}

export interface SimpleTestOptions {
  url: string;
  concurrent: number;
  requests: number;
  outputDir: string;
  dryRun?: boolean;
  keepScript?: boolean;
  liveDashboard?: boolean;
}

export class SynapseRunner {
  private validator: ConfigValidator;

  constructor() {
    this.validator = new ConfigValidator();
  }

  async run(configPath: string, options: RunOptions): Promise<RunResult> {
    const configName = path.basename(configPath);
    try {
      console.log(chalk.blue('📋 Loading configuration...'));
      const config = await this.loadConfig(configPath);

      console.log(chalk.blue('✅ Validating configuration...'));
      await this.validator.validate(config);

      const hasComparison = config.comparison?.enabled && options.enableComparison;

      if (options.comparisonOnly) {
        if (!config.comparison?.enabled) {
          throw new Error('Comparison not enabled in config');
        }
        console.log(chalk.blue('🔍 Running comparison only...'));
        await this.runComparisonOnly(config, options.outputDir, options.saveScreenshots);
        return {
          success: true,
          outputDir: options.outputDir,
          configName,
          artifacts: listArtifacts(options.outputDir)
        };
      }

      console.log(chalk.blue('🔧 Generating K6 script...'));
      const scriptPath = await this.generateK6Script(config, options.outputDir);

      if (options.dryRun) {
        console.log(chalk.yellow('🏃 Dry run mode - K6 script generated but not executed'));
        console.log(chalk.blue(`📄 Script location: ${scriptPath}`));
        if (hasComparison) {
          console.log(chalk.yellow('💡 Comparison would run after load test'));
        }
        return {
          success: true,
          outputDir: options.outputDir,
          configName,
          artifacts: listArtifacts(options.outputDir)
        };
      }

      console.log(chalk.blue('🚀 Running K6 load test...'));
      await this.runK6Test(scriptPath, options.outputDir, {
        liveDashboard: options.liveDashboard
      });

      if (hasComparison) {
        console.log(chalk.blue('🔍 Processing comparison results...'));
        await this.processComparison(config, options.outputDir, options.saveScreenshots);
      }

      if (!options.keepScript) {
        fs.unlinkSync(scriptPath);
        console.log(chalk.gray('🗑️  Cleaned up generated script'));
      } else {
        console.log(chalk.blue(`📄 K6 script saved: ${scriptPath}`));
      }

      console.log(chalk.green('✅ Load test completed!'));
      return {
        success: true,
        outputDir: options.outputDir,
        configName,
        artifacts: listArtifacts(options.outputDir)
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        success: false,
        outputDir: options.outputDir,
        configName,
        artifacts: listArtifacts(options.outputDir),
        error: message
      };
    }
  }

  async generateScript(configPath: string, outputPath: string): Promise<void> {
    const config = await this.loadConfig(configPath);
    await this.validator.validate(config);
    
    const generator = new K6Generator(config);
    const script = await generator.generateK6Script();
    
    fs.writeFileSync(outputPath, script);
  }

  async runSimpleTest(options: SimpleTestOptions): Promise<void> {
    console.log(chalk.blue('📋 Creating simple test configuration...'));
    
    const config: SynapseConfig = {
      name: 'Simple Load Test',
      baseUrl: options.url,
      execution: {
        mode: 'construct',
        concurrent: options.concurrent,
        iterations: options.requests
      },
      request: {
        method: 'GET'
      }
    };

    console.log(chalk.blue('🔧 Generating K6 script...'));
    const scriptPath = await this.generateK6Script(config, options.outputDir);
    
    if (options.dryRun) {
      console.log(chalk.yellow('🏃 Dry run mode - K6 script generated but not executed'));
      console.log(chalk.blue(`📄 Script location: ${scriptPath}`));
      return;
    }
    
    console.log(chalk.blue('🚀 Running K6 load test...'));
    await this.runK6Test(scriptPath, options.outputDir, {
      liveDashboard: options.liveDashboard
    });
    
    if (!options.keepScript) {
      fs.unlinkSync(scriptPath);
      console.log(chalk.gray('🗑️  Cleaned up generated script'));
    } else {
      console.log(chalk.blue(`📄 K6 script saved: ${scriptPath}`));
    }
    
    console.log(chalk.green('✅ Load test completed!'));
  }

  private async loadConfig(configPath: string): Promise<SynapseConfig> {
    const configContent = fs.readFileSync(configPath, 'utf8');
    return yaml.parse(configContent) as SynapseConfig;
  }

  private async generateK6Script(config: SynapseConfig, outputDir: string): Promise<string> {
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    const generator = new K6Generator(config);
    const script = await generator.generateK6Script();
    
    const scriptPath = path.join(outputDir, 'test.js');
    fs.writeFileSync(scriptPath, script);
    
    return scriptPath;
  }

  private async runK6Test(
    scriptPath: string,
    outputDir: string,
    opts: { liveDashboard?: boolean } = {}
  ): Promise<void> {
    // Check and optionally install K6
    const k6Available = await ensureK6Installed(true);
    if (!k6Available) {
      throw new Error('K6 not found');
    }

    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    const outputFile = path.join(outputDir, 'results.json');
    const logFile = path.join(outputDir, 'k6.log');
    const dashboardReport = path.join(outputDir, 'k6-dashboard-report.html');
    const args = ['run', `--out=json=${outputFile}`, `--console-output=${logFile}`, scriptPath];

    // Built-in k6 web dashboard: always export HTML; live port only when requested
    // https://grafana.com/docs/k6/latest/results-output/web-dashboard/
    const live = Boolean(opts.liveDashboard);
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      K6_WEB_DASHBOARD: 'true',
      K6_WEB_DASHBOARD_EXPORT: dashboardReport,
      // PORT=-1 disables the HTTP server so CI/service runs exit; export still works
      K6_WEB_DASHBOARD_PORT: live
        ? process.env.K6_WEB_DASHBOARD_PORT || '5665'
        : '-1',
      // Shorter period so brief Synapse runs still get charts when possible
      K6_WEB_DASHBOARD_PERIOD: process.env.K6_WEB_DASHBOARD_PERIOD || '1s'
    };
    if (live) {
      env.K6_WEB_DASHBOARD_OPEN = process.env.K6_WEB_DASHBOARD_OPEN || 'true';
    }

    console.log(chalk.gray(`Running: k6 ${args.join(' ')}`));
    if (live) {
      console.log(chalk.blue('📈 k6 web dashboard: http://127.0.0.1:5665'));
    }

    // spawn (not execSync) so the HTTP service stays responsive while k6 runs
    const exitCode = await new Promise<number>((resolve, reject) => {
      const child = spawn('k6', args, { env, stdio: 'inherit' });
      child.on('error', reject);
      child.on('close', (code) => resolve(code ?? 1));
    });

    if (fs.existsSync(logFile)) {
      await this.parseComparisonLogs(logFile, outputDir);
    }
    if (fs.existsSync(dashboardReport)) {
      console.log(
        chalk[exitCode === 0 ? 'green' : 'yellow'](
          `📈 k6 dashboard report${exitCode === 0 ? '' : ' (partial)'}: ${dashboardReport}`
        )
      );
    }
    if (exitCode !== 0) {
      throw new Error('K6 test execution failed');
    }
    console.log(chalk.green(`📊 Results saved to: ${outputFile}`));
  }

  private async parseComparisonLogs(logFile: string, outputDir: string): Promise<void> {
    try {
      const logContent = fs.readFileSync(logFile, 'utf-8');
      const comparisonResults = [];
      
      // Parse each line for comparison data (k6 wraps console JSON as msg="{\"type\":...}")
      const lines = logContent.split('\n');
      for (const line of lines) {
        const raw =
          line.includes('"type":"comparison"') || line.includes('\\"type\\":\\"comparison\\"')
            ? line
            : '';
        if (!raw) continue;
        try {
          let jsonStr: string | null = null;
          const plainStart = raw.indexOf('{"type":"comparison"');
          if (plainStart !== -1) {
            jsonStr = raw.substring(plainStart);
          } else {
            const msgMatch = raw.match(/msg="(\{.*\})"/);
            if (msgMatch?.[1]) {
              jsonStr = msgMatch[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
            }
          }
          if (!jsonStr) continue;
          const data = JSON.parse(jsonStr);
          if (data?.type === 'comparison') comparisonResults.push(data);
        } catch {
          // Skip invalid JSON lines
        }
      }

      if (comparisonResults.length > 0) {
        // Generate basic CSV (K6 data)
        const csvHeaders = 'Iteration,URL1,URL2,ResponseTime(ms),URL1_Status,URL2_Status,URL1_Size,URL2_Size,SizeMatch,Similarity%,Timestamp\n';
        const csvRows = comparisonResults.map(r => 
          `${r.iteration},"${r.url1}","${r.url2}",${r.responseTime},${r.url1Status},${r.url2Status},${r.url1Size},${r.url2Size},${r.sizeMatch},${r.similarity},${r.timestamp}`
        ).join('\n');
        const csvContent = csvHeaders + csvRows;

        // Save files
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').split('T')[0];
        fs.writeFileSync(path.join(outputDir, 'comparison-results.json'), JSON.stringify(comparisonResults, null, 2));
        fs.writeFileSync(path.join(outputDir, `basic-comparison-${timestamp}.csv`), csvContent);
        
        console.log(chalk.green(`📊 Basic comparison results: ${comparisonResults.length} entries`));
        console.log(chalk.blue(`📁 Basic CSV: basic-comparison-${timestamp}.csv`));
      }
    } catch (error) {
      console.log(chalk.yellow('⚠️  Could not parse comparison logs'));
    }
  }

  async checkK6Installation(): Promise<boolean> {
    try {
      execSync('k6 version', { stdio: 'pipe' });
      return true;
    } catch {
      return false;
    }
  }

  private async processComparison(config: SynapseConfig, outputDir: string, saveScreenshots?: boolean): Promise<void> {
    const resultsPath = path.join(outputDir, 'comparison-results.json');
    
    if (!fs.existsSync(resultsPath)) {
      console.log(chalk.yellow('⚠️  No comparison results found, skipping detailed analysis'));
      console.log(chalk.blue('💡 Make sure K6 generated comparison data during the test'));
      return;
    }

    if (config.comparison!.type === 'image' || config.comparison!.type === 'screenshot' || config.comparison!.type === 'visual-text') {
      const typeLabel = config.comparison!.type === 'image' ? '🖼️  image' : 
                        config.comparison!.type === 'screenshot' ? '📸 screenshot' : 
                        '🔍 visual-text';
      console.log(chalk.blue(`${typeLabel} Running detailed comparison...`));
      
      if (saveScreenshots) {
        console.log(chalk.yellow('📁 Debug mode: Screenshots will be saved to output/screenshots/'));
      }
      
      try {
        const processor = new ComparisonPostProcessor({
          type: config.comparison!.type,
          threshold: config.comparison!.threshold,
          timeout: config.comparison!.timeout,
          frameMode: config.comparison!.frameMode,
          maxFrames: config.comparison!.maxFrames,
          screenshot: config.comparison!.screenshot,
          saveScreenshots: saveScreenshots,
          outputDir: outputDir
        });
        
        await processor.processResults(resultsPath, outputDir);
      } catch (error) {
        console.log(chalk.yellow('⚠️  Detailed comparison failed:'), error instanceof Error ? error.message : String(error));
        console.log(chalk.blue('💡 Basic comparison results are still available in CSV'));
      }
    } else {
      console.log(chalk.blue('📝 Text comparison completed during K6 execution'));
    }
  }

  private async runComparisonOnly(config: SynapseConfig, outputDir: string, saveScreenshots?: boolean): Promise<void> {
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    console.log(chalk.blue('🔧 Generating URLs for comparison...'));
    
    if (saveScreenshots) {
      console.log(chalk.yellow('📁 Debug mode: Screenshots will be saved to output/screenshots/'));
    }
    
    // Generate URL pairs (and optional POST bodies) using the same logic as K6
    const pairs = await this.generateUrlsForComparison(config);
    
    console.log(chalk.blue(`📊 Generated ${pairs.length} URL pairs for comparison`));
    
    // Run comparison directly
    const { Comparator } = await import('./comparison/index.js');
    const comparator = new Comparator({
      type: config.comparison!.type,
      threshold: config.comparison!.threshold,
      timeout: config.comparison!.timeout,
      frameMode: config.comparison!.frameMode,
      maxFrames: config.comparison!.maxFrames,
      screenshot: config.comparison!.screenshot,
      saveScreenshots: saveScreenshots,
      outputDir: outputDir,
      request: {
        method: config.request?.method,
        headers: config.request?.headers,
        body: config.request?.body
      }
    });

    const { ParameterGenerator } = await import('./generators/parameterGenerator.js');
    const { applyBodyTemplate } = await import('./utils/bodyTemplate.js');
    const paramGen = config.bodyParameters?.length ? new ParameterGenerator() : null;

    const results = [];
    for (let i = 0; i < pairs.length; i++) {
      const { url1, url2, body: pairBody } = pairs[i];
      process.stdout.write(`\r⏳ Comparing ${i + 1}/${pairs.length}...`);

      let body = pairBody ?? config.request?.body;
      if (body && paramGen && config.bodyParameters?.length) {
        const generated = await paramGen.generateParameterSet(config.bodyParameters);
        body = applyBodyTemplate(
          body,
          Object.fromEntries(generated.map((p) => [p.name, p.value]))
        );
      }

      const result = await comparator.compare(url1, url2, body != null ? { body } : undefined);
      results.push({
        row: i + 1,
        url1,
        url2,
        result
      });
      // let the HTTP service handle other requests between pairs
      await new Promise((r) => setImmediate(r));
    }

    console.log('\n📊 Generating comparison report...');
    
    // Generate report using the same logic as standalone compare
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').split('T')[0] + '_' + 
                     new Date().toISOString().replace(/[:.]/g, '-').split('T')[1].split('.')[0];
    const reportName = `${config.comparison!.type}-comparison-${timestamp}.csv`;
    const outputPath = path.join(outputDir, reportName);

    const csvReport = this.generateComparisonCsv(results, config.comparison!.type);
    fs.writeFileSync(outputPath, csvReport);

    console.log(chalk.green(`✅ Comparison complete! Report: ${outputPath}`));
  }

  private async generateUrlsForComparison(
    config: SynapseConfig
  ): Promise<Array<{ url1: string; url2: string; body?: string }>> {
    if (config.execution.mode === 'batch') {
      if (!config.batch) throw new Error('Batch mode requires batch configuration');
      const { parse } = await import('csv-parse/sync');
      const csvContent = fs.readFileSync(config.batch.file, 'utf-8');
      const records = parse(csvContent, { columns: true, skip_empty_lines: true, trim: true });
      const base = config.baseUrl.replace(/\/$/, '');
      const { column, bodyColumn } = config.batch;
      const staticBody = config.request?.body;

      const pairs: Array<{ url1: string; url2: string; body?: string }> = [];
      for (const row of records as Record<string, string>[]) {
        const pathOrUrl = column ? (row[column] || '').trim() : '';
        const body = bodyColumn ? (row[bodyColumn] || '').trim() : staticBody;
        if (column && !pathOrUrl) continue;
        if (bodyColumn && !body) continue;
        const url1 = pathOrUrl
          ? /^https?:\/\//i.test(pathOrUrl)
            ? pathOrUrl
            : pathOrUrl.startsWith('/')
              ? `${base}${pathOrUrl}`
              : `${base}/${pathOrUrl}`
          : config.baseUrl;
        pairs.push({
          url1,
          url2: url1.replace(config.baseUrl, config.comparison!.baseUrl2),
          body: body || undefined
        });
      }
      return pairs;
    }

    const { ParameterGenerator } = await import('./generators/parameterGenerator.js');
    const { UrlConstructor } = await import('./generators/urlConstructor.js');
    
    const paramGenerator = new ParameterGenerator();
    const urlConstructor = new UrlConstructor(config);
    
    const iterations = config.execution.iterations || 10;
    const urls: Array<{ url1: string; url2: string; body?: string }> = [];
    
    for (let i = 0; i < iterations; i++) {
      const parameters = config.parameters ? 
        await Promise.all(config.parameters.map(async param => {
          const value = await paramGenerator.generateParameter(param);
          return { name: param.name, value };
        })) : [];
      
      const url1 = urlConstructor.constructUrl(parameters);
      const url2 = url1.replace(config.baseUrl, config.comparison!.baseUrl2);
      
      urls.push({ url1, url2, body: config.request?.body });
    }
    
    return urls;
  }

  private generateComparisonCsv(results: any[], type: 'image' | 'text' | 'screenshot' | 'visual-text'): string {
    const baseHeaders = 'Row,URL1,URL2,Success,ResponseTime(ms),URL1_Status,URL2_Status,URL1_Size,URL2_Size';
    
    let specificHeaders = '';
    if (type === 'image' || type === 'screenshot') {
      specificHeaders = ',Width1,Height1,Width2,Height2,DiffPixels,Similarity%,FramesCompared,FrameCount1,FrameCount2,Screenshot1,Screenshot2';
    } else if (type === 'text') {
      specificHeaders = ',TextMatch,Similarity%';
    } else if (type === 'visual-text') {
      specificHeaders = ',TextMatch,TextSimilarity%,Width1,Height1,Width2,Height2,ScreenshotDiffPixels,ScreenshotSimilarity%,VisualTextPassed,Screenshot1,Screenshot2';
    }
    
    const errorHeaders = ',Error,ErrorDetails';
    const headers = baseHeaders + specificHeaders + errorHeaders + '\n';

    const rows = results.map(({ row, url1, url2, result }) => {
      const base = `${row},"${url1}","${url2}",${result.success},${result.responseTime},${result.url1Status},${result.url2Status},${result.url1Size || ''},${result.url2Size || ''}`;
      
      let specific = '';
      if (type === 'image' || type === 'screenshot') {
        specific = `,${result.width1 || ''},${result.height1 || ''},${result.width2 || ''},${result.height2 || ''},${result.diffPixels ?? result.screenshotDiffPixels ?? ''},${result.similarity ?? result.screenshotSimilarity ?? ''},${result.frameCount ?? ''},${result.frameCount1 ?? ''},${result.frameCount2 ?? ''},"${result.screenshot1Path || ''}","${result.screenshot2Path || ''}"`;
      } else if (type === 'text') {
        specific = `,${result.textMatch || ''},${result.similarity || result.textSimilarity || ''}`;
      } else if (type === 'visual-text') {
        specific = `,${result.textMatch || ''},${result.textSimilarity || ''},${result.width1 || ''},${result.height1 || ''},${result.width2 || ''},${result.height2 || ''},${result.screenshotDiffPixels || ''},${result.screenshotSimilarity || ''},${result.visualTextPassed || ''},"${result.screenshot1Path || ''}","${result.screenshot2Path || ''}"`;
      }
      
      const error = `,"${result.error || ''}","${result.errorDetails || ''}"`;
      return base + specific + error;
    }).join('\n');

    return headers + rows;
  }
}

function listArtifacts(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  const walk = (current: string, prefix = '') => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(current, entry.name), rel);
      else out.push(rel);
    }
  };
  walk(dir);
  return out.sort();
}
