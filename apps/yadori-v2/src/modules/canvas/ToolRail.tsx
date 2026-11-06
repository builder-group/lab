import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { IconFrame, IconHand, IconNote, IconPlus, IconSelect, UNFOLD, useShellCx } from '@/modules/shell';
import type { TTool } from './CanvasCx';
import { useCanvasCx } from './CanvasProvider';
import { RailRolls } from './RollTray';

/** Between the sidebar and the canvas, so tools stay beside the thing they act on */
export const ToolRail: React.FC = () => {
	const shell = useShellCx();
	const appearance = useFeatureState(shell.$appearance);
	const hasAddPanel = appearance.adding === 'panel';

	return (
		<nav
			aria-label="Tools"
			className="bg-bench border-line flex shrink-0 flex-col items-center gap-1 overflow-y-auto border-r py-1.5"
			data-testid="tool-rail"
			style={{ width: 'var(--size-rail)' }}
		>
			{hasAddPanel ? <AddButton /> : null}
			<ToolButton icon={<IconSelect size={18} />} label="Select" shortcut="V" tool="select" />
			<ToolButton icon={<IconHand size={18} />} label="Hand" shortcut="H" tool="hand" />
			<ToolButton icon={<IconFrame size={18} />} label="Frame" shortcut="F" tool="frame" />
			<ToolButton icon={<IconNote size={18} />} label="Note" shortcut="T" tool="note" />
			{!hasAddPanel && appearance.rolls === 'rail' ? <RailRolls /> : null}
		</nav>
	);
};

/** The one way to add, above the tools it isn't one of */
const AddButton: React.FC = () => {
	const cx = useCanvasCx();
	const isOpen = useFeatureState(cx.add.$origin)?.kind === 'rail';

	return (
		<>
			<button
				aria-expanded={isOpen}
				aria-label="Add a part"
				className={cn('grid shrink-0 place-items-center rounded-md transition-colors [transition-duration:var(--duration-instant)]', isOpen ? 'bg-control text-ink shadow-control' : 'text-ink hover:bg-hover active:bg-press')}
				data-add-button
				data-testid="add-button"
				onClick={() => {
					cx.add.toggle();
				}}
				style={{ width: 'var(--size-tool)', height: 'var(--size-tool)' }}
				title="Add a part (A)"
				type="button"
			>
				<IconPlus size={18} />
			</button>
			<span className="bg-line my-0.5 h-px w-6 shrink-0" />
		</>
	);
};

const ToolButton: React.FC<{ tool: TTool; label: string; shortcut: string; icon: React.ReactNode }> = (props) => {
	const { tool, label, shortcut, icon } = props;
	const cx = useCanvasCx();
	const current = useFeatureState(cx.$tool);
	const heldMaterial = useFeatureState(cx.$heldMaterial);
	// Before there's anything to act on, tools keep quiet so the one way to start stands out
	const isQuiet = useFeatureState(cx.shell.$stage) === UNFOLD.empty;
	const isSelected = current === tool && heldMaterial === undefined && !isQuiet;

	return (
		<button
			aria-label={label}
			aria-pressed={isSelected}
			className={cn(
				'grid shrink-0 place-items-center rounded-md transition-colors [transition-duration:var(--duration-instant)]',
				isSelected ? 'bg-control text-ink shadow-control' : isQuiet ? 'text-ink-3 hover:bg-hover hover:text-ink active:bg-press' : 'text-ink-2 hover:bg-hover hover:text-ink active:bg-press'
			)}
			data-testid={`tool-${tool}`}
			onClick={() => {
				cx.setTool(tool);
			}}
			style={{ width: 'var(--size-tool)', height: 'var(--size-tool)' }}
			title={`${label} (${shortcut})`}
			type="button"
		>
			{icon}
		</button>
	);
};
