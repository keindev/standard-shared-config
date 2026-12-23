import { promises as fs } from 'fs';
import { glob } from 'glob';
import path from 'path';
import { vi } from 'vitest';

import Extractor from '../../core/Extractor.js';
import { FileStatus, FileType } from '../../types/base.js';

vi.useFakeTimers();

describe('Extractor', () => {
  beforeEach(() => {
    const snapshotFiles = ['config1.json', 'test/config2.json'];

    vi.spyOn(glob, 'sync').mockReturnValue(snapshotFiles.map(filePath => path.resolve('.config', filePath)));
    vi.spyOn(fs, 'access').mockImplementation(() => Promise.resolve());
    vi.spyOn(fs, 'unlink').mockImplementation(() => Promise.resolve());
    vi.spyOn(fs, 'mkdir').mockImplementation(() => Promise.resolve(''));
    vi.spyOn(fs, 'readFile').mockImplementation(filePath => {
      const basename = path.basename(filePath as string);
      let content = '';

      if (basename === '.gitignore') content = 'logs\ncoverage\n*.log\nyarn-debug.log*\nyarn-error.log*\n.env';
      if (basename === 'launch.json') content = '{"version":"0.2.0"}';
      if (basename === 'config.txt') content = 'nested content';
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
    files.length = 0;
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

  it('copies additional files and keeps snapshot merging', async () => {
    const additionalFiles = ['.gitignore', '.vscode/launch.json', 'nested/deep/config.txt'];

    files.length = 0;
    vi.spyOn(glob, 'sync').mockReturnValue(additionalFiles.map(filePath => path.resolve('.config', filePath)));
    vi.spyOn(fs, 'access').mockImplementation(filePath => {
      const isMissing = ['launch.json', 'config.txt'].includes(path.basename(filePath as string));

      return isMissing ? Promise.reject(new Error('Missing file')) : Promise.resolve();
    });
    vi.spyOn(fs, 'writeFile').mockImplementation((name, data) => Promise.resolve(appendFile(name, data)));
    vi.spyOn(fs, 'copyFile').mockImplementation((source, destination) => {
      const content = path.basename(source as string) === 'launch.json' ? '{"version":"0.2.0"}' : 'nested content';

      appendFile(destination, content);

      return Promise.resolve(FileStatus.Created) as any;
    });

    await extractor.extract({
      snapshots: [
        {
          path: '.gitignore',
          hash: '3',
          merge: true,
          executable: false,
          type: FileType.GLOB,
          content: '.env\nnode_modules/',
        },
      ],
    });

    const extractedFiles = Object.fromEntries(files);

    expect(extractedFiles).toMatchObject({
      [path.join('.vscode', 'launch.json')]: '{"version":"0.2.0"}',
      [path.join('nested', 'deep', 'config.txt')]: 'nested content',
    });
    expect(extractedFiles['.gitignore']).toContain('logs\ncoverage');
    expect(extractedFiles['.gitignore']).toContain('# .env\nnode_modules/');
  });
});
