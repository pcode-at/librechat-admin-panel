import { useMemo } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { AccessDenied, PermissionsUnavailable } from '@/components/shared';
import { ConfigDiffPage } from '@/components/configuration';
import { getConfigSchemaFields } from '@/server';
import { hasConfigCapability } from '@/utils';
import { useCapabilities } from '@/hooks';

export const Route = createFileRoute('/_app/configuration/diff')({
  loader: () => getConfigSchemaFields(),
  component: ConfigurationDiffRoute,
});

function ConfigurationDiffRoute() {
  const { hasCapability, isLoading, isError } = useCapabilities();
  const { tree: schemaTree } = Route.useLoaderData();

  const canViewAnyConfig = useMemo(
    () =>
      hasConfigCapability(hasCapability, null, 'read') ||
      hasConfigCapability(hasCapability, null, 'manage') ||
      schemaTree.some(
        (s) =>
          hasConfigCapability(hasCapability, s.key, 'read') ||
          hasConfigCapability(hasCapability, s.key, 'manage'),
      ),
    [hasCapability, schemaTree],
  );

  if (isLoading) return null;
  if (isError) return <PermissionsUnavailable />;
  if (!canViewAnyConfig) return <AccessDenied />;
  return <ConfigDiffPage />;
}
