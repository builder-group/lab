import { createFileRoute } from '@tanstack/react-router';
import React from 'react';
import { Canvas, CanvasProvider, ToolRail, type TItemRef, useCanvasCx } from '@/modules/canvas';
import { CatalogCx, CatalogPanel } from '@/modules/catalog';
import { ChecksPanel } from '@/modules/checks';
import { GuideCx, GuidePanel } from '@/modules/guide';
import { AgentPanel, PanelsProvider, SelectionPanel, SimulatePanel, type TPanels } from '@/modules/inspector';
import { useMcpCx } from '@/modules/mcp';
import { PartsList, PartsListCx, PartsPanel, Peek } from '@/modules/parts';
import { useProjectCx } from '@/modules/project';
import { Shell, type TShellSlots, useShellCx } from '@/modules/shell';

export const Route = createFileRoute('/')({
	component: RouteComponent
});

function RouteComponent() {
	return (
		<CanvasProvider>
			<Window />
		</CanvasProvider>
	);
}

const Window: React.FC = () => {
	const project = useProjectCx();
	const shell = useShellCx();
	const canvas = useCanvasCx();
	const mcp = useMcpCx();

	const panels = React.useMemo((): TPanels => {
		return { canvas, catalog: new CatalogCx(shell), guide: new GuideCx(shell), partsList: new PartsListCx(project, shell) };
	}, [canvas, project, shell]);

	// Agents see and set what a person sees and sets. A part they name means its placements.
	React.useEffect(() => {
		mcp.connectView({
			selection: () => canvas.$selection.value,
			setSelection: (items) => {
				const placements = project.$document.value.placements;
				canvas.select(
					items.flatMap((item): TItemRef[] => {
						if (item.kind !== 'part') {
							return [{ kind: item.kind, id: item.id }];
						}
						return Object.entries(placements)
							.filter(([, placement]) => placement.partId === item.id)
							.map(([id]) => ({ kind: 'placement', id }));
					})
				);
			},
			activeCanvasId: () => {
				const view = shell.$view.value;
				return view?.type === 'canvas' ? view.canvasId : (project.$document.value.canvases[0]?.id ?? null);
			}
		});
	}, [canvas, mcp, project, shell]);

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
};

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
