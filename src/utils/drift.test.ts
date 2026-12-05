import { describe, it, expect } from 'vitest';
import { computeConfigDrift, buildMergedConfig, buildConfiguredValues } from './drift';

describe('computeConfigDrift', () => {
  it('reports configured paths missing from the pasted config as additions', () => {
    const pasted = { version: '1.2.0', cache: true };
    const configured = { version: '1.2.0', 'registration.allowedDomains': ['example.com'] };

    const result = computeConfigDrift(pasted, configured);

    expect(result.conflicts).toEqual([]);
    expect(result.inSyncCount).toBe(1);
    expect(result.additions).toEqual([
      { path: 'registration.allowedDomains', value: ['example.com'] },
    ]);
  });

  it('flags differing values as conflicts', () => {
    const pasted = { 'interface.modelSelect': true };
    const configured = { 'interface.modelSelect': false };

    const result = computeConfigDrift(pasted, configured);

    expect(result.additions).toEqual([]);
    expect(result.conflicts).toEqual([
      { path: 'interface.modelSelect', pastedValue: true, configuredValue: false },
    ]);
  });

  it('treats deeply equal object/array values as in sync', () => {
    const pasted = { 'registration.allowedDomains': ['a.com', 'b.com'] };
    const configured = { 'registration.allowedDomains': ['a.com', 'b.com'] };

    const result = computeConfigDrift(pasted, configured);

    expect(result.inSyncCount).toBe(1);
    expect(result.conflicts).toEqual([]);
    expect(result.additions).toEqual([]);
  });

  it('sorts conflicts and additions by path', () => {
    const pasted = { 'b.x': 1, 'a.x': 1 };
    const configured = { 'z.add': 1, 'a.add': 1, 'b.x': 2, 'a.x': 2 };

    const result = computeConfigDrift(pasted, configured);

    expect(result.conflicts.map((c) => c.path)).toEqual(['a.x', 'b.x']);
    expect(result.additions.map((a) => a.path)).toEqual(['a.add', 'z.add']);
  });
});

describe('buildMergedConfig', () => {
  it('folds additions into the pasted config when there are no conflicts', () => {
    const pasted = { version: '1.2.0', cache: true };
    const additions = [{ path: 'registration.allowedDomains', value: ['example.com'] }];

    const merged = buildMergedConfig(pasted, additions, [], {});

    expect(merged).toEqual({
      version: '1.2.0',
      cache: true,
      registration: { allowedDomains: ['example.com'] },
    });
  });

  it('returns null while any conflict is unresolved', () => {
    const conflicts = [
      { path: 'interface.modelSelect', pastedValue: true, configuredValue: false },
    ];

    expect(buildMergedConfig({ 'interface.modelSelect': true }, [], conflicts, {})).toBeNull();
  });

  it('applies the chosen side per conflict', () => {
    const pasted = { 'a.x': 1, 'b.y': 'mine' };
    const conflicts = [
      { path: 'a.x', pastedValue: 1, configuredValue: 2 },
      { path: 'b.y', pastedValue: 'mine', configuredValue: 'theirs' },
    ];

    const merged = buildMergedConfig(pasted, [], conflicts, { 'a.x': 'librechat', 'b.y': 'yours' });

    expect(merged).toEqual({ a: { x: 2 }, b: { y: 'mine' } });
  });
});

describe('buildConfiguredValues', () => {
  it('collects configured base paths and merges db overrides with precedence', () => {
    const config = { version: '1.0', registration: { socialLogins: ['google'] } };
    const dbOverrides = { registration: { socialLogins: ['github'] }, cache: false };
    const configuredFromBase = ['version', 'registration.socialLogins'];

    const result = buildConfiguredValues(config, dbOverrides, configuredFromBase);

    expect(result).toEqual({
      version: '1.0',
      'registration.socialLogins': ['github'],
      cache: false,
    });
  });

  it('ignores empty, null and undefined override values', () => {
    const result = buildConfiguredValues(null, { a: '', b: null }, undefined);
    expect(result).toEqual({});
  });
});
