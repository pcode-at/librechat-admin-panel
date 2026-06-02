import yaml from 'js-yaml';
import { Link } from '@tanstack/react-router';
import { Badge, Button, Icon } from '@clickhouse/click-ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import type * as t from '@/types';
import { baseConfigOptions, parseConfigYamlFn, importBaseConfigFn } from '@/server';
import {
  computeConfigDrift,
  buildMergedConfig,
  buildConfiguredValues,
  normalizeImportConfig,
  cn,
} from '@/utils';
import { useLocalize, useCapabilities } from '@/hooks';
import { SystemCapabilities } from '@/constants';

function formatValue(value: t.ConfigValue): string {
  if (value === undefined || value === null) return '—';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number' || typeof value === 'string') return String(value);
  try {
    return yaml.dump(value, { lineWidth: -1 }).trimEnd();
  } catch {
    return String(value);
  }
}

export function ConfigDiffPage() {
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const { hasCapability } = useCapabilities();
  const canManageConfig = hasCapability(SystemCapabilities.MANAGE_CONFIGS);
  const { data: baseConfigData } = useQuery(baseConfigOptions);

  const [yamlText, setYamlText] = useState('');
  const [fileName, setFileName] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [validationErrors, setValidationErrors] = useState<t.ImportValidationError[]>();
  const [result, setResult] = useState<t.ConfigDriftResult | null>(null);
  const [parsedConfig, setParsedConfig] = useState<Record<string, t.ConfigValue> | null>(null);
  const [resolutions, setResolutions] = useState<t.ConflictResolutionMap>({});
  const [copied, setCopied] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyResult, setApplyResult] = useState<{ ok: boolean; message: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(copyTimer.current), []);

  const configuredValues = useMemo(
    () =>
      buildConfiguredValues(
        baseConfigData?.config ?? null,
        baseConfigData?.dbOverrides,
        baseConfigData?.configuredFromBase,
      ),
    [baseConfigData],
  );

  const merged = useMemo(() => {
    if (!result || !parsedConfig) return null;
    return buildMergedConfig(parsedConfig, result.additions, result.conflicts, resolutions);
  }, [result, parsedConfig, resolutions]);

  const mergedYaml = useMemo(() => {
    if (!merged) return '';
    return yaml.dump(merged, { lineWidth: -1, sortKeys: true }).trimEnd();
  }, [merged]);

  const resolvedCount = useMemo(() => {
    if (!result) return 0;
    return result.conflicts.filter((c) => resolutions[c.path]).length;
  }, [result, resolutions]);

  const resetResult = useCallback(() => {
    setError(undefined);
    setValidationErrors(undefined);
    setResult(null);
    setParsedConfig(null);
    setResolutions({});
    setApplyResult(null);
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    resetResult();
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result;
      if (typeof text === 'string') setYamlText(text);
    };
    reader.onerror = () => setError(localize('com_config_import_error'));
    reader.readAsText(file);
  };

  const handleCompare = useCallback(async () => {
    const trimmed = yamlText.trim();
    if (!trimmed) return;

    setLoading(true);
    resetResult();

    try {
      const parsed = await parseConfigYamlFn({ data: { yamlContent: trimmed } });
      if (!parsed.success || !parsed.config) {
        setError(parsed.error ?? localize('com_config_import_error'));
        if (parsed.validationErrors) {
          setValidationErrors(parsed.validationErrors as t.ImportValidationError[]);
        }
        return;
      }
      setParsedConfig(parsed.config);
      setResult(computeConfigDrift(parsed.config, configuredValues));
    } catch (err) {
      setError(err instanceof Error ? err.message : localize('com_config_import_error'));
    } finally {
      setLoading(false);
    }
  }, [yamlText, configuredValues, localize, resetResult]);

  const handleResolve = useCallback((path: string, side: t.ConflictSide) => {
    setResolutions((prev) => ({ ...prev, [path]: side }));
    setApplyResult(null);
  }, []);

  const handleResolveAll = useCallback(
    (side: t.ConflictSide) => {
      if (!result) return;
      setResolutions((prev) => {
        const next = { ...prev };
        for (const c of result.conflicts) next[c.path] = side;
        return next;
      });
      setApplyResult(null);
    },
    [result],
  );

  const handleCopy = useCallback(async () => {
    if (!mergedYaml) return;
    try {
      await navigator.clipboard.writeText(mergedYaml);
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(localize('com_config_drift_copy_failed'));
    }
  }, [mergedYaml, localize]);

  const handleDownload = useCallback(() => {
    if (!mergedYaml) return;
    const blob = new Blob([`${mergedYaml}\n`], { type: 'application/x-yaml' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'librechat.yaml';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }, [mergedYaml]);

  const handleApply = useCallback(async () => {
    if (!merged) return;
    if (!window.confirm(localize('com_config_drift_apply_confirm'))) return;
    setApplying(true);
    setApplyResult(null);
    try {
      await importBaseConfigFn({ data: { config: normalizeImportConfig(merged) } });
      await queryClient.invalidateQueries({ queryKey: ['baseConfig'] });
      setApplyResult({ ok: true, message: localize('com_config_drift_apply_success') });
    } catch (err) {
      setApplyResult({
        ok: false,
        message: err instanceof Error ? err.message : localize('com_config_drift_apply_error'),
      });
    } finally {
      setApplying(false);
    }
  }, [merged, localize, queryClient]);

  const hasContent = yamlText.trim().length > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="mx-auto w-full max-w-6xl px-6 py-6">
        <Link
          to="/configuration"
          className="inline-flex items-center gap-1 text-sm text-(--cui-color-text-muted) no-underline transition-colors hover:text-(--cui-color-text-default)"
        >
          <span aria-hidden="true">
            <Icon name="chevron-left" size="sm" />
          </span>
          {localize('com_config_drift_back')}
        </Link>

        <h1 className="mt-3 text-xl font-semibold text-(--cui-color-title-default)">
          {localize('com_config_drift_title')}
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-(--cui-color-text-muted)">
          {localize('com_config_drift_desc')}
        </p>

        <div className="mt-6 grid items-start gap-4 lg:grid-cols-2">
          <section className="flex flex-col gap-3 lg:sticky lg:top-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-(--cui-color-text-default)">
                {localize('com_config_drift_input_label')}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".yaml,.yml"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex cursor-pointer items-center gap-1.5 rounded-md border border-(--cui-color-stroke-default) bg-transparent px-2.5 py-1 text-xs text-(--cui-color-text-muted) transition-colors hover:bg-(--cui-color-background-hover) hover:text-(--cui-color-text-default)"
              >
                <span aria-hidden="true">
                  <Icon name="upload" size="xs" />
                </span>
                {fileName ?? localize('com_config_import_upload')}
              </button>
            </div>

            <textarea
              value={yamlText}
              onChange={(e) => {
                setYamlText(e.target.value);
                if (error || validationErrors || result) resetResult();
              }}
              aria-label={localize('com_config_drift_input_label')}
              placeholder={localize('com_config_import_paste_placeholder')}
              rows={24}
              className="config-input config-input-mono w-full resize-y"
              spellCheck={false}
            />

            <div className="flex justify-end">
              <Button
                type="primary"
                label={loading ? localize('com_ui_loading') : localize('com_config_drift_compare')}
                iconLeft={loading ? 'loading-animated' : undefined}
                onClick={handleCompare}
                disabled={!hasContent || loading}
              />
            </div>
          </section>

          <section className="flex flex-col gap-3">
            <ResultPanel
              error={error}
              validationErrors={validationErrors}
              result={result}
              resolutions={resolutions}
              resolvedCount={resolvedCount}
              onResolve={handleResolve}
              onResolveAll={handleResolveAll}
              merged={merged}
              mergedYaml={mergedYaml}
              copied={copied}
              onCopy={handleCopy}
              onDownload={handleDownload}
              canManageConfig={canManageConfig}
              applying={applying}
              applyResult={applyResult}
              onApply={handleApply}
            />
          </section>
        </div>
      </div>
    </div>
  );
}

