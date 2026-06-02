import yaml from 'js-yaml';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button, Icon } from '@clickhouse/click-ui';
import { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import type * as t from '@/types';
import { baseConfigOptions, parseConfigYamlFn } from '@/server';
import { computeConfigDrift, buildConfiguredValues, cn } from '@/utils';
import { useLocalize } from '@/hooks';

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
  const { data: baseConfigData } = useQuery(baseConfigOptions);

  const [yamlText, setYamlText] = useState('');
  const [fileName, setFileName] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [validationErrors, setValidationErrors] = useState<t.ImportValidationError[]>();
  const [result, setResult] = useState<t.ConfigDriftResult | null>(null);
  const [copied, setCopied] = useState(false);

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

  const mergedYaml = useMemo(() => {
    if (!result?.merged) return '';
    return yaml.dump(result.merged, { lineWidth: -1, sortKeys: true }).trimEnd();
  }, [result]);

  const resetResult = useCallback(() => {
    setError(undefined);
    setValidationErrors(undefined);
    setResult(null);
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
      setResult(computeConfigDrift(parsed.config, configuredValues));
    } catch (err) {
      setError(err instanceof Error ? err.message : localize('com_config_import_error'));
    } finally {
      setLoading(false);
    }
  }, [yamlText, configuredValues, localize, resetResult]);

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

        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <section className="flex flex-col gap-3">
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
              mergedYaml={mergedYaml}
              copied={copied}
              onCopy={handleCopy}
            />
          </section>
        </div>
      </div>
    </div>
  );
}

function ResultPanel({
  error,
  validationErrors,
  result,
  mergedYaml,
  copied,
  onCopy,
}: {
  error?: string;
  validationErrors?: t.ImportValidationError[];
  result: t.ConfigDriftResult | null;
  mergedYaml: string;
  copied: boolean;
  onCopy: () => void;
}) {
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

  if (result.conflicts.length > 0) {
    return <ConflictView conflicts={result.conflicts} />;
  }

  return (
    <MergeView
      additions={result.additions}
      inSyncCount={result.inSyncCount}
      mergedYaml={mergedYaml}
      copied={copied}
      onCopy={onCopy}
    />
  );
}

function ConflictView({ conflicts }: { conflicts: t.ConfigDriftConflict[] }) {
  const localize = useLocalize();
  const countLabel =
    conflicts.length === 1
      ? localize('com_config_drift_conflict_count', { count: conflicts.length })
      : localize('com_config_drift_conflict_count_plural', { count: conflicts.length });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1 rounded-lg bg-[rgba(220,38,38,0.1)] px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="text-(--cui-color-text-danger)">
            <Icon name="warning" size="sm" />
          </span>
          <span className="text-sm font-medium text-(--cui-color-text-danger)">{countLabel}</span>
        </div>
        <p className="text-xs text-(--cui-color-text-danger)">
          {localize('com_config_drift_conflict_desc')}
        </p>
      </div>

      <div className="flex max-h-128 flex-col gap-2 overflow-y-auto pr-1">
        {conflicts.map((conflict) => (
          <div
            key={conflict.path}
            className="rounded-lg border border-(--cui-color-stroke-default) bg-(--cui-color-background-muted)"
          >
            <div className="border-b border-(--cui-color-stroke-default) px-3 py-2">
              <span className="font-mono text-xs font-medium text-(--cui-color-text-default)">
                {conflict.path}
              </span>
            </div>
            <div className="flex flex-col divide-y divide-(--cui-color-stroke-default)">
              <ValueRow
                label={localize('com_config_drift_your_yaml')}
                value={conflict.pastedValue}
                emphasize
              />
              <ValueRow
                label={localize('com_config_drift_librechat')}
                value={conflict.configuredValue}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function MergeView({
  additions,
  inSyncCount,
  mergedYaml,
  copied,
  onCopy,
}: {
  additions: t.ConfigDriftAddition[];
  inSyncCount: number;
  mergedYaml: string;
  copied: boolean;
  onCopy: () => void;
}) {
  const localize = useLocalize();
  const driftLabel =
    additions.length === 1
      ? localize('com_config_drift_addition_count', { count: additions.length })
      : localize('com_config_drift_addition_count_plural', { count: additions.length });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[rgba(34,197,94,0.1)] px-3 py-2.5">
        <span aria-hidden="true" className="text-(--cui-color-text-success)">
          <Icon name="check" size="sm" />
        </span>
        <span className="text-sm font-medium text-(--cui-color-text-default)">
          {additions.length === 0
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

      {additions.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold tracking-wide text-(--cui-color-text-muted) uppercase">
            {localize('com_config_drift_additions_title')}
          </span>
          <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto rounded-lg border border-(--cui-color-stroke-default) bg-(--cui-color-background-muted) p-2">
            {additions.map((addition) => (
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

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wide text-(--cui-color-text-muted) uppercase">
            {localize('com_config_drift_merged_title')}
          </span>
          <Button
            type="secondary"
            label={copied ? localize('com_config_drift_copied') : localize('com_config_drift_copy')}
            iconLeft={copied ? 'check' : 'copy'}
            onClick={onCopy}
          />
        </div>
        <pre
          className={cn(
            'm-0 max-h-128 overflow-auto rounded-lg border border-(--cui-color-stroke-default)',
            'bg-(--cui-color-background-muted) p-3 font-mono text-[11px] leading-snug text-(--cui-color-text-default)',
          )}
        >
          {mergedYaml}
        </pre>
      </div>
    </div>
  );
}

function ValueRow({
  label,
  value,
  emphasize,
}: {
  label: string;
  value: t.ConfigValue;
  emphasize?: boolean;
}) {
  return (
    <div className="flex items-baseline gap-2 px-3 py-2">
      <span className="w-24 shrink-0 text-[10px] font-medium tracking-wide text-(--cui-color-text-muted) uppercase">
        {label}
      </span>
      <code
        className={cn(
          'min-w-0 flex-1 overflow-x-auto font-mono text-[11px] leading-snug whitespace-pre-wrap',
          emphasize ? 'text-(--cui-color-text-default)' : 'text-(--cui-color-text-muted)',
        )}
      >
        {formatValue(value)}
      </code>
    </div>
  );
}
