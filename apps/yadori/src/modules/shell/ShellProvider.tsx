import React from 'react';
import type { ShellCx } from './ShellCx';

const ShellCxContext = React.createContext<ShellCx | null>(null);

export const ShellProvider: React.FC<TShellProviderProps> = (props) => {
	const { cx, children } = props;

	React.useEffect(() => cx.mount(), [cx]);

	return <ShellCxContext value={cx}>{children}</ShellCxContext>;
};

interface TShellProviderProps {
	cx: ShellCx;
	children: React.ReactNode;
}

export function useShellCx(): ShellCx {
	const cx = React.use(ShellCxContext);
	if (cx == null) {
		throw new Error('useShellCx needs a ShellProvider');
	}
	return cx;
}