interface ResultPanelProps {
  error?: string;
  validationErrors?: t.ImportValidationError[];
  result: t.ConfigDriftResult | null;
  resolutions: t.ConflictResolutionMap;
  resolvedCount: number;
  onResolve: (path: string, side: t.ConflictSide) => void;
  onResolveAll: (side: t.ConflictSide) => void;
  merged: Record<string, t.ConfigValue> | null;
  mergedYaml: string;
  copied: boolean;
  onCopy: () => void;
  onDownload: () => void;
  canManageConfig: boolean;
  applying: boolean;
  applyResult: { ok: boolean; message: string } | null;
  onApply: () => void;
}

function ResultPanel({
  error,
  validationErrors,
  result,
  resolutions,
  resolvedCount,
  onResolve,
  onResolveAll,
  merged,
  mergedYaml,
  copied,
  onCopy,
  onDownload,
  canManageConfig,
  applying,
  applyResult,
  onApply,
}: ResultPanelProps) {
  const localize = useLocalize();

  if (error) {
    return (
      <div
        className="flex flex-col gap-1 rounded-lg bg-[rgba(220,38,38,0.1)] px-3 py-2"
        role="alert"
      >
        <span className="text-sm font-medium text-(--cui-color-text-danger)">{error}</span>
        {validationErrors && validationErrors.length > 0 && (
          <ul className="m-0 max-h-48 list-none overflow-auto p-0 text-xs text-(--cui-color-text-danger)">
            {validationErrors.slice(0, 20).map((ve, i) => (
              <li key={`${ve.path}-${i}`} className="py-0.5">
                <code>{ve.path}</code>: {ve.message}
              </li>
            ))}
            {validationErrors.length > 20 && (
              <li className="py-0.5 opacity-70">
                {localize('com_config_validation_more', {
                  count: String(validationErrors.length - 20),
                })}
              </li>
            )}
          </ul>
        )}
      </div>
    );
  }

  if (!result) {
    return (
      <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-(--cui-color-stroke-default) p-6 text-center">
        <span aria-hidden="true" className="text-(--cui-color-text-muted)">
          <Icon name="information" size="md" />
        </span>
        <p className="text-sm text-(--cui-color-text-muted)">
          {localize('com_config_drift_empty_state')}
        </p>
      </div>
    );
  }

  const conflictCount = result.conflicts.length;

  return (
    <div className="flex flex-col gap-3">
      <StatusBanner
        conflictCount={conflictCount}
        resolvedCount={resolvedCount}
        additionCount={result.additions.length}
        inSyncCount={result.inSyncCount}
      />

      {conflictCount > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-(--cui-color-text-muted) uppercase">
              {localize('com_config_drift_conflicts_title')}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onResolveAll('yours')}
                className="cursor-pointer rounded-md px-2 py-0.5 text-xs text-(--cui-color-text-muted) transition-colors hover:bg-(--cui-color-background-hover) hover:text-(--cui-color-text-default)"
              >
                {localize('com_config_drift_keep_all_yours')}
              </button>
              <button
                type="button"
                onClick={() => onResolveAll('librechat')}
                className="cursor-pointer rounded-md px-2 py-0.5 text-xs text-(--cui-color-text-muted) transition-colors hover:bg-(--cui-color-background-hover) hover:text-(--cui-color-text-default)"
              >
                {localize('com_config_drift_keep_all_librechat')}
              </button>
            </div>
          </div>
          {result.conflicts.map((conflict) => (
            <ConflictCard
              key={conflict.path}
              conflict={conflict}
              choice={resolutions[conflict.path]}
              onResolve={onResolve}
            />
          ))}
        </div>
      )}

      {result.additions.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold tracking-wide text-(--cui-color-text-muted) uppercase">
            {localize('com_config_drift_additions_title')}
          </span>
          <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto rounded-lg border border-(--cui-color-stroke-default) bg-(--cui-color-background-muted) p-2">
            {result.additions.map((addition) => (
              <div key={addition.path} className="flex flex-col gap-0.5 px-1 py-0.5">
                <span className="font-mono text-xs font-medium text-(--cui-color-text-default)">
                  {addition.path}
                </span>
                <code className="block font-mono text-[11px] leading-snug whitespace-pre-wrap text-(--cui-color-text-muted)">
                  {formatValue(addition.value)}
                </code>
              </div>
            ))}
          </div>
        </div>
      )}

      {merged && mergedYaml ? (
        <MergedOutput
          mergedYaml={mergedYaml}
          copied={copied}
          onCopy={onCopy}
          onDownload={onDownload}
          canManageConfig={canManageConfig}
          applying={applying}
          applyResult={applyResult}
          onApply={onApply}
        />
      ) : (
        <div className="rounded-lg border border-dashed border-(--cui-color-stroke-default) px-3 py-4 text-center text-xs text-(--cui-color-text-muted)">
          {localize('com_config_drift_resolve_to_merge', {
            remaining: conflictCount - resolvedCount,
          })}
        </div>
      )}
    </div>
  );
}

