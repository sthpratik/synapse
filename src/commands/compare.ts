import { Command } from 'commander';
import fs from 'fs';
import path from 'path';
import { parse } from 'csv-parse/sync';
import { Comparator, ComparisonResult } from '../comparison/index.js';

interface ComparisonRow {
  row: number;
  url1: string;
  url2: string;
  result: ComparisonResult;
}

function generateCsvReport(results: ComparisonRow[], type: 'image' | 'text' | 'screenshot' | 'visual-text'): string {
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
      specific = `,${result.textMatch || ''},${result.similarity || ''}`;
    } else if (type === 'visual-text') {
      specific = `,${result.textMatch || ''},${result.textSimilarity || ''},${result.width1 || ''},${result.height1 || ''},${result.width2 || ''},${result.height2 || ''},${result.screenshotDiffPixels || ''},${result.screenshotSimilarity || ''},${result.visualTextPassed || ''},"${result.screenshot1Path || ''}","${result.screenshot2Path || ''}"`;
    }
    
    const error = `,"${result.error || ''}","${result.errorDetails || ''}"`;
    return base + specific + error;
  }).join('\n');

  return headers + rows;
}

export const compareCommand = new Command('compare')
  .description('Compare images, text, screenshots, or both from CSV file')
  .requiredOption('-f, --file <path>', 'CSV file with URLs to compare')
  .option('--column1 <name>', 'First URL column name', 'url1')
  .option('--column2 <name>', 'Second URL column name', 'url2')
  .option('-t, --type <type>', 'Comparison type: image | text | screenshot | visual-text', 'image')
  .option('-o, --output <path>', 'Output directory', './output')
  .option('--timeout <ms>', 'Request timeout in milliseconds', '30000')
  .option('--threshold <value>', 'Image comparison threshold (0-1)', '0.1')
  .option('--frame-mode <mode>', 'Image frames: all (default) | first', 'all')
  .option('--max-frames <n>', 'Optional cap on frames compared (default: all)')
  .option('--viewport <size>', 'Viewport size for screenshots (WIDTHxHEIGHT)', '1920x1080')
  .option('--wait-until <strategy>', 'Wait strategy: load | networkidle', 'networkidle')
  .option('--save-screenshots', 'Save screenshots to output directory (debug mode)')
  .action(async (options) => {
    try {
      console.log('🔍 Starting comparison process...');
      
      // Validate inputs
      if (!['image', 'text', 'screenshot', 'visual-text'].includes(options.type)) {
        throw new Error('Type must be: image, text, screenshot, or visual-text');
      }

      // Read CSV
      console.log('📄 Reading CSV file...');
      const csvContent = fs.readFileSync(options.file, 'utf-8');
      const records = parse(csvContent, { columns: true, skip_empty_lines: true });

      if (!records.length) {
        throw new Error('No data found in CSV file');
      }

      // Parse viewport
      const [width, height] = options.viewport.split('x').map(Number);

      // Ensure output directory exists
      if (!fs.existsSync(options.output)) {
        fs.mkdirSync(options.output, { recursive: true });
      }

      // Initialize comparator
      if (!['first', 'all'].includes(options.frameMode)) {
        throw new Error('frame-mode must be: first or all');
      }

      const comparator = new Comparator({
        type: options.type,
        timeout: parseInt(options.timeout),
        threshold: parseFloat(options.threshold),
        frameMode: options.frameMode,
        maxFrames: options.maxFrames != null ? parseInt(options.maxFrames, 10) : undefined,
        screenshot: {
          viewport: { width, height },
          waitUntil: options.waitUntil,
          timeout: parseInt(options.timeout)
        },
        saveScreenshots: options.saveScreenshots || false,
        outputDir: options.output
      });

      const results: ComparisonRow[] = [];
      
      console.log(`🚀 Processing ${records.length} comparisons...`);
      
      for (let i = 0; i < records.length; i++) {
        const record = records[i];
        const url1 = record[options.column1];
        const url2 = record[options.column2];

        if (!url1 || !url2) {
          console.log(`⚠️  Row ${i + 1}: Missing URLs, skipping`);
          continue;
        }

        process.stdout.write(`\r⏳ Comparing ${i + 1}/${records.length}...`);
        
        const result = await comparator.compare(url1, url2);
        results.push({
          row: i + 1,
          url1,
          url2,
          result
        });
      }

      console.log('\n📊 Generating report...');

      // Create output directory
      if (!fs.existsSync(options.output)) {
        fs.mkdirSync(options.output, { recursive: true });
      }

      // Generate report
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').split('T')[0] + '_' + 
                       new Date().toISOString().replace(/[:.]/g, '-').split('T')[1].split('.')[0];
      const reportName = `${options.type}-comparison-${timestamp}.csv`;
      const outputPath = path.join(options.output, reportName);

      const csvReport = generateCsvReport(results, options.type);
      fs.writeFileSync(outputPath, csvReport);

      // Summary
      const successful = results.filter(r => r.result.success).length;
      const failed = results.length - successful;
      const avgResponseTime = results.reduce((sum, r) => sum + r.result.responseTime, 0) / results.length;
      
      if (options.type === 'image') {
        const avgSimilarity = results
          .filter(r => r.result.success && r.result.similarity !== undefined)
          .reduce((sum, r) => sum + (r.result.similarity || 0), 0) / successful;
        
        console.log(`\n✅ Comparison complete!`);
        console.log(`📁 Report saved: ${outputPath}`);
        console.log(`📈 Results:`);
        console.log(`   Total: ${results.length}`);
        console.log(`   Successful: ${successful}`);
        console.log(`   Failed: ${failed}`);
        console.log(`   Avg Response Time: ${Math.round(avgResponseTime)}ms`);
        console.log(`   Avg Similarity: ${Math.round(avgSimilarity * 100) / 100}%`);
      } else {
        const exactMatches = results.filter(r => r.result.textMatch).length;
        
        console.log(`\n✅ Comparison complete!`);
        console.log(`📁 Report saved: ${outputPath}`);
        console.log(`📈 Results:`);
        console.log(`   Total: ${results.length}`);
        console.log(`   Successful: ${successful}`);
        console.log(`   Failed: ${failed}`);
        console.log(`   Exact Matches: ${exactMatches}`);
        console.log(`   Avg Response Time: ${Math.round(avgResponseTime)}ms`);
      }

    } catch (error) {
      console.error('❌ Error:', error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  });
