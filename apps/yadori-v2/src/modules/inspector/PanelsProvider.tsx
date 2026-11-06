import React from 'react';
import type { CatalogCx } from '@/modules/catalog/CatalogCx';
import type { GuideCx } from '@/modules/guide/GuideCx';
import type { PartsListCx } from '@/modules/parts/PartsListCx';
import type { TCanvasApi } from './canvas-api';

export interface TPanels {
	canvas: TCanvasApi;
	catalog: CatalogCx;
	guide: GuideCx;
	partsList: PartsListCx;
}

const PanelsContext = React.createContext<TPanels | null>(null);

/** What the panels share with each other: the canvas, the open Guide article and the parts list's state */
export const PanelsProvider: React.FC<TPanelsProviderProps> = (props) => {
	const { panels, children } = props;

	return <PanelsContext value={panels}>{children}</PanelsContext>;
};

interface TPanelsProviderProps {
	panels: TPanels;
	children: React.ReactNode;
}

export function usePanels(): TPanels {
	const panels = React.use(PanelsContext);
	if (panels == null) {
		throw new Error('usePanels needs a PanelsProvider');
	}
	return panels;
}
