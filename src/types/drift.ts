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
  /** Null whenever there are conflicts — a merged result is only produced
   *  once every conflicting field is resolved in the pasted YAML. */
  merged: Record<string, ConfigValue> | null;
}

export interface ParseConfigYamlResult {
  success: boolean;
  error?: string;
  validationErrors?: { path: string; message: string }[];
  config: Record<string, ConfigValue> | null;
}
