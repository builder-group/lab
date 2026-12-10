import { useCompute } from 'feature-react/state';
import React from 'react';
import type { TLine } from '../editor';
import { useWorkspace } from './WorkspaceProvider';

/**
 * A text property's value as a line, see `PropertyTexts`: at once for one without a mention or a link, else `null`
 * until it is read
 */
export function useTextLine(value: string): TLine | null {
	const { texts } = useWorkspace();
	const read = useCompute(texts.$lines, (lines) => lines[value] ?? null, [value]);
	React.useEffect(() => {
		void texts.read(value);
	}, [texts, value]);
	// eslint-disable-next-line react-hooks/exhaustive-deps -- again as it is read
	return React.useMemo(() => texts.line(value), [texts, value, read]);
}
