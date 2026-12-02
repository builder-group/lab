import React from 'react';
import { commands } from '@/environment';

/**
 * Loads a blob spec such as `HEAD:Notes.md`, or a file on disk with `disk:` prefix, `null` when missing. A changed
 * hidden file, such as `.gitignore`, reads too, see `read_change_text`.
 */
export function useText(
	root: string,
	spec: string | null,
	revision: unknown
): string | null | undefined {
	const [text, setText] = React.useState<string | null | undefined>(undefined);
	React.useEffect(() => {
		let isCurrent = true;
		const load = async (): Promise<string | null> => {
			if (spec == null) {
				return null;
			}
			if (spec.startsWith('disk:')) {
				return commands.readChangeText(root, spec.slice(5)).catch(() => null);
			}
			return commands.readBlob(root, spec);
		};
		void load().then((value) => {
			if (isCurrent) {
				setText(value);
			}
		});
		return () => {
			isCurrent = false;
		};
	}, [root, spec, revision]);
	return text;
}
