import { promises as fs } from 'fs';
import { glob } from 'glob';
import path from 'path';
import { vi } from 'vitest';

import Extractor from '../../core/Extractor.js';
import { FileType } from '../../types/base.js';

vi.useFakeTimers();

describe('Extractor', () => {
  beforeEach(() => {
    vi.spyOn(glob, 'sync').mockImplementation(() => ['config1.json', 'test/config2.json']);
    vi.spyOn(fs, 'access').mockImplementation(() => Promise.resolve());
    vi.spyOn(fs, 'unlink').mockImplementation(() => Promise.resolve());
    vi.spyOn(fs, 'mkdir').mockImplementation(() => Promise.resolve(''));
    vi.spyOn(fs, 'readFile').mockImplementation(filePath => {
      const basename = path.basename(filePath as string);
      let content = '';

      if (basename === '.gitignore') content = 'logs\ncoverage\n*.log\nyarn-debug.log*\nyarn-error.log*\n.env';
      if (basename === 'package.json') {
        content = JSON.stringify({ name: 'test', devDependencies: { '@types/jest': '^1.x', 'ts-jest': '^26.x' } });
      }

      return Promise.resolve(content);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const extractor = new Extractor('.config');
  const files: [string, string][] = [];
  const appendFile = (name: any, data: any): void => {
    files.push([path.relative(process.cwd(), name.toString()), data.toString()]);
  };

  it('extract', async () => {
    vi.spyOn(fs, 'writeFile').mockImplementation((name, data) => Promise.resolve(appendFile(name, data)));

    await extractor.extract({
      scripts: [
        ['test', 'jest'],
        ['build', 'tsc'],
      ],
      snapshots: [
        {
          path: 'test/config2.json',
          hash: '1',
          merge: false,
          executable: false,
          type: FileType.JSON,
          content: JSON.stringify({}),
        },
        {
          path: 'config1.json',
          hash: '2',
          merge: false,
          executable: false,
          type: FileType.JSON,
          content: JSON.stringify({}),
        },
        {
          path: '.gitignore',
          hash: '3',
          merge: true,
          executable: false,
          type: FileType.GLOB,
          content: '.env\nnode_modules/',
        },
      ],
      package: {
        peerDependencies: {
          react: '18.x',
          'react-dom': '18.x',
        },
      },
    });

    expect(files).toMatchSnapshot();
  });
});
