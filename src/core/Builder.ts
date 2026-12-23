import { existsSync, promises as fs } from 'fs';
import { ExportMap, Package } from 'package-json-helper';
import type { JSONObject, JSONValue } from 'package-json-helper/types/base';
import { PackageType } from 'package-json-helper/types/package';
import path from 'path';
import yaml from 'yaml';

import { EntityName } from '../types/base.js';
import type { INormalizedSharedConfig, ISharedConfig } from '../types/config.js';
import { OUTPUT_DIR, SHARED_DIR } from '../types/constants.js';
import { createArchive, createSnapshots, readFile, writeFile } from '../utils/file.js';
import { stringify } from '../utils/json.js';

const PARTS_DIR_NAME = 'parts';
const ARCHIVE_FILE_NAME = 'assets.gz';

export default class Builder {
  async build(configPath: string): Promise<void> {
    const { outputDir, sharedDir, ...config } = await this.readConfig(configPath);
    const pkg = new Package();

    await pkg.read();
    await this.createBinCallback(pkg, outputDir);

    const name = pkg.name ?? 'shared-config';
    const archive = await this.writeArchive(sharedDir, outputDir, config);
    const entities = (
      await Promise.all([
        this.writeScript(EntityName.Scripts, config.scripts, outputDir),
        this.writeScript(EntityName.Snapshots, config.snapshots, outputDir),
      ])
    ).filter(Boolean);
    const params = [
      ...entities,
      ...(archive ? [`archive: new URL("./${PARTS_DIR_NAME}/${ARCHIVE_FILE_NAME}", import.meta.url)`] : []),
      `package: ${stringify(config.package as JSONObject)}`,
      `name: "${name}"`,
    ];

    await writeFile(`${outputDir}/index.js`, [
      '/* --------------------------------------------------------------- */',
      '/* This file generated automatically                               */',
      '/* @see https://www.npmjs.com/package/standard-shared-config       */',
      '/* --------------------------------------------------------------- */',
      '',
      '/* eslint-disable */',
      "import SharedConfig from 'standard-shared-config'",
      ...entities.map(entity => `import ${entity} from './${PARTS_DIR_NAME}/${entity}.js'`),
      '',
      `await new SharedConfig().share("${sharedDir}", { ${params.join(', ')} });`,
    ]);
  }

  private async createBinCallback(pkg: Package, outputDir: string): Promise<void> {
    const indexPath = `./${path.join(outputDir, 'index.js')}`;

    await writeFile(`bin/${pkg.nameWithoutScope}.js`, ['#!/usr/bin/env node', `import '../${outputDir}/index.js';`]);

    if (pkg.exports) pkg.exports.map.set('.', indexPath);
    else pkg.exports = new ExportMap({ map: new Map([['.', indexPath]]) });

    pkg.type = PackageType.Module;
    pkg.bin.set(pkg.nameWithoutScope, `bin/${pkg.nameWithoutScope}.js`);
    await pkg.save();
  }

  private async readConfig(configPath: string): Promise<INormalizedSharedConfig> {
    const content = await readFile(configPath);
    const config: ISharedConfig = content ? yaml.parse(content) : {};
    const outputDir = config.outputDir ?? OUTPUT_DIR;
    const sharedDir = config.sharedDir ?? SHARED_DIR;
    const snapshots = await createSnapshots(sharedDir, config);

    return {
      snapshots,
      sharedDir,
      outputDir,
      scripts: Object.entries(config.scripts ?? {}),
      package: config.package ?? {},
    };
  }

  private async writeArchive(
    dir: string,
    outputDir: string,
    config: Pick<ISharedConfig, 'include' | 'executableFiles'>
  ): Promise<boolean> {
    const filePath = `${outputDir}/${PARTS_DIR_NAME}/${ARCHIVE_FILE_NAME}`;
    const archive = await createArchive(dir, config);

    if (archive) await writeFile(filePath, archive);
    else if (existsSync(filePath)) await fs.unlink(filePath);

    return !!archive;
  }

  private async writeScript<T>(name: EntityName, values: T[], outputDir: string): Promise<string> {
    const filePath = `${outputDir}/${PARTS_DIR_NAME}/${name}.js`;

    if (values.length) {
      await writeFile(filePath, [
        '/* eslint-disable */',
        '/* prettier-ignore */',
        `export default ${stringify(values as JSONValue[])}`,
      ]);
    } else {
      if (existsSync(filePath)) await fs.unlink(filePath);
    }

    return values.length ? name : '';
  }
}
