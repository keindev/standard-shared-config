import { promises as fs } from 'fs';
import { glob } from 'glob';
import path from 'path';
import { vi } from 'vitest';

import Builder from '../../core/Builder.js';

vi.useFakeTimers();

const CONFIG = `
sharedDir: ".config"
outputDir: "lib"

mergeRules:
  ".vscode/launch.json": [ "configurations" ]
  ".gitignore":

ignorePatterns:
  ".gitignore": [".env", "node_modules/"]

executableFiles: [
  ".husky/commit-msg"
]

scripts:
  "test": "jest"
  "build": "tsc"

package:
  manager: npm
  type: module
  types: './lib/index.d.ts'
  exports:
    ".": "./lib/index.js"
    "lib": "./lib/index.js"
  peerDependencies:
    "react": "18.x"
    "react-dom": "18.x"
`;

describe('Builder', () => {
  beforeEach(() => {
    vi.spyOn(glob, 'sync').mockImplementation(() => ['.config/config1.json', '.config/test/config2.json']);
    vi.spyOn(fs, 'access').mockImplementation(() => Promise.resolve());
    vi.spyOn(fs, 'unlink').mockImplementation(() => Promise.resolve());
    vi.spyOn(fs, 'mkdir').mockImplementation(() => Promise.resolve(''));
    vi.spyOn(fs, 'readFile').mockImplementation(filePath => {
      const basename = path.basename(filePath as string);
      let content = '';

      if (basename === '.sharedconfig.yml') content = CONFIG;
      if (basename === 'package.json') content = JSON.stringify({ name: 'test-shared-config' });

      return Promise.resolve(content);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('build', async () => {
    const builder = new Builder();
    const files: [string, string][] = [];

    vi.spyOn(fs, 'writeFile').mockImplementation((name, data) => {
      files.push([path.relative(process.cwd(), name.toString()), data.toString()]);

      return Promise.resolve();
    });

    await builder.build('.sharedconfig.yml');

    expect(files).toMatchSnapshot();
  });
});
