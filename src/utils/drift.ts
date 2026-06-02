import type * as t from '@/types';
import { flattenObject, unflattenObject } from './format';

function valuesEqual(a: t.ConfigValue, b: t.ConfigValue): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Compares a pasted config against the values currently configured in
 * LibreChat. Configured leaf paths absent from the pasted config become
 * additions (the drift); paths present on both sides with differing values
 * become conflicts that must be resolved before a merge can be produced.
 */
export function computeConfigDrift(
  pasted: Record<string, t.ConfigValue>,
  configuredValues: t.FlatConfigMap,
): t.ConfigDriftResult {
  const flatPasted = flattenObject(pasted);
  const conflicts: t.ConfigDriftConflict[] = [];
  const additions: t.ConfigDriftAddition[] = [];
  let inSyncCount = 0;

  for (const [path, configuredValue] of Object.entries(configuredValues)) {
    if (!(path in flatPasted)) {
      additions.push({ path, value: configuredValue });
      continue;
    }
    if (valuesEqual(flatPasted[path], configuredValue)) {
      inSyncCount += 1;
      continue;
    }
    conflicts.push({ path, pastedValue: flatPasted[path], configuredValue });
  }

  conflicts.sort((a, b) => a.path.localeCompare(b.path));
  additions.sort((a, b) => a.path.localeCompare(b.path));

  return { conflicts, additions, inSyncCount };
}

/**
 * Builds the merged config from the pasted config, the drift additions and
 * the per-conflict resolutions. Returns null while any conflict is still
 * unresolved — a merge is only valid once every conflict has a chosen side.
 */
export function buildMergedConfig(
  pasted: Record<string, t.ConfigValue>,
  additions: t.ConfigDriftAddition[],
  conflicts: t.ConfigDriftConflict[],
  resolutions: t.ConflictResolutionMap,
): Record<string, t.ConfigValue> | null {
  const flat = flattenObject(pasted);
  for (const addition of additions) {
    flat[addition.path] = addition.value;
  }
  for (const conflict of conflicts) {
    const choice = resolutions[conflict.path];
    if (!choice) return null;
    flat[conflict.path] = choice === 'librechat' ? conflict.configuredValue : conflict.pastedValue;
  }
  return unflattenObject(flat);
}

/**
 * Builds the map of leaf paths to values that are currently configured in
 * LibreChat (file overrides that differ from schema defaults, plus DB
 * overrides from the admin panel). DB overrides take precedence.
 */
export function buildConfiguredValues(
  config: Record<string, t.ConfigValue> | null,
  dbOverrides: Record<string, t.ConfigValue> | undefined,
  configuredFromBase: string[] | undefined,
): t.FlatConfigMap {
  const result: t.FlatConfigMap = {};
  if (config && configuredFromBase) {
    const flatConfig = flattenObject(config);
    for (const path of configuredFromBase) {
      if (path in flatConfig) result[path] = flatConfig[path];
    }
  }
  if (dbOverrides) {
    const flatOverrides = flattenObject(dbOverrides);
    for (const [path, value] of Object.entries(flatOverrides)) {
      if (value === null || value === undefined || value === '') continue;
      result[path] = value;
    }
  }
  return result;
}
