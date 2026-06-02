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
 * become conflicts. A merged result is only produced when there are no
 * conflicts — otherwise the conflicts must be resolved in the pasted YAML.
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

  if (conflicts.length > 0) {
    return { conflicts, additions, inSyncCount, merged: null };
  }

  const mergedFlat: t.FlatConfigMap = { ...flatPasted };
  for (const addition of additions) {
    mergedFlat[addition.path] = addition.value;
  }
  return { conflicts, additions, inSyncCount, merged: unflattenObject(mergedFlat) };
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
