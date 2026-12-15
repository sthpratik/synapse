import { extractComparisonRows } from '../src/service/fileView';

describe('extractComparisonRows detailed report', () => {
  it('surfaces width/height and pixel similarity from detailedComparison', () => {
    const rows = extractComparisonRows([
      {
        iteration: 0,
        url1: 'https://a/img',
        url2: 'https://b/img',
        responseTime: 10,
        url1Status: 200,
        url2Status: 200,
        url1Size: 100,
        url2Size: 100,
        sizeMatch: true,
        similarity: 100,
        detailedComparison: {
          success: true,
          responseTime: 50,
          url1Status: 200,
          url2Status: 200,
          width1: 320,
          height1: 240,
          width2: 320,
          height2: 240,
          diffPixels: 12,
          similarity: 99.5,
          frameCount: 3,
          frameCount1: 3,
          frameCount2: 3
        }
      }
    ]);
    expect(rows).toHaveLength(1);
    expect(rows![0].width1).toBe(320);
    expect(rows![0].height1).toBe(240);
    expect(rows![0].similarity).toBe(99.5);
    expect(rows![0].diffPixels).toBe(12);
    expect(rows![0].frameCount).toBe(3);
    expect(rows![0].detailedSuccess).toBe(true);
  });

  it('falls back to basic K6 fields when no detailedComparison', () => {
    const rows = extractComparisonRows([
      {
        iteration: 1,
        url1: 'https://a',
        url2: 'https://b',
        sizeMatch: true,
        similarity: 100
      }
    ]);
    expect(rows![0].similarity).toBe(100);
    expect(rows![0].width1).toBeUndefined();
  });
});
