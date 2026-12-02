import { useCompute } from 'feature-react/state';
import React from 'react';
import { tryOrTell } from '@/components';
import type { TypeChange } from '@/environment';
import { useWorkspace } from '../../workspace';
import type { TPlainTypes } from './plain-properties';

/** The workspace's property types for pages outside a database, read again as kioku.yaml changes */
export function usePlainTypes(): TPlainTypes {
	const workspace = useWorkspace();
	return useCompute(workspace.tree.$plainTypes, (types) => new Map(types.map((t) => [t.name, t])));
}

/** Changes the workspace's type of a property, telling a failure, see `WorkspaceSettings.setPropertyType` */
export function useSetPlainType(): (name: string, change: TypeChange) => Promise<void> {
	const workspace = useWorkspace();
	return React.useCallback(
		async (name, change) => {
			await tryOrTell("Couldn't change the property type", () =>
				workspace.settings.setPropertyType(name, change)
			);
		},
		[workspace]
	);
}
