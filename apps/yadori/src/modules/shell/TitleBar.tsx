import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { host } from '@/environment/host';
import { cn } from '@/lib';
import { checkCounts } from '@/modules/checks/check-groups';
import { findingView } from '@/modules/inspector/analysis-fields';
import { projectWideConditionIds } from '@/modules/inspector/Conditions';
import { useProjectCx } from '@/modules/project';
import { IconPlay, IconPlus, IconSidebar, IconStop } from './icons';
import { useShellCx } from './ShellProvider';
import { UNFOLD, type TUnfold } from './unfolding';

/** Compact, like Finder: the canvas switch on the left, then Checks, Simulate, Guide and Agent on the right */
export const TitleBar: React.FC<TTitleBarProps> = (props) => {
	const { isSidebarOpen } = props;
	const shell = useShellCx();
	const panel = useFeatureState(shell.$rightPanel);
	const isOnPartsList = useFeatureState(shell.$view)?.type === 'parts-list';

	return (
		// Two sides of equal width, so the name stays in the middle whatever each holds, until one side truly needs the room
		<header
			className="bg-bench border-line grid shrink-0 grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center border-b pr-2"
			data-tauri-drag-region
			data-testid="title-bar"
			style={{ height: 'var(--size-title-bar)', paddingLeft: isSidebarOpen ? 8 : host.kind === 'tauri' ? 80 : 8 }}
		>
			<div className="flex h-full items-center gap-1" data-tauri-drag-region>
				{!isSidebarOpen ? (
					<button
						aria-label="Show sidebar"
						className="text-ink-2 hover:bg-hover active:bg-press mr-1 grid size-6 place-items-center rounded-sm"
						onClick={() => {
							shell.showSidebar();
						}}
						title="Show sidebar"
						type="button"
					>
						<IconSidebar />
					</button>
				) : null}
				<Unfolds from={UNFOLD.part} isOpen={isOnPartsList}>
					<CanvasTabs />
				</Unfolds>
			</div>
			<DocumentName />
			<div className="flex h-full items-center justify-end gap-1" data-tauri-drag-region>
				<Unfolds from={UNFOLD.connection} isOpen={panel?.kind === 'checks'}>
					<ChecksButton />
				</Unfolds>
				<Unfolds from={UNFOLD.powered} isOpen={panel?.kind === 'simulate'}>
					<SimulateButton />
				</Unfolds>
				<Unfolds from={UNFOLD.part} isOpen={panel?.kind === 'guide'}>
					<TitleButton
						isActive={panel?.kind === 'guide'}
						label="Guide"
						onClick={() => {
							shell.toggleRight({ kind: 'guide', articleId: null });
						}}
					/>
				</Unfolds>
				<Unfolds from={UNFOLD.part} isOpen={panel?.kind === 'agent'}>
					<AgentButton />
				</Unfolds>
			</div>
		</header>
	);
};

interface TTitleBarProps {
	isSidebarOpen: boolean;
}

/** Holds a control's place before it can do anything, so it fades in where it will stay and moves nothing else */
const Unfolds: React.FC<TUnfoldsProps> = (props) => {
	const { from, isOpen = false, children } = props;
	const shell = useShellCx();
	const isShown = useFeatureState(shell.$unfolded) >= from || isOpen;

	return (
		<div
			className="flex items-center transition-opacity [transition-duration:var(--duration-base)]"
			inert={!isShown}
			style={{ opacity: isShown ? 1 : 0 }}
		>
			{children}
		</div>
	);
};

interface TUnfoldsProps {
	from: TUnfold;
	/** Asked for by a key or Cmd+K before it unfolded, it shows while open */
	isOpen?: boolean;
	children: React.ReactNode;
}

