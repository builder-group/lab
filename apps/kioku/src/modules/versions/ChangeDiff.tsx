import React from 'react';
import type { TChange } from '@/environment';
import { DiffView } from './DiffView';
import { useText } from './use-text';

export const ChangeDiff: React.FC<TChangeDiffProps> = (props) => {
	const { root, change, className } = props;
	const before = useText(root, change.base, change.id);
	const after = useText(root, change.state === 'deleted' ? null : `disk:${change.path}`, change.id);
	if (before === undefined || after === undefined) {
		return <p className="text-muted-foreground-2 px-3 py-2 text-xs">Loading…</p>;
	}
	return <DiffView before={before} after={after} className={className} />;
};

interface TChangeDiffProps {
	root: string;
	change: TChange;
	className?: string;
}
