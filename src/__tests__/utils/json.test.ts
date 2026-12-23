import { merge, parse } from '../../utils/json.js';

describe('JSON utils', () => {
  it('Parse JSON with trailing commas', () => {
    expect(parse('{"words":["vitest",],}', 'json')).toEqual({ words: ['vitest'] });
  });

  it('Parse JSONC comments', () => {
    expect(
      parse(`{
        // Line comment
        "words": [
          /* Block comment */
          "vitest"
        ]
      }`)
    ).toEqual({ words: ['vitest'] });
  });

  it('Reject invalid JSON', () => {
    expect(() => parse('{"words":[}', 'json')).toThrow(SyntaxError);
  });

  it('merge', () => {
    expect(
      merge({
        left: { a: { b: { c: 1 }, g: [1, 2, 3, { test: 11 }] }, f: 'test' },
        right: { a: { b: { c: 2 }, g: [3, 2, 4, { test: 11 }, { test: 12 }] }, d: true, e: 23 },
        excludes: new Set(['a.b.c', 'a.g']),
      })
    ).toEqual({ a: { b: { c: 1 }, g: [3, 2, 4, { test: 11 }, { test: 12 }, 1] }, d: true, e: 23 });
  });
});
