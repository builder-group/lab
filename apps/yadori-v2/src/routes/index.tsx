import { createFileRoute } from '@tanstack/react-router';
import React from 'react';
import { Canvas, ToolRail } from '@/modules/canvas';
import { CatalogCx, CatalogPanel } from '@/modules/catalog';
import { ChecksPanel } from '@/modules/checks';
import { GuideCx, GuidePanel } from '@/modules/guide';
import { AgentPanel, PanelsProvider, SelectionPanel, SimulatePanel, StandInCanvasApi, type TPanels } from '@/modules/inspector';
import { PartsList, PartsListCx, PartsPanel, Peek } from '@/modules/parts';
import { useProjectCx } from '@/modules/project';
import { Shell, type TShellSlots, useShellCx } from '@/modules/shell';

export const Route = createFileRoute('/')({
	component: RouteComponent
});

function RouteComponent() {
	const project = useProjectCx();
	const shell = useShellCx();

	const panels = React.useMemo((): TPanels & { canvas: StandInCanvasApi } => {
		const canvas = new StandInCanvasApi(shell, () => project.$document.value);
		return { canvas, catalog: new CatalogCx(shell), guide: new GuideCx(shell), partsList: new PartsListCx(project, shell) };
	}, [project, shell]);

	React.useEffect(() => {
		if (import.meta.env.DEV) {
			window.__yadoriCanvas = panels.canvas;
		}
	}, [panels]);

	// Cmd+K goes to the Catalog's search from anywhere
	React.useEffect(() => {
		const onKeyDown = (event: KeyboardEvent): void => {
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
				event.preventDefault();
				panels.catalog.focusSearch();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => {
			window.removeEventListener('keydown', onKeyDown);
		};
	}, [panels]);

	return (
		<PanelsProvider panels={panels}>
			<Shell slots={SLOTS} />
		</PanelsProvider>
	);
}

declare global {
	interface Window {
		/** The stand-in canvas API, for end-to-end tests. Only set in development. */
		__yadoriCanvas: StandInCanvasApi;
	}
}

/** What fills the window */
const SLOTS: TShellSlots = {
	partsPanel: PartsPanel,
	catalogPanel: CatalogPanel,
	partsList: PartsList,
	canvas: Canvas,
	toolRail: ToolRail,
	rightPanel: {
		selection: SelectionPanel,
		checks: ChecksPanel,
		guide: GuidePanel,
		peek: Peek,
		simulate: SimulatePanel,
		agent: AgentPanel
	}
};
