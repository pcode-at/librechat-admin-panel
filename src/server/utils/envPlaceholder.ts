import type * as t from '@/types';

/**
 * LibreChat resolves `${ENV_VAR}` placeholders against `process.env` at config
 * load time (via `extractEnvVariable`) before schema validation. The admin
 * panel only manages the canonical config and does not — and should not — have
 * every deployment's environment variables set, so those placeholders would
 * otherwise fail format validators such as `z.string().url()`.
 *
 * To keep full structural validation while tolerating placeholders, every
 * string containing a `${...}` placeholder is swapped for a unique, schema-safe
 * sentinel (a valid URL, which also satisfies plain string constraints) before
 * validation, then restored verbatim afterwards.
 */
const ENV_VAR_PATTERN = /\$\{[^}]+\}/;

const SENTINEL_PREFIX = 'https://env-placeholder.invalid/';

export interface SanitizedConfig {
  sanitized: t.ConfigValue;
  placeholders: Map<string, string>;
}

function mapObject(
  node: { [key: string]: t.ConfigValue },
  transform: (value: t.ConfigValue) => t.ConfigValue,
): { [key: string]: t.ConfigValue } {
  const result: { [key: string]: t.ConfigValue } = {};
  for (const key of Object.keys(node)) {
    result[key] = transform(node[key]);
  }
  return result;
}

/**
 * Replaces every string holding a `${ENV_VAR}` placeholder with a unique
 * schema-safe sentinel, returning the sanitized config and the sentinel → original map.
 */
export function sanitizeEnvPlaceholders(value: t.ConfigValue): SanitizedConfig {
  const placeholders = new Map<string, string>();
  let counter = 0;

  const walk = (node: t.ConfigValue): t.ConfigValue => {
    if (typeof node === 'string') {
      if (!ENV_VAR_PATTERN.test(node)) return node;
      const sentinel = `${SENTINEL_PREFIX}${counter++}`;
      placeholders.set(sentinel, node);
      return sentinel;
    }
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === 'object') return mapObject(node, walk);
    return node;
  };

  return { sanitized: walk(value), placeholders };
}

/**
 * Restores original `${ENV_VAR}` placeholder strings by swapping each sentinel
 * back to its source value. Matching is by exact equality, since the sentinels
 * are not normalized by URL or string validators.
 */
export function restoreEnvPlaceholders(
  value: t.ConfigValue,
  placeholders: Map<string, string>,
): t.ConfigValue {
  if (placeholders.size === 0) return value;

  const walk = (node: t.ConfigValue): t.ConfigValue => {
    if (typeof node === 'string') return placeholders.get(node) ?? node;
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === 'object') return mapObject(node, walk);
    return node;
  };

  return walk(value);
}
