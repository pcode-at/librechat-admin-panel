import type { ConfigValue } from './config';

export interface ConfigDriftConflict {
  path: string;
  pastedValue: ConfigValue;
  configuredValue: ConfigValue;
}

export interface ConfigDriftAddition {
  path: string;
  value: ConfigValue;
}

export interface ConfigDriftResult {
  conflicts: ConfigDriftConflict[];
  additions: ConfigDriftAddition[];
  inSyncCount: number;
}

/** Which side of a conflict the user chose to keep in the merged result. */
export type ConflictSide = 'yours' | 'librechat';

export type ConflictResolutionMap = Record<string, ConflictSide>;

export interface ParseConfigYamlResult {
  success: boolean;
  error?: string;
  validationErrors?: { path: string; message: string }[];
  config: Record<string, ConfigValue> | null;
}