function StatusBanner({
  conflictCount,
  resolvedCount,
  additionCount,
  inSyncCount,
}: {
  conflictCount: number;
  resolvedCount: number;
  additionCount: number;
  inSyncCount: number;
}) {
  const localize = useLocalize();
  const allResolved = conflictCount === 0 || resolvedCount === conflictCount;
  const driftLabel =
    additionCount === 1
      ? localize('com_config_drift_addition_count', { count: additionCount })
      : localize('com_config_drift_addition_count_plural', { count: additionCount });

  if (!allResolved) {
    return (
      <div className="flex flex-col gap-1 rounded-lg bg-[rgba(220,38,38,0.1)] px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="text-(--cui-color-text-danger)">
            <Icon name="warning" size="sm" />
          </span>
          <span className="text-sm font-medium text-(--cui-color-text-danger)">
            {localize('com_config_drift_conflict_progress', {
              resolved: resolvedCount,
              total: conflictCount,
            })}
          </span>
        </div>
        <p className="text-xs text-(--cui-color-text-danger)">
          {localize('com_config_drift_conflict_desc')}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[rgba(34,197,94,0.1)] px-3 py-2.5">
      <span aria-hidden="true" className="text-(--cui-color-text-success)">
        <Icon name="check" size="sm" />
      </span>
      <span className="text-sm font-medium text-(--cui-color-text-default)">
        {additionCount === 0 && conflictCount === 0
          ? localize('com_config_drift_in_sync')
          : localize('com_config_drift_ready')}
      </span>
      <Badge text={driftLabel} state="default" size="sm" />
      {inSyncCount > 0 && (
        <span className="text-xs text-(--cui-color-text-muted)">
          {localize('com_config_drift_in_sync_count', { count: inSyncCount })}
        </span>
      )}
    </div>
  );
}

function ConflictCard({
  conflict,
  choice,
  onResolve,
}: {
  conflict: t.ConfigDriftConflict;
  choice?: t.ConflictSide;
  onResolve: (path: string, side: t.ConflictSide) => void;
}) {
  const localize = useLocalize();

  return (
    <div
      className={cn(
        'rounded-lg border bg-(--cui-color-background-muted)',
        choice ? 'border-(--cui-color-stroke-default)' : 'border-(--cui-color-text-danger)/40',
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-(--cui-color-stroke-default) px-3 py-2">
        <span className="font-mono text-xs font-medium text-(--cui-color-text-default)">
          {conflict.path}
        </span>
        {choice && (
          <span aria-hidden="true" className="text-(--cui-color-text-success)">
            <Icon name="check" size="xs" />
          </span>
        )}
      </div>
      <div className="flex flex-col gap-2 p-2 sm:flex-row">
        <ConflictOption
          label={localize('com_config_drift_your_yaml')}
          value={conflict.pastedValue}
          selected={choice === 'yours'}
          onSelect={() => onResolve(conflict.path, 'yours')}
        />
        <ConflictOption
          label={localize('com_config_drift_librechat')}
          value={conflict.configuredValue}
          selected={choice === 'librechat'}
          onSelect={() => onResolve(conflict.path, 'librechat')}
        />
      </div>
    </div>
  );
}

function ConflictOption({
  label,
  value,
  selected,
  onSelect,
}: {
  label: string;
  value: t.ConfigValue;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'flex min-w-0 flex-1 cursor-pointer flex-col gap-1 rounded-md border px-2.5 py-2 text-left transition-colors',
        selected
          ? 'border-(--cui-color-accent) bg-(--cui-color-background-hover)'
          : 'border-(--cui-color-stroke-default) bg-transparent hover:bg-(--cui-color-background-hover)',
      )}
    >
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className={cn(
            'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border',
            selected
              ? 'border-(--cui-color-accent) text-(--cui-color-accent)'
              : 'border-(--cui-color-stroke-default)',
          )}
        >
          {selected && <span className="h-1.5 w-1.5 rounded-full bg-(--cui-color-accent)" />}
        </span>
        <span className="text-[10px] font-semibold tracking-wide text-(--cui-color-text-muted) uppercase">
          {label}
        </span>
      </span>
      <code className="block max-h-40 overflow-auto font-mono text-[11px] leading-snug whitespace-pre-wrap text-(--cui-color-text-default)">
        {formatValue(value)}
      </code>
    </button>
  );
}

function MergedOutput({
  mergedYaml,
  copied,
  onCopy,
  onDownload,
  canManageConfig,
  applying,
  applyResult,
  onApply,
}: {
  mergedYaml: string;
  copied: boolean;
  onCopy: () => void;
  onDownload: () => void;
  canManageConfig: boolean;
  applying: boolean;
  applyResult: { ok: boolean; message: string } | null;
  onApply: () => void;
}) {
  const localize = useLocalize();

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold tracking-wide text-(--cui-color-text-muted) uppercase">
          {localize('com_config_drift_merged_title')}
        </span>
        <div className="flex items-center gap-2">
          <Button
            type="secondary"
            label={copied ? localize('com_config_drift_copied') : localize('com_config_drift_copy')}
            iconLeft={copied ? 'check' : 'copy'}
            onClick={onCopy}
          />
          <Button
            type="secondary"
            label={localize('com_config_drift_download')}
            iconLeft="download"
            onClick={onDownload}
          />
          {canManageConfig && (
            <Button
              type="primary"
              label={
                applying
                  ? localize('com_config_drift_applying')
                  : localize('com_config_drift_apply')
              }
              iconLeft={applying ? 'loading-animated' : undefined}
              onClick={onApply}
              disabled={applying}
            />
          )}
        </div>
      </div>

      {applyResult && (
        <div
          role="status"
          className={cn(
            'flex items-center gap-2 rounded-lg px-3 py-2 text-sm',
            applyResult.ok
              ? 'bg-[rgba(34,197,94,0.1)] text-(--cui-color-text-default)'
              : 'bg-[rgba(220,38,38,0.1)] text-(--cui-color-text-danger)',
          )}
        >
          <span aria-hidden="true">
            <Icon name={applyResult.ok ? 'check' : 'warning'} size="sm" />
          </span>
          {applyResult.message}
        </div>
      )}

      <pre
        className={cn(
          'm-0 max-h-128 overflow-auto rounded-lg border border-(--cui-color-stroke-default)',
          'bg-(--cui-color-background-muted) p-3 font-mono text-[11px] leading-snug text-(--cui-color-text-default)',
        )}
      >
        {mergedYaml}
      </pre>
    </div>
  );
}