/** The file and whether it's edited, as a Mac document's title says. A window's own title is hidden behind the toolbar. */
const DocumentName: React.FC = () => {
	const project = useProjectCx();
	const name = useFeatureState(project.$documentName);
	const isEdited = useFeatureState(project.$isDirty);

	return (
		<div
			className="text-ui text-ink-2 pointer-events-none flex h-full min-w-0 items-center justify-center overflow-hidden px-3"
			data-tauri-drag-region
			data-testid="document-name"
		>
			<span className="truncate">
				{name}
				{isEdited ? <span className="text-ink-3"> — Edited</span> : null}
			</span>
		</div>
	);
};

/** `Parts list`, then one tab per canvas. A part dragged over a canvas tab opens it after a moment, with the part in hand. */
const CanvasTabs: React.FC = () => {
	const shell = useShellCx();
	const project = useProjectCx();
	const view = useFeatureState(shell.$view);
	const canvases = useFeatureState(project.$document).canvases;
	const [renamingId, setRenamingId] = React.useState<string | null>(null);

	const addCanvas = (): void => {
		const id = `canvas-${crypto.randomUUID().slice(0, 8)}`;
		const [isAddOk] = project.run('canvas.add', { id, name: `Canvas ${canvases.length + 1}` });
		if (isAddOk) {
			shell.showCanvas(id);
		}
	};

	return (
		<div
			className="flex items-center gap-0.5"
			role="tablist"
		>
			<Tab
				isSelected={view?.type === 'parts-list'}
				label="Parts list"
				onSelect={() => {
					shell.showPartsList();
				}}
			/>
			{canvases.map((canvas) =>
				renamingId === canvas.id ? (
					<input
						autoFocus
						className="bg-control text-ui shadow-control h-6 w-28 rounded-sm px-2 font-medium outline-none"
						defaultValue={canvas.name}
						key={canvas.id}
						onBlur={(event) => {
							project.run('canvas.rename', { id: canvas.id, name: event.currentTarget.value });
							setRenamingId(null);
						}}
						onFocus={(event) => {
							event.currentTarget.select();
						}}
						onKeyDown={(event) => {
							event.stopPropagation();
							if (event.key === 'Enter') {
								event.currentTarget.blur();
							} else if (event.key === 'Escape') {
								setRenamingId(null);
							}
						}}
					/>
				) : (
					<Tab
						canvasId={canvas.id}
						isSelected={view?.type === 'canvas' && view.canvasId === canvas.id}
						key={canvas.id}
						label={canvas.name}
						onRename={() => {
							setRenamingId(canvas.id);
						}}
						onSelect={() => {
							shell.showCanvas(canvas.id);
						}}
					/>
				)
			)}
			<button
				aria-label="Add a canvas"
				className="text-ink-3 hover:text-ink hover:bg-hover active:bg-press ml-0.5 grid size-6 place-items-center rounded-sm"
				data-testid="canvas-add"
				onClick={addCanvas}
				title="Add a canvas"
				type="button"
			>
				<IconPlus size={14} />
			</button>
		</div>
	);
};

const Tab: React.FC<TTabProps> = (props) => {
	const { label, isSelected, onSelect, onRename, canvasId } = props;
	const shell = useShellCx();
	const holdTimerRef = React.useRef<number | null>(null);

	const onPointerEnter = (): void => {
		if (shell.drag.$drag.value == null || canvasId == null || holdTimerRef.current != null) {
			return;
		}
		holdTimerRef.current = window.setTimeout(() => {
			holdTimerRef.current = null;
			shell.showCanvas(canvasId);
		}, 450);
	};
	const onPointerLeave = (): void => {
		if (holdTimerRef.current != null) {
			window.clearTimeout(holdTimerRef.current);
			holdTimerRef.current = null;
		}
	};

	return (
		<button
			aria-selected={isSelected}
			className={cn(
				'text-ui h-6 max-w-40 truncate rounded-sm px-2 transition-colors [transition-duration:var(--duration-instant)]',
				isSelected ? 'bg-control text-ink shadow-segment font-medium' : 'text-ink-2 hover:bg-hover hover:text-ink'
			)}
			data-testid={canvasId != null ? `canvas-tab-${canvasId}` : 'parts-list-tab'}
			onClick={onSelect}
			onDoubleClick={onRename}
			onPointerEnter={onPointerEnter}
			onPointerLeave={onPointerLeave}
			role="tab"
			title={onRename != null ? 'Double-click to rename' : undefined}
			type="button"
		>
			{label}
		</button>
	);
};

