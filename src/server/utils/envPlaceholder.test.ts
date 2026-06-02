import { describe, expect, it } from 'vitest';
import { configSchema } from 'librechat-data-provider';
import type * as t from '@/types';
import { sanitizeEnvPlaceholders, restoreEnvPlaceholders } from './envPlaceholder';

describe('sanitizeEnvPlaceholders', () => {
  it('replaces env placeholders with unique sentinels and records the originals', () => {
    const config: t.ConfigValue = {
      mcpServers: {
        posts: {
          type: 'sse',
          url: '${MASTRA_INTERNAL_URL}',
          headers: { Authorization: 'Bearer ${MASTRA_API_KEY}' },
        },
      },
    };

    const { sanitized, placeholders } = sanitizeEnvPlaceholders(config);
    const server = (sanitized as { mcpServers: { posts: Record<string, t.ConfigValue> } })
      .mcpServers.posts;

    expect(server.url).not.toContain('${');
    expect(placeholders.get(server.url as string)).toBe('${MASTRA_INTERNAL_URL}');
    expect([...placeholders.values()]).toContain('Bearer ${MASTRA_API_KEY}');
  });

  it('leaves placeholder-free strings untouched and records nothing', () => {
    const config: t.ConfigValue = { version: '1.2.3', cache: true, count: 5 };

    const { sanitized, placeholders } = sanitizeEnvPlaceholders(config);

    expect(sanitized).toEqual(config);
    expect(placeholders.size).toBe(0);
  });

  it('handles placeholders embedded inside a larger string', () => {
    const { sanitized, placeholders } = sanitizeEnvPlaceholders('${BASE_URL}/api/sse');

    expect(sanitized).not.toContain('${');
    expect(placeholders.get(sanitized as string)).toBe('${BASE_URL}/api/sse');
  });
});

describe('restoreEnvPlaceholders', () => {
  it('round-trips a config back to its original placeholders', () => {
    const config: t.ConfigValue = {
      endpoints: ['${A}', 'static', '${B}/path'],
      nested: { key: '${SECRET}', flag: false },
    };

    const { sanitized, placeholders } = sanitizeEnvPlaceholders(config);
    const restored = restoreEnvPlaceholders(sanitized, placeholders);

    expect(sanitized).not.toEqual(config);
    expect(restored).toEqual(config);
  });

  it('returns the value unchanged when there are no placeholders', () => {
    const value: t.ConfigValue = { a: 1, b: ['x'] };

    expect(restoreEnvPlaceholders(value, new Map())).toEqual(value);
  });
});

describe('integration with the real LibreChat configSchema', () => {
  const placeholderConfig: t.ConfigValue = {
    version: '1.0.0',
    mcpServers: {
      posts: {
        type: 'sse',
        url: '${MASTRA_INTERNAL_URL}',
        headers: { Authorization: 'Bearer ${MASTRA_API_KEY}' },
        timeout: 30000,
      },
    },
  };

  it('cannot validate the raw placeholder url because env resolution leaves it literal', () => {
    expect(() => configSchema.safeParse(placeholderConfig)).toThrow(/MASTRA_INTERNAL_URL/);
  });

  it('accepts the sanitized config and restores the placeholder after validation', () => {
    const { sanitized, placeholders } = sanitizeEnvPlaceholders(placeholderConfig);
    const result = configSchema.safeParse(sanitized);

    expect(result.success).toBe(true);
    if (!result.success) return;

    const restored = restoreEnvPlaceholders(result.data as t.ConfigValue, placeholders);
    const server = (restored as { mcpServers: { posts: Record<string, t.ConfigValue> } })
      .mcpServers.posts;

    expect(server.url).toBe('${MASTRA_INTERNAL_URL}');
    expect((server.headers as Record<string, string>).Authorization).toBe(
      'Bearer ${MASTRA_API_KEY}',
    );
  });
});
