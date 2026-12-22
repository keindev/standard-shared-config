import { EntityName, type IScript, type ISnapshot } from './base.js';
import type { IPackageParams } from './package.js';

export interface IExtractionOptions {
  /** Package name */
  [EntityName.Name]?: string;
  /** Package parameters */
  [EntityName.Package]?: IPackageParams;
  /** List of package scripts */
  [EntityName.Scripts]?: IScript[];
  /** Configuration files snapshots */
  [EntityName.Snapshots]?: ISnapshot[];
}
