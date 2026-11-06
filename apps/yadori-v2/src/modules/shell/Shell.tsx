import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { host } from '@/environment/host';
import { cn } from '@/lib';
import { useProjectCx } from '@/modules/project';
import { ContextMenu } from './ContextMenu';
import { DragGhost } from './DragGhost';
import { IconClose, IconSidebar } from './icons';
import { PointerManners } from './PointerManners';
import type { TRightPanel } from './ShellCx';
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
	const sidebarWidth = useFeatureState(shell.$sidebarWidth);

	// With a material behind the window, the sidebar shows it
	React.useEffect(() => {
		void host.window?.hasMaterial().then((hasMaterial) => {
			if (hasMaterial) {
				window.document.documentElement.dataset['material'] = 'true';
			}
		});
	}, []);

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
		<main
			className="bg-window relative flex h-screen overflow-hidden"
			data-testid="shell"
			style={{ '--size-left-panel': `${String(sidebarWidth)}px` } as React.CSSProperties}
		>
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
					<RightSlot dock={slots.selectionDock} slots={slots.rightPanel} />
				</div>
			</div>
			<DragGhost />
			<ContextMenu />
			{slots.overlay != null ? <slots.overlay /> : null}
			<PointerManners />
		</main>
	);
};

interface TShellProps {
	slots: TShellSlots;
}

const Sidebar: React.FC<TSidebarProps> = (props) => {
	const { isOpen, partsPanel: PartsPanel, catalogPanel: CatalogPanel } = props;
	const shell = useShellCx();
	const sidebarTab = useFeatureState(shell.$sidebarTab);
	const sidebarWidth = useFeatureState(shell.$sidebarWidth);
	const hasCatalogTab = useFeatureState(shell.$appearance).adding === 'tray';
	const tab = hasCatalogTab ? sidebarTab : 'parts';

	return (
		<aside
			aria-hidden={!isOpen}
			className={cn(
				'bg-sidebar border-line relative z-10 flex h-full shrink-0 flex-col overflow-hidden backdrop-blur-xl transition-[width,border-color] ease-standard [transition-duration:var(--duration-base)] in-data-resizing:transition-none',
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
			{hasCatalogTab ? (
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
			) : null}
			<div
				className="flex min-h-0 w-[var(--size-left-panel)] flex-1 flex-col"
				data-testid={`sidebar-${tab}`}
			>
				{tab === 'parts' ? <PartsPanel /> : <CatalogPanel />}
			</div>
			{import.meta.env.DEV ? <ThemeSwitch /> : null}
			{isOpen ? (
				<ResizeHandle
					edge="right"
					label="Resize the sidebar"
					onReset={() => {
						shell.resetSidebarWidth();
					}}
					onResize={(width) => {
						shell.setSidebarWidth(width);
					}}
					side="sidebar"
					width={sidebarWidth}
				/>
			) : null}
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

/**
 * A pointer drag on a column's edge sets its width. Double-clicking goes back to the usual one.
 * The canvas follows live, and only this gesture and the person's own toggles ever change its size.
 */
const ResizeHandle: React.FC<TResizeHandleProps> = (props) => {
	const { edge, label, onResize, onReset, side, width } = props;
	const startRef = React.useRef<{ x: number; width: number } | null>(null);

	return (
		<div
			aria-label={label}
			aria-orientation="vertical"
			aria-valuenow={width}
			className={cn('absolute top-0 bottom-0 z-20 w-[7px] cursor-col-resize touch-none', edge === 'right' ? 'right-0' : 'left-0')}
			data-testid={`resize-${side}`}
			onDoubleClick={onReset}
			onPointerDown={(event) => {
				event.preventDefault();
				event.currentTarget.setPointerCapture(event.pointerId);
				startRef.current = { x: event.clientX, width };
				window.document.documentElement.dataset['resizing'] = 'true';
			}}
			onPointerMove={(event) => {
				const start = startRef.current;
				if (start != null) {
					const delta = event.clientX - start.x;
					onResize(start.width + (edge === 'right' ? delta : -delta));
				}
			}}
			onPointerUp={() => {
				startRef.current = null;
				delete window.document.documentElement.dataset['resizing'];
			}}
			role="separator"
		/>
	);
};

interface TResizeHandleProps {
	edge: 'left' | 'right';
	label: string;
	side: 'sidebar' | 'right';
	width: number;
	onResize: (width: number) => void;
	onReset: () => void;
}

/** Holds one thing at a time, at one width. Beside the parts list it slides in, and the content stays while it closes so nothing pops. */
const RightSlot: React.FC<TRightSlotProps> = (props) => {
	const { slots, dock: Dock } = props;
	const shell = useShellCx();
	const panel = useFeatureState(shell.$rightPanel);
	const view = useFeatureState(shell.$view);
	const width = useFeatureState(shell.$rightWidth);

	const [lastPanel, setLastPanel] = React.useState<TRightPanel | null>(null);
	if (panel != null && panel !== lastPanel) {
		setLastPanel(panel);
	}
	const shown = panel ?? lastPanel;

	return (
		<aside
			aria-hidden={panel == null}
			className={cn('bg-panel relative shrink-0 overflow-hidden', view?.type !== 'canvas' && 'transition-[width] ease-standard [transition-duration:var(--duration-base)] in-data-resizing:transition-none')}
			data-panel={panel?.kind}
			data-testid="right-slot"
			style={{ width: panel != null ? width : 0 }}
		>
			{/* Held to the window's edge, so opening slides it in whole and never crops its text mid-word */}
			<div
				className="border-line absolute top-0 right-0 flex h-full flex-col border-l"
				style={{ width }}
			>
				<div className="min-h-0 flex-1 overflow-y-auto">
					{/* Changing what the column shows is a quick settle, not a cut */}
					{shown != null ? (
						<div className="panel-change min-h-full" key={shown.kind}>
							<RightPanelContent panel={shown} slots={slots} />
						</div>
					) : null}
				</div>
				{shown != null && shown.kind !== 'selection' && shown.kind !== 'peek' && view?.type === 'canvas' && Dock != null ? <Dock /> : null}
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
			{panel != null ? (
				<ResizeHandle
					edge="left"
					label="Resize the panel"
					onReset={() => {
						shell.resetRightWidth();
					}}
					onResize={(next) => {
						shell.setRightWidth(next);
					}}
					side="right"
					width={width}
				/>
			) : null}
		</aside>
	);
};

interface TRightSlotProps {
	slots: TRightPanelSlots;
	dock?: React.ComponentType;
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
