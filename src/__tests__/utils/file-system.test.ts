import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import { createSnapshots } from '../../utils/file.js';

describe('File system utils', () => {
  it.skipIf(process.platform === 'win32')('Skip directory symlinks and keep file symlinks', async () => {
    const root = await fs.mkdtemp(path.join(tmpdir(), 'shared-config-'));
    const configDir = path.join(root, '.config');

    try {
      await fs.mkdir(configDir);
      await fs.mkdir(path.join(root, '.github'));
      await fs.writeFile(path.join(configDir, 'settings.yml'), 'enabled: true\n');
      await fs.symlink('../.github', path.join(configDir, '.github'), 'dir');
      await fs.symlink('settings.yml', path.join(configDir, 'linked.yml'), 'file');

      const snapshots = await createSnapshots(configDir, {});

      expect(snapshots.map(snapshot => snapshot.path)).toEqual(['linked.yml', 'settings.yml']);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
