import { parseQuoteId } from './quote-detail-page';

describe('parseQuoteId (the :id route param → the API id field)', () => {
  it('accepts whole numbers from 1 to C# int.MaxValue', () => {
    expect(parseQuoteId('5')).toBe(5);
    expect(parseQuoteId('1')).toBe(1);
    expect(parseQuoteId('2147483647')).toBe(2147483647);
  });

  it.each(['0', '-1', 'abc', '1.5', '5abc', '', ' 5', '2147483648'])('rejects %j', raw => {
    expect(parseQuoteId(raw)).toBeNull();
  });
});
