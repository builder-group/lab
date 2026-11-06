import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { host } from '@/environment/host';
import { cn } from '@/lib';
import { useProjectCx } from '@/modules/project';
import { ContextMenu } from './ContextMenu';
import { DragGhost } from './DragGhost';
import { IconClose, IconSidebar } from './icons';
import { RIGHT_PANEL_WIDTH, type TRightPanel } from './ShellCx';
import { useShellCx } from './ShellProvider';
import type { TRightPanelSlots, TShellSlots } from './slots';
import { ThemeSwitch } from './ThemeSwitch';
import { TitleBar } from './TitleBar';

/**
 * The window: a full-height translucent sidebar, then a title bar over the tool rail, the view and the right slot.
 * Traffic lights sit in the sidebar's top strip, as in Photos and Finder.
 */
export const Shell: React.FC<TShellProps> = (props) => {
	const { slots } = props;
	const shell = useShellCx();
	const project = useProjectCx();
	const view = useFeatureState(shell.$view);
	const isSidebarOpen = useFeatureState(shell.$isSidebarOpen);
	const arePanelsHidden = useFeatureState(shell.$arePanelsHidden);
	const document = useFeatureState(project.$document);

	const showsSidebar = isSidebarOpen && !arePanelsHidden;
	const isViewValid = view?.type === 'parts-list' || (view?.type === 'canvas' && document.canvases.some((canvas) => canvas.id === view.canvasId));

	// A view always shows: the first canvas at the start, and after a project without the current canvas opens
	const firstCanvasId = document.canvases[0]?.id;
	React.useEffect(() => {
		if (!isViewValid && firstCanvasId != null) {
			shell.showCanvas(firstCanvasId);
		}
	}, [isViewValid, firstCanvasId, shell]);

	const Canvas = slots.canvas;
	const PartsList = slots.partsList;
	const ToolRail = slots.toolRail;

	return (
		<main className="bg-window relative flex h-screen overflow-hidden" data-testid="shell">
			<Sidebar
				catalogPanel={slots.catalogPanel}
				isOpen={showsSidebar}
				partsPanel={slots.partsPanel}
			/>
			<div className="bg-canvas flex min-w-0 flex-1 flex-col">
				<TitleBar isSidebarOpen={showsSidebar} />
				<div className="flex min-h-0 flex-1">
					{view?.type === 'canvas' && !arePanelsHidden ? <ToolRail /> : null}
					<div
						className="relative min-w-0 flex-1"
						data-testid="view"
					>
						{view?.type === 'parts-list' ? <PartsList /> : view?.type === 'canvas' && isViewValid ? <Canvas /> : null}
					</div>
					<RightSlot slots={slots.rightPanel} />
				</div>
			</div>
			<DragGhost />
			<ContextMenu />
			{slots.overlay != null ? <slots.overlay /> : null}
		</main>
	);
};

interface TShellProps {
	slots: TShellSlots;
}

const Sidebar: React.FC<TSidebarProps> = (props) => {
	const { isOpen, partsPanel: PartsPanel, catalogPanel: CatalogPanel } = props;
	const shell = useShellCx();
	const tab = useFeatureState(shell.$sidebarTab);

	return (
		<aside
			aria-hidden={!isOpen}
			className={cn(
				'bg-sidebar border-line relative z-10 flex h-full shrink-0 flex-col overflow-hidden backdrop-blur-xl transition-[width,border-color] ease-standard [transition-duration:var(--duration-base)]',
				isOpen ? 'border-r' : 'border-r border-r-transparent'
			)}
			data-testid="sidebar"
			style={{ width: isOpen ? 'var(--size-left-panel)' : 0 }}
		>
			<div
				className="flex w-[var(--size-left-panel)] shrink-0 items-center justify-end pr-2"
				data-tauri-drag-region
				style={{ height: 'var(--size-title-bar)', paddingLeft: host.kind === 'tauri' ? 76 : 8 }}
			>
				<button
					aria-label="Hide sidebar"
					className="text-ink-2 hover:bg-hover active:bg-press grid size-6 place-items-center rounded-sm"
					onClick={() => {
						shell.toggleSidebar();
					}}
					title="Hide sidebar"
					type="button"
				>
					<IconSidebar />
				</button>
			</div>
			<div className="w-[var(--size-left-panel)] shrink-0 px-2 pb-2">
				<div
					className="bg-track grid grid-cols-2 gap-px rounded-md p-[2px]"
					role="tablist"
				>
					<SidebarTab
						id="parts"
						isSelected={tab === 'parts'}
						label="Parts"
					/>
					<SidebarTab
						id="catalog"
						isSelected={tab === 'catalog'}
						label="Catalog"
					/>
				</div>
			</div>
			<div
				className="flex min-h-0 w-[var(--size-left-panel)] flex-1 flex-col"
				data-testid={`sidebar-${tab}`}
			>
				{tab === 'parts' ? <PartsPanel /> : <CatalogPanel />}
			</div>
			{import.meta.env.DEV ? <ThemeSwitch /> : null}
		</aside>
	);
};

