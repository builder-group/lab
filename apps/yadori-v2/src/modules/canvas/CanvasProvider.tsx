import React from 'react';
import { useProjectCx } from '@/modules/project';
import { useShellCx } from '@/modules/shell';
import { CanvasCx } from './CanvasCx';
import { listenForShortcuts } from './shortcuts';

declare global {
	interface Window {
		/** The canvas, for end-to-end tests. Only set in development. */
		__yadoriCanvas: CanvasCx;
	}
}

const CanvasCxContext = React.createContext<CanvasCx | null>(null);

/** One editor for the whole window, so panels and the canvas share one selection */
export const CanvasProvider: React.FC<{ children: React.ReactNode }> = (props) => {
	const { children } = props;
	const project = useProjectCx();
	const shell = useShellCx();
	const [cx] = React.useState(() => new CanvasCx(project, shell));

	React.useEffect(() => {
		if (import.meta.env.DEV) {
			window.__yadoriCanvas = cx;
		}
		return cx.mount();
	}, [cx]);

	React.useEffect(() => listenForShortcuts(cx), [cx]);

	return <CanvasCxContext value={cx}>{children}</CanvasCxContext>;
};

export function useCanvasCx(): CanvasCx {
	const cx = React.use(CanvasCxContext);
	if (cx == null) {
		throw new Error('useCanvasCx needs a CanvasProvider');
	}
	return cx;
}
