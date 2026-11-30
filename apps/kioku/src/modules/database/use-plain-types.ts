import { useCompute } from 'feature-react/state';
import React from 'react';
import { tryOrTell } from '@/components';
import { SETTINGS_FILE } from '@/environment';
import { useWorkspace } from '../workspace';
import { readPlainTypes, type TPlainTypes } from './plain-properties';

/** The workspace's property types for pages outside a database, read again as kioku.yaml changes */
export function usePlainTypes(): TPlainTypes {
	const workspace = useWorkspace();
	return useCompute(workspace.$settings, readPlainTypes);
}

/**
 * Changes kioku.yaml's `properties:` with `change`, from the file as it is now, so a change by another device or an
 * agent since stays. A workspace without kioku.yaml gets one.
 */
export function useEditPlainTypes(): (change: (settings: string) => string) => Promise<void> {
	const workspace = useWorkspace();
	return React.useCallback(
		async (change) => {
			await tryOrTell("Couldn't change the property type", async () => {
				const base = workspace.exists(SETTINGS_FILE) ? await workspace.read(SETTINGS_FILE) : null;
				await workspace.write(SETTINGS_FILE, change(base ?? ''), base);
			});
		},
		[workspace]
	);
}