interface TSidebarProps {
	isOpen: boolean;
	partsPanel: React.ComponentType;
	catalogPanel: React.ComponentType;
}

const SidebarTab: React.FC<TSidebarTabProps> = (props) => {
	const { id, label, isSelected } = props;
	const shell = useShellCx();

	return (
		<button
			aria-selected={isSelected}
			className={cn(
				'h-[22px] rounded-sm text-ui font-medium transition-colors [transition-duration:var(--duration-fast)]',
				isSelected ? 'bg-control text-ink shadow-segment' : 'text-ink-2 hover:text-ink'
			)}
			onClick={() => {
				shell.showSidebarTab(id);
			}}
			role="tab"
			type="button"
		>
			{label}
		</button>
	);
};

interface TSidebarTabProps {
	id: 'parts' | 'catalog';
	label: string;
	isSelected: boolean;
}

/** Holds one thing at a time. The width animates, and the content stays while it closes so nothing pops. */
const RightSlot: React.FC<TRightSlotProps> = (props) => {
	const { slots } = props;
	const shell = useShellCx();
	const panel = useFeatureState(shell.$rightPanel);

	const [lastPanel, setLastPanel] = React.useState<TRightPanel | null>(null);
	if (panel != null && panel !== lastPanel) {
		setLastPanel(panel);
	}
	const shown = panel ?? lastPanel;
	const width = shown != null ? RIGHT_PANEL_WIDTH[shown.kind] : 0;

	return (
		<aside
			aria-hidden={panel == null}
			className="bg-panel relative shrink-0 overflow-hidden transition-[width] ease-standard [transition-duration:var(--duration-base)]"
			data-testid="right-slot"
			style={{ width: panel != null ? width : 0 }}
		>
			{/* Held to the window's edge, so opening slides it in whole and never crops its text mid-word */}
			<div
				className="border-line absolute top-0 right-0 h-full overflow-y-auto border-l"
				style={{ width }}
			>
				{shown != null ? <RightPanelContent panel={shown} slots={slots} /> : null}
				{shown != null && shown.kind !== 'selection' ? (
					<button
						aria-label="Close"
						className="text-ink-2 hover:bg-hover active:bg-press absolute top-2 right-2 grid size-6 place-items-center rounded-sm"
						onClick={() => {
							shell.closeRight();
						}}
						title="Close"
						type="button"
					>
						<IconClose size={14} />
					</button>
				) : null}
			</div>
		</aside>
	);
};

interface TRightSlotProps {
	slots: TRightPanelSlots;
}

const RightPanelContent: React.FC<{ panel: TRightPanel; slots: TRightPanelSlots }> = (props) => {
	const { panel, slots } = props;

	switch (panel.kind) {
		case 'selection':
			return <slots.selection panel={panel} />;
		case 'checks':
			return <slots.checks panel={panel} />;
		case 'guide':
			return <slots.guide panel={panel} />;
		case 'peek':
			return <slots.peek panel={panel} />;
		case 'simulate':
			return <slots.simulate panel={panel} />;
		case 'agent':
			return <slots.agent panel={panel} />;
	}
};

/** A slot nobody has filled yet */
export const EmptySlot: React.FC<{ label: string }> = (props) => {
	const { label } = props;

	return <div className="text-ink-3 text-ui px-3 py-2">{label}</div>;
};
