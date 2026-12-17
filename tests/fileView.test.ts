import { extractComparisonRowsFromCsv } from '../src/service/fileView';

describe('extractComparisonRowsFromCsv', () => {
  it('maps comparison CSV columns into card rows', () => {
    const rows = extractComparisonRowsFromCsv({
      headers: [
        'Row',
        'URL1',
        'URL2',
        'Success',
        'ResponseTime(ms)',
        'URL1_Status',
        'URL2_Status',
        'Similarity%',
        'Error'
      ],
      rows: [
        ['1', 'https://a/x', 'https://b/x', 'true', '12', '200', '200', '100', ''],
        ['2', 'https://a/y', 'https://b/y', 'false', '9', '404', '404', '', 'Failed']
      ]
    });

    expect(rows).toHaveLength(2);
    expect(rows![0]).toMatchObject({
      iteration: '1',
      url1: 'https://a/x',
      detailedSuccess: true,
      similarity: 100,
      width1: undefined,
      error: undefined
    });
    expect(rows![1]).toMatchObject({
      detailedSuccess: false,
      error: 'Failed',
      similarity: undefined
    });
  });

  it('returns undefined for non-comparison CSVs', () => {
    expect(
      extractComparisonRowsFromCsv({ headers: ['url'], rows: [['/fof/1']] })
    ).toBeUndefined();
  });
});
