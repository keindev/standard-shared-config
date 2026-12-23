import { parse as parseJsonc, printParseErrorCode } from 'jsonc-parser';
import unionWith from 'lodash.unionwith';
import { isDeepStrictEqual } from 'node:util';
import yaml from 'yaml';

import type { ParseError } from 'jsonc-parser';
import type { JSONValue } from 'package-json-helper/types/base';

export type IParserType = 'json' | 'yaml';
export type IMergeOptions = {
  excludes?: Set<string>;
  left?: JSONValue;
  path?: (string | number)[];
  right?: JSONValue;
};

const parseJSON = (str: string): JSONValue => {
  const errors: ParseError[] = [];
  const value = parseJsonc(str, errors, { allowTrailingComma: true }) as JSONValue;

  if (errors.length) {
    const message = errors.map(({ error, offset }) => `${printParseErrorCode(error)} at offset ${offset}`).join('; ');

    throw new SyntaxError(`Invalid JSON: ${message}`);
  }

  return value;
};

export const parse = (str: string, type?: IParserType): JSONValue => {
  const isJSON = !type || type === 'json';

  return isJSON ? parseJSON(str) : yaml.parse(str);
};

export const stringify = (value: JSONValue, type?: IParserType): string => {
  const isJSON = !type || type === 'json';

  return isJSON ? JSON.stringify(value, undefined, 2) : yaml.stringify(value);
};

export const merge = ({ left, right, excludes = new Set<string>(), path = [] }: IMergeOptions): JSONValue => {
  const isMerge = excludes.delete(path.join('.'));
  let result = isMerge ? left ?? right : right ?? left;

  if (typeof right === 'object' && typeof left === 'object' && right !== null && left !== null) {
    if (Array.isArray(right) && Array.isArray(left)) {
      result = isMerge
        ? unionWith(right, left, isDeepStrictEqual)
        : right.map((value, index) => merge({ left: left[index], right: value, excludes, path: [...path, index] }));
    }

    if (!Array.isArray(right) && !Array.isArray(left)) {
      result = Object.entries(right).reduce(
        (acc, [key, value]) => ({
          ...acc,
          [key]: merge({ left: left[key], right: value, excludes, path: [...path, key] }),
        }),
        isMerge ? left : {}
      );
    }
  }

  return result ?? null;
};
