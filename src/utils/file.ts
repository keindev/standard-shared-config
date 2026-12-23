import { isUtf8 } from 'buffer';
import crypto from 'crypto';
import { constants, promises as fs } from 'fs';
import { glob } from 'glob';
import { merge as ignoreFileMerge } from 'ignorefile-merge';
import path from 'path';
import { gunzipSync, gzipSync } from 'zlib';

import { FileStatus, FileType, type IMergeRule, type ISnapshot } from '../types/base.js';
import type { ISharedConfig } from '../types/config.js';
import { merge, parse, stringify } from './json.js';

enum FileMode {
  Default = 0o0666,
  Executable = 0o0755,
}

interface IArchivedFile {
  content: string;
  executable: boolean;
  hash: string;
  path: string;
}

export type FileStatusHandler = (filePath: string, status: FileStatus) => void;

const GLOB_OPTIONS = { dot: true, strict: true, nodir: true, ignore: ['**/.sharedconfig.yml'] };

export const readFile = async (filePath: string): Promise<string | undefined> => {
  const isExists = await fs
    .access(filePath, constants.R_OK)
    .then(() => true)
    .catch(() => false);
  let content: string | undefined;

  if (isExists) content = await fs.readFile(filePath, 'utf8');

  return content;
};

const readBinaryFile = async (filePath: string): Promise<Buffer | undefined> => {
  const isExists = await fs
    .access(filePath, constants.R_OK)
    .then(() => true)
    .catch(() => false);

  return isExists ? fs.readFile(filePath) : undefined;
};

const isFile = async (filePath: string): Promise<boolean> => {
  try {
    return (await fs.stat(filePath)).isFile();
  } catch {
    return false;
  }
};

const isBinaryFile = async (filePath: string): Promise<boolean> => {
  const content = Buffer.from(await fs.readFile(filePath));

  return content.includes(0) || !isUtf8(content);
};

const filterFiles = async (paths: string[], binary?: boolean): Promise<string[]> => {
  const files = await Promise.all(
    paths.map(async filePath => {
      if (!(await isFile(filePath))) return undefined;
      if (binary !== undefined && (await isBinaryFile(filePath)) !== binary) return undefined;

      return filePath;
    })
  );

  return files.filter((filePath): filePath is string => !!filePath);
};

export const getPaths = (dir: string, patterns: string[] = ['**/*']): string[] =>
  patterns.map(pattern => glob.sync(`${dir}/${pattern}`, GLOB_OPTIONS)).flat();

export const getHash = (data: string | Uint8Array): string => {
  const hash = crypto.createHash('sha256');

  return (typeof data === 'string' ? hash.update(data, 'utf8') : hash.update(data)).digest('hex');
};

export const getType = (filePath: string): FileType => {
  const extname = path.extname(filePath);
  const normalizedExtname = extname.substring(1).toLowerCase();
  let type;

  switch (true) {
    case normalizedExtname === 'json':
      type = FileType.JSON;
      break;
    case ['yaml', 'yml'].includes(normalizedExtname):
      type = FileType.YAML;
      break;
    case /\.[a-z]+ignore/i.test(path.basename(filePath, extname)):
      type = FileType.GLOB;
      break;
    default:
      type = FileType.Text;
      break;
  }

  return type;
};

export const writeFile = async (
  filePath: string,
  data: string | string[] | Uint8Array,
  executable = false
): Promise<void> => {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, Array.isArray(data) ? data.join('\n') : data, {
    mode: executable ? FileMode.Executable : FileMode.Default,
  });
};

export const copyFile = async (source: string, destination: string): Promise<FileStatus> => {
  const content = await fs.readFile(source);
  const currentContent = await readBinaryFile(destination);

  if (currentContent && getHash(currentContent) === getHash(content)) return FileStatus.Unchanged;

  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.copyFile(source, destination);

  return currentContent ? FileStatus.Updated : FileStatus.Created;
};

