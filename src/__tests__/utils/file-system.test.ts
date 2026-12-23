import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import { FileStatus } from '../../types/base.js';
import { copyFile, createArchive, createSnapshots, extractArchive } from '../../utils/file.js';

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

  it('Archive and restore binary files', async () => {
    const root = await fs.mkdtemp(path.join(tmpdir(), 'shared-config-'));
    const configDir = path.join(root, '.config');
    const outputDir = path.join(root, 'output');
    const font = Buffer.from([0x77, 0x4f, 0x46, 0x46, 0x00, 0x80, 0xff]);
    const image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

    try {
      await fs.mkdir(path.join(configDir, 'fonts'), { recursive: true });
      await fs.mkdir(path.join(configDir, 'images'), { recursive: true });
      await fs.writeFile(path.join(configDir, 'config.json'), '{}');
      await fs.writeFile(path.join(configDir, 'fonts', 'font.woff'), font);
      await fs.writeFile(path.join(configDir, 'images', 'image.png'), image);

      const snapshots = await createSnapshots(configDir, {});
      const archive = await createArchive(configDir, {});

      expect(snapshots.map(snapshot => snapshot.path)).toEqual(['config.json']);
      expect(archive).toBeDefined();

      if (!archive) throw new Error('Archive was not created');

      const archivePath = path.join(root, 'assets.gz');
      const statuses: [string, FileStatus][] = [];
      const onFile = (filePath: string, status: FileStatus): void => {
        statuses.push([path.relative(outputDir, filePath), status]);
      };

      await fs.writeFile(archivePath, archive);
      await extractArchive(archivePath, outputDir, onFile);

      expect(await fs.readFile(path.join(outputDir, 'fonts', 'font.woff'))).toEqual(font);
      expect(await fs.readFile(path.join(outputDir, 'images', 'image.png'))).toEqual(image);
      expect(statuses).toEqual(
        expect.arrayContaining([
          [path.join('fonts', 'font.woff'), FileStatus.Created],
          [path.join('images', 'image.png'), FileStatus.Created],
        ])
      );

      const localImage = path.join(outputDir, 'local', 'image.png');

      expect(await copyFile(path.join(configDir, 'images', 'image.png'), localImage)).toBe(FileStatus.Created);
      expect(await copyFile(path.join(configDir, 'images', 'image.png'), localImage)).toBe(FileStatus.Unchanged);

      statuses.length = 0;
      await fs.writeFile(path.join(outputDir, 'fonts', 'font.woff'), 'changed');
      await fs.writeFile(localImage, 'changed');

      expect(await copyFile(path.join(configDir, 'images', 'image.png'), localImage)).toBe(FileStatus.Updated);

      await extractArchive(archivePath, outputDir, onFile);

      expect(await fs.readFile(path.join(outputDir, 'fonts', 'font.woff'))).toEqual(font);
      expect(statuses).toEqual(
        expect.arrayContaining([
          [path.join('fonts', 'font.woff'), FileStatus.Updated],
          [path.join('images', 'image.png'), FileStatus.Unchanged],
        ])
      );
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
