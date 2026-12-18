import https from 'https';
import http from 'http';
import sharp from 'sharp';
import pixelmatch from 'pixelmatch';
import { Screenshotter } from './screenshotter.js';

export interface FetchRequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface ComparisonConfig {
  type: 'image' | 'text' | 'screenshot' | 'visual-text';
  timeout?: number;
  threshold?: number;
  /** all = every frame (default); first = frame 0 only */
  frameMode?: 'first' | 'all';
  /** Optional safety cap; omit to compare every frame */
  maxFrames?: number;
  screenshot?: {
    viewport?: { width: number; height: number };
    waitUntil?: 'load' | 'networkidle';
    timeout?: number;
  };
  saveScreenshots?: boolean;
  outputDir?: string;
  /** Default HTTP method/headers for image/text fetches (POST bodies passed per compare call). */
  request?: FetchRequestOptions;
}

export interface ComparisonResult {
  success: boolean;
  responseTime: number;
  url1Status: number;
  url2Status: number;
  url1Size?: number;
  url2Size?: number;
  width1?: number;
  height1?: number;
  width2?: number;
  height2?: number;
  diffPixels?: number;
  similarity?: number;
  frameCount?: number;
  frameCount1?: number;
  frameCount2?: number;
  textMatch?: boolean;
  textSimilarity?: number;
  screenshotSimilarity?: number;
  screenshotDiffPixels?: number;
  visualTextPassed?: boolean;
  screenshot1Path?: string;
  screenshot2Path?: string;
  error?: string;
  errorDetails?: string;
}

export class Comparator {
  private config: ComparisonConfig;
  private screenshotter: Screenshotter;

  constructor(config: ComparisonConfig = { type: 'image' }) {
    this.config = {
      ...config,
      timeout: config.timeout ?? 30000,
      threshold: config.threshold ?? 0.1,
      frameMode: config.frameMode ?? 'all'
    };
    this.screenshotter = new Screenshotter(
      config.screenshot, 
      config.saveScreenshots || false,
      config.outputDir
    );
  }

  async compare(
    url1: string,
    url2: string,
    fetchOpts?: FetchRequestOptions
  ): Promise<ComparisonResult> {
    const startTime = Date.now();
    const req = { ...this.config.request, ...fetchOpts };
    
    try {
      if (this.config.type === 'screenshot') {
        return await this.compareScreenshots(url1, url2, startTime);
      }

      if (this.config.type === 'visual-text') {
        return await this.compareVisualText(url1, url2, startTime);
      }

      const [response1, response2] = await Promise.all([
        this.fetchContent(url1, req),
        this.fetchContent(url2, req)
      ]);

      const responseTime = Date.now() - startTime;

      if (!response1.success || !response2.success) {
        return {
          success: false,
          responseTime,
          url1Status: response1.status,
          url2Status: response2.status,
          error: 'Failed to fetch one or both URLs',
          errorDetails: `URL1: ${response1.error || 'OK'}, URL2: ${response2.error || 'OK'}`
        };
      }

      if (this.config.type === 'image') {
        return await this.compareImages(response1.data!, response2.data!, responseTime, response1.status, response2.status);
      } else {
        return this.compareText(response1.data!, response2.data!, responseTime, response1.status, response2.status);
      }

    } catch (error) {
      return {
        success: false,
        responseTime: Date.now() - startTime,
        url1Status: 0,
        url2Status: 0,
        error: 'Comparison failed',
        errorDetails: error instanceof Error ? error.message : String(error)
      };
    }
  }

