import yaml from 'js-yaml';
import { Button, Dialog } from '@clickhouse/click-ui';
import { useState, useRef, useEffect, useCallback } from 'react';
import type * as t from '@/types';
import { parseImportedYaml } from '@/server';
import { useLocalize } from '@/hooks';

function toYaml(config: Record<string, t.ConfigValue> | null): string {
  if (!config || Object.keys(config).length === 0) return '';
  return yaml.dump(config, { lineWidth: -1 }).trimEnd();
}

function fileName(scopeName?: string): string {
  if (!scopeName) return 'librechat.yaml';
  const safe = scopeName.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase();
  return `librechat-${safe}.yaml`;
}

export function YamlEditorDialog({
  open,
  onClose,
  config,
  scopeName,
  canEdit,
  onApply,
}: t.YamlEditorDialogProps) {
  const localize = useLocalize();
  const initial = toYaml(config);
  const [text, setText] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [validationErrors, setValidationErrors] = useState<t.ImportValidationError[]>();
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (open) {
      setText(toYaml(config));
      setError(undefined);
      setValidationErrors(undefined);
      setCopied(false);
    }
  }, [open, config]);

  useEffect(() => () => clearTimeout(copyTimer.current), []);

  const handleCopy = useCallback(async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(false), 2000);
  }, [text]);

  const handleDownload = useCallback(() => {
    const blob = new Blob([text], { type: 'text/yaml;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName(scopeName);
    a.click();
    URL.revokeObjectURL(url);
  }, [text, scopeName]);

  const handleApply = useCallback(async () => {
    const trimmed = text.trim();
    if (!trimmed) return;

    setLoading(true);
    setError(undefined);
    setValidationErrors(undefined);

    try {
      const result = await parseImportedYaml({ data: { yamlContent: trimmed } });
      if (!result.success) {
        setError(result.error ?? localize('com_config_import_error'));
        if (result.validationErrors) {
          setValidationErrors(result.validationErrors as t.ImportValidationError[]);
        }
        return;
      }
      if (result.appConfig && typeof result.appConfig === 'object') {
        onApply(result.appConfig as Record<string, t.ConfigValue>);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : localize('com_config_import_error'));
    } finally {
      setLoading(false);
    }
  }, [text, localize, onApply, onClose]);

  const isDirty = text.trim() !== initial.trim();

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <Dialog.Content
        title={localize('com_config_yaml_editor_title')}
        showClose
        onClose={onClose}
        className="modal-frost"
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-(--cui-color-text-muted)">
              {canEdit
                ? localize('com_config_yaml_editor_desc')
                : localize('com_config_yaml_editor_readonly_desc')}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="secondary"
                iconLeft={copied ? 'check' : 'copy'}
                label={copied ? localize('com_config_yaml_copied') : localize('com_config_yaml_copy')}
                onClick={handleCopy}
              />
              <Button
                type="secondary"
                iconLeft="download"
                label={localize('com_config_yaml_download')}
                onClick={handleDownload}
              />
            </div>
          </div>

          <textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (error) setError(undefined);
              if (validationErrors) setValidationErrors(undefined);
            }}
            readOnly={!canEdit}
            aria-label={localize('com_config_yaml_editor_title')}
            rows={20}
            className="config-input config-input-mono w-full resize-y"
            spellCheck={false}
          />

          {error && (
            <div
              className="flex flex-col gap-1 rounded-lg bg-[rgba(220,38,38,0.1)] px-3 py-2"
              role="alert"
            >
              <span className="text-sm font-medium text-(--cui-color-text-danger)">{error}</span>
              {validationErrors && validationErrors.length > 0 && (
                <ul className="m-0 max-h-32 list-none overflow-auto p-0 text-xs text-(--cui-color-text-danger)">
                  {validationErrors.slice(0, 10).map((ve, i) => (
                    <li key={`${ve.path}-${i}`} className="py-0.5">
                      <code>{ve.path}</code>: {ve.message}
                    </li>
                  ))}
                  {validationErrors.length > 10 && (
                    <li className="py-0.5 opacity-70">
                      {localize('com_config_validation_more', {
                        count: String(validationErrors.length - 10),
                      })}
                    </li>
                  )}
                </ul>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button type="secondary" label={localize('com_ui_close')} onClick={onClose} />
            {canEdit && (
              <Button
                type="primary"
                label={loading ? localize('com_ui_loading') : localize('com_config_yaml_apply')}
                iconLeft={loading ? 'loading-animated' : undefined}
                onClick={handleApply}
                disabled={!isDirty || loading}
              />
            )}
          </div>
        </div>
      </Dialog.Content>
    </Dialog>
  );
}