interface TTabProps {
	label: string;
	isSelected: boolean;
	onSelect: () => void;
	onRename?: () => void;
	canvasId?: string;
}

/** The count shows the three severities. Quiet when there's nothing to say. */
const ChecksButton: React.FC = () => {
	const shell = useShellCx();
	const project = useProjectCx();
	const analysis = useFeatureState(project.$analysis);
	const panel = useFeatureState(shell.$rightPanel);

	const packs = useFeatureState(project.$catalog);
	const { errors, warnings, questions, waiting } = React.useMemo(() => checkCounts((analysis?.findings ?? []).map(findingView), projectWideConditionIds(packs)), [analysis, packs]);

	return (
		<TitleButton
			isActive={panel?.kind === 'checks'}
			onClick={() => {
				shell.toggleRight({ kind: 'checks', instanceKey: null });
			}}
			testId="checks-button"
		>
			<span>Checks</span>
			{errors > 0 ? <Count value={errors}><span className="bg-error size-2 rounded-full" /></Count> : null}
			{warnings > 0 ? <Count value={warnings}><span className="bg-warning size-2 rounded-[2px]" /></Count> : null}
			{questions > 0 ? (
				<span title={`${String(waiting)} ${waiting === 1 ? 'check is' : 'checks are'} waiting on ${String(questions)} ${questions === 1 ? 'question' : 'questions'}`}>
					<Count isQuiet value={questions}><span className="border-not-verified size-2 rounded-full border border-dashed" /></Count>
				</span>
			) : null}
		</TitleButton>
	);
};

const Count: React.FC<{ value: number; isQuiet?: boolean; children: React.ReactNode }> = (props) => {
	const { value, isQuiet = false, children } = props;

	return (
		<span className={cn('text-micro mono-tabular flex items-center gap-1', isQuiet ? 'text-ink-3' : 'text-ink-2')}>
			{children}
			{value}
		</span>
	);
};

const SimulateButton: React.FC = () => {
	const shell = useShellCx();
	const isSimulating = useFeatureState(shell.$isSimulating);

	return (
		<TitleButton
			isActive={isSimulating}
			onClick={() => {
				shell.toggleSimulate();
			}}
			testId="simulate-button"
		>
			{isSimulating ? <IconStop size={12} /> : <IconPlay size={12} />}
			<span>{isSimulating ? 'Stop' : 'Simulate'}</span>
		</TitleButton>
	);
};

const AgentButton: React.FC = () => {
	const shell = useShellCx();
	const isConnected = useFeatureState(shell.$isAgentConnected);
	const panel = useFeatureState(shell.$rightPanel);

	return (
		<TitleButton
			isActive={panel?.kind === 'agent'}
			onClick={() => {
				shell.toggleRight({ kind: 'agent' });
			}}
		>
			<span className={cn('size-1.5 rounded-full', isConnected ? 'bg-ok' : 'border-ink-3 border')} />
			<span>Agent</span>
		</TitleButton>
	);
};

const TitleButton: React.FC<TTitleButtonProps> = (props) => {
	const { label, isActive, onClick, testId, children } = props;

	return (
		<button
			aria-pressed={isActive}
			className={cn(
				'text-ui flex h-6 items-center gap-1.5 rounded-sm px-2 transition-colors [transition-duration:var(--duration-instant)]',
				isActive ? 'bg-control text-ink shadow-segment' : 'text-ink-2 hover:bg-hover hover:text-ink active:bg-press'
			)}
			data-testid={testId}
			onClick={onClick}
			type="button"
		>
			{label ?? children}
		</button>
	);
};

interface TTitleButtonProps {
	label?: string;
	isActive: boolean;
	onClick: () => void;
	testId?: string;
	children?: React.ReactNode;
}