  private async fetchContent(
    url: string,
    opts: FetchRequestOptions = {}
  ): Promise<{ success: boolean; data?: Buffer; status: number; contentType?: string; error?: string }> {
    return new Promise((resolve) => {
      const client = url.startsWith('https') ? https : http;
      const method = (opts.method || 'GET').toUpperCase();
      const headers: Record<string, string> = { ...(opts.headers || {}) };
      const body = opts.body;
      if (body && !headers['Content-Type'] && !headers['content-type']) {
        headers['Content-Type'] = 'application/json';
      }
      if (body) {
        headers['Content-Length'] = String(Buffer.byteLength(body));
      }

      let settled = false;
      const finish = (result: { success: boolean; data?: Buffer; status: number; contentType?: string; error?: string }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };

      const req = client.request(url, { method, headers }, (res) => {
        const statusCode = res.statusCode || 0;
        const contentType = res.headers['content-type'] || '';

        if (statusCode < 200 || statusCode >= 300) {
          res.resume();
          finish({ success: false, status: statusCode, error: `HTTP ${statusCode}` });
          return;
        }

        if (this.config.type === 'image' && !contentType.startsWith('image/')) {
          res.resume();
          finish({
            success: false,
            status: statusCode,
            error: `Invalid content-type: ${contentType} (expected image/*)`
          });
          return;
        }

        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          finish({ success: true, data: Buffer.concat(chunks), status: statusCode, contentType });
        });
        res.on('error', (error) => {
          finish({ success: false, status: statusCode, error: error.message });
        });
      });

      const timer = setTimeout(() => {
        req.destroy();
        finish({ success: false, status: 0, error: 'Timeout' });
      }, this.config.timeout);

      req.on('error', (error) => {
        finish({ success: false, status: 0, error: error.message });
      });

      if (body && ['POST', 'PUT', 'PATCH'].includes(method)) {
        req.write(body);
      }
      req.end();
    });
  }

  private async compareImages(buffer1: Buffer, buffer2: Buffer, responseTime: number, status1: number, status2: number): Promise<ComparisonResult> {
    try {
      const [meta1, meta2] = await Promise.all([
        sharp(buffer1).metadata(),
        sharp(buffer2).metadata()
      ]);
      const pages1 = meta1.pages || 1;
      const pages2 = meta2.pages || 1;
      const frameMode = this.config.frameMode || 'all';

      let framesToCompare = 1;
      if (frameMode === 'all') {
        if (pages1 !== pages2) {
          return {
            success: false,
            responseTime,
            url1Status: status1,
            url2Status: status2,
            url1Size: buffer1.length,
            url2Size: buffer2.length,
            frameCount: 0,
            frameCount1: pages1,
            frameCount2: pages2,
            similarity: 0,
            error: 'Frame count mismatch',
            errorDetails: `URL1 has ${pages1} frame(s), URL2 has ${pages2}`
          };
        }
        // Compare every frame unless an explicit maxFrames cap is set
        framesToCompare =
          this.config.maxFrames != null
            ? Math.min(pages1, this.config.maxFrames)
            : pages1;
      }

      let minSimilarity = 100;
      let totalDiffPixels = 0;
      let width1 = 0;
      let height1 = 0;
      let width2 = 0;
      let height2 = 0;

      for (let page = 0; page < framesToCompare; page++) {
        const [img1Info, img2Info] = await Promise.all([
          sharp(buffer1, { page }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
          sharp(buffer2, { page }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
        ]);

        const img1 = { width: img1Info.info.width, height: img1Info.info.height, data: img1Info.data };
        const img2 = { width: img2Info.info.width, height: img2Info.info.height, data: img2Info.data };

        if (page === 0) {
          width1 = img1.width;
          height1 = img1.height;
          width2 = img2.width;
          height2 = img2.height;
        }

        if (img1.width !== img2.width || img1.height !== img2.height) {
          return {
            success: false,
            responseTime,
            url1Status: status1,
            url2Status: status2,
            url1Size: buffer1.length,
            url2Size: buffer2.length,
            width1: img1.width,
            height1: img1.height,
            width2: img2.width,
            height2: img2.height,
            frameCount: framesToCompare,
            frameCount1: pages1,
            frameCount2: pages2,
            diffPixels: -1,
            similarity: 0,
            error: 'Image dimensions mismatch',
            errorDetails: frameMode === 'all' ? `Frame ${page}` : undefined
          };
        }

        const diffPixels = pixelmatch(img1.data, img2.data, null, img1.width, img1.height, {
          threshold: this.config.threshold
        });
        const totalPixels = img1.width * img1.height;
        const similarity = Math.round((1 - diffPixels / totalPixels) * 10000) / 100;
        totalDiffPixels += diffPixels;
        if (similarity < minSimilarity) minSimilarity = similarity;
      }

      return {
        success: true,
        responseTime,
        url1Status: status1,
        url2Status: status2,
        url1Size: buffer1.length,
        url2Size: buffer2.length,
        width1,
        height1,
        width2,
        height2,
        diffPixels: totalDiffPixels,
        similarity: minSimilarity,
        frameCount: framesToCompare,
        frameCount1: pages1,
        frameCount2: pages2
      };
    } catch (error) {
      return {
        success: false,
        responseTime,
        url1Status: status1,
        url2Status: status2,
        url1Size: buffer1.length,
        url2Size: buffer2.length,
        error: 'Image processing failed',
        errorDetails: error instanceof Error ? error.message : String(error)
      };
    }
  }

  private compareText(buffer1: Buffer, buffer2: Buffer, responseTime: number, status1: number, status2: number): ComparisonResult {
    const text1 = buffer1.toString('utf-8');
    const text2 = buffer2.toString('utf-8');
    const textMatch = text1 === text2;

    return {
      success: true,
      responseTime,
      url1Status: status1,
      url2Status: status2,
      url1Size: buffer1.length,
      url2Size: buffer2.length,
      textMatch,
      similarity: textMatch ? 100 : 0
    };
  }

  private async compareScreenshots(url1: string, url2: string, startTime: number): Promise<ComparisonResult> {
    try {
      const result = await this.screenshotter.captureScreenshots(url1, url2);
      const responseTime = Date.now() - startTime;

      if (!result.success) {
        return {
          success: false,
          responseTime,
          url1Status: 0,
          url2Status: 0,
          error: 'Screenshot capture failed',
          errorDetails: result.error
        };
      }

      const imageResult = await this.compareImages(
        result.screenshot1,
        result.screenshot2,
        responseTime,
        200,
        200
      );

      return {
        ...imageResult,
        screenshotSimilarity: imageResult.similarity,
        screenshotDiffPixels: imageResult.diffPixels,
        screenshot1Path: result.savedPaths?.path1,
        screenshot2Path: result.savedPaths?.path2
      };

    } catch (error) {
      return {
        success: false,
        responseTime: Date.now() - startTime,
        url1Status: 0,
        url2Status: 0,
        error: 'Screenshot comparison failed',
        errorDetails: error instanceof Error ? error.message : String(error)
      };
    }
  }

  private async compareVisualText(url1: string, url2: string, startTime: number): Promise<ComparisonResult> {
    try {
      // Fetch text content
      const [response1, response2] = await Promise.all([
        this.fetchContent(url1),
        this.fetchContent(url2)
      ]);

      const fetchTime = Date.now() - startTime;

      if (!response1.success || !response2.success) {
        return {
          success: false,
          responseTime: fetchTime,
          url1Status: response1.status,
          url2Status: response2.status,
          error: 'Failed to fetch content for visual-text comparison',
          errorDetails: `URL1: ${response1.error || 'OK'}, URL2: ${response2.error || 'OK'}`
        };
      }

      // Compare text
      const textResult = this.compareText(response1.data!, response2.data!, fetchTime, response1.status, response2.status);

      // Capture and compare screenshots
      const screenshotResult = await this.screenshotter.captureScreenshots(url1, url2);
      const totalTime = Date.now() - startTime;

      if (!screenshotResult.success) {
        return {
          ...textResult,
          responseTime: totalTime,
          error: 'Screenshot capture failed in visual-text mode',
          errorDetails: screenshotResult.error
        };
      }

      const imageResult = await this.compareImages(
        screenshotResult.screenshot1,
        screenshotResult.screenshot2,
        totalTime,
        200,
        200
      );

      const visualTextPassed = textResult.textMatch && (imageResult.similarity || 0) >= (100 - (this.config.threshold || 0.1) * 100);

      return {
        success: true,
        responseTime: totalTime,
        url1Status: response1.status,
        url2Status: response2.status,
        url1Size: response1.data!.length,
        url2Size: response2.data!.length,
        textMatch: textResult.textMatch,
        textSimilarity: textResult.similarity,
        width1: imageResult.width1,
        height1: imageResult.height1,
        width2: imageResult.width2,
        height2: imageResult.height2,
        screenshotSimilarity: imageResult.similarity,
        screenshotDiffPixels: imageResult.diffPixels,
        visualTextPassed,
        screenshot1Path: screenshotResult.savedPaths?.path1,
        screenshot2Path: screenshotResult.savedPaths?.path2
      };

    } catch (error) {
      return {
        success: false,
        responseTime: Date.now() - startTime,
        url1Status: 0,
        url2Status: 0,
        error: 'Visual-text comparison failed',
        errorDetails: error instanceof Error ? error.message : String(error)
      };
    }
  }
}