export const createArchive = async (
  dir: string,
  config: Pick<ISharedConfig, 'include' | 'executableFiles'>
): Promise<Buffer | undefined> => {
  const files = await filterFiles(getPaths(dir, config.include), true);
  const executableFiles = new Set(config.executableFiles ?? []);

  if (!files.length) return undefined;

  const archivedFiles: IArchivedFile[] = await Promise.all(
    files.sort().map(async filePath => {
      const content = await fs.readFile(filePath);

      return {
        path: path.relative(dir, filePath),
        content: content.toString('base64'),
        executable: executableFiles.has(path.relative(dir, filePath)),
        hash: getHash(content),
      };
    })
  );

  return gzipSync(JSON.stringify(archivedFiles));
};

export const extractArchive = async (
  archivePath: string | URL,
  outputDir = process.cwd(),
  onFile?: FileStatusHandler
): Promise<void> => {
  const content = await fs.readFile(archivePath);
  const files = JSON.parse(gunzipSync(content).toString('utf8')) as IArchivedFile[];

  await Promise.all(
    files.map(async file => {
      const filePath = path.resolve(outputDir, file.path);
      const currentContent = await readBinaryFile(filePath);

      if (currentContent && getHash(currentContent) === file.hash) {
        onFile?.(filePath, FileStatus.Unchanged);

        return;
      }

      await writeFile(filePath, Buffer.from(file.content, 'base64'), file.executable);
      onFile?.(filePath, currentContent ? FileStatus.Updated : FileStatus.Created);
    })
  );
};

export const createSnapshot = async (
  filePath: string,
  sharedDir: string,
  mergeRules: Map<string, IMergeRule>,
  executableFiles: Set<string>
): Promise<ISnapshot> => {
  const content = (await readFile(filePath)) ?? '';
  const relativePath = path.relative(sharedDir, filePath);
  const type = getType(filePath);
  const rule = mergeRules.get(relativePath);

  return {
    path: relativePath,
    hash: getHash(content),
    merge: [FileType.GLOB, FileType.Text].includes(type) && rule ? true : rule ?? false,
    executable: executableFiles.has(relativePath),
    type,
    content,
  };
};

export const createSnapshots = async (
  dir: string,
  config: Pick<ISharedConfig, 'include' | 'mergeRules' | 'executableFiles' | 'ignorePatterns'>
): Promise<ISnapshot[]> => {
  const files = await filterFiles(getPaths(dir, config.include), false);
  const mergeRules = new Map(
    Object.entries(config.mergeRules ?? {}).reduce(
      (acc, [key, value]) => {
        if (Array.isArray(value)) acc.push([key, value.filter(item => typeof item === 'string')]);
        if (value === null) acc.push([key, !value]);
        if (typeof value === 'boolean') acc.push([key, value]);

        return acc;
      },
      [] as [string, IMergeRule][]
    )
  );
  const executableFiles = new Set(config.executableFiles ?? []);
  const snapshots = await Promise.all(
    files
      .sort((a, b) => b.split('/').length - a.split('/').length || a.localeCompare(b))
      .map(filePath => createSnapshot(filePath, dir, mergeRules, executableFiles))
  );

  return [
    ...snapshots,
    ...Object.entries(config.ignorePatterns ?? {}).map(([filePath, rows]) => {
      const content = rows.join('\n');

      return {
        path: filePath,
        hash: getHash(content),
        merge: !!mergeRules.get(filePath),
        executable: executableFiles.has(filePath),
        type: FileType.GLOB,
        content,
      };
    }),
  ];
};

export const mergeFiles = (
  name: string,
  content: string,
  { type, merge: rules, content: snapshot }: ISnapshot
): string => {
  const excludes = Array.isArray(rules) ? new Set(rules) : undefined;
  let result;

  switch (type) {
    case FileType.GLOB:
      result = ignoreFileMerge(content, snapshot, { name });
      break;
    case FileType.JSON:
    case FileType.YAML:
      result = stringify(merge({ left: parse(content, type), right: parse(snapshot, type), excludes }), type);
      break;
    case FileType.Text:
    default:
      result = content;
      break;
  }

  return result;
};
