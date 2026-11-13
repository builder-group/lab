import React from 'react';
import { cn } from '@/lib';
import { Button } from '@/components/ui';
import { STANDARD_IDS, tables, type StandardId } from '@/modules/electrical';
import { formatShortcut } from './commands';
import { MAX_SCALE, MIN_SCALE } from './DiagramCanvas';

const iconButton = 'h-7 min-w-7 px-1.5 text-xs';

/** Zoom slider positions run on a log scale, so each step feels the same. */
const toSlider = (scale: number): number => (Math.log(scale) - Math.log(MIN_SCALE)) / (Math.log(MAX_SCALE) - Math.log(MIN_SCALE));
const fromSlider = (value: number): number => Math.exp(Math.log(MIN_SCALE) + value * (Math.log(MAX_SCALE) - Math.log(MIN_SCALE)));

export const QuickBar = React.memo(function QuickBar(props: {
	scale: number;
	canUndo: boolean;
	canRedo: boolean;
	isSelectMode: boolean;
	standard: StandardId;
	onUndo: () => void;
	onRedo: () => void;
	onZoomIn: () => void;
	onZoomOut: () => void;
	onZoomChange: (scale: number) => void;
	onReset: () => void;
	onFit: () => void;
	onToggleSelect: () => void;
	onShortcuts: () => void;
	onStandardChange: (standard: StandardId) => void;
}) {
	const { scale, canUndo, canRedo, isSelectMode, standard } = props;
	return (
		<div
			role="toolbar"
			aria-label="Quick controls"
			className="border-border bg-card absolute bottom-3 left-3 z-10 flex max-w-[calc(100%-1.5rem)] items-center gap-0.5 overflow-x-auto rounded-md border p-1 shadow-sm"
		>
			<Button variant="ghost" className={iconButton} disabled={!canUndo} onClick={props.onUndo} title={`Undo (${formatShortcut('mod+z')})`}>
				Undo
			</Button>
			<Button variant="ghost" className={iconButton} disabled={!canRedo} onClick={props.onRedo} title={`Redo (${formatShortcut('mod+shift+z')})`}>
				Redo
			</Button>
			<span aria-hidden className="bg-border mx-1 h-4 w-px" />
			<Button variant="ghost" className={iconButton} aria-label="Zoom out" title="Zoom out (-)" onClick={props.onZoomOut}>
				−
			</Button>
			<input
				type="range"
				aria-label="Zoom"
				min={0}
				max={1}
				step={0.01}
				value={toSlider(scale)}
				onChange={(event) => props.onZoomChange(fromSlider(Number(event.target.value)))}
				className="accent-primary w-20"
			/>
			<Button variant="ghost" className={iconButton} aria-label="Zoom in" title="Zoom in (+)" onClick={props.onZoomIn}>
				+
			</Button>
			<Button variant="ghost" className={cn(iconButton, 'w-12 font-mono')} title="Reset to 100% (1)" onClick={props.onReset}>
				{Math.round(scale * 100)}%
			</Button>
			<Button variant="ghost" className={iconButton} title="Fit to screen (0)" onClick={props.onFit}>
				Fit
			</Button>
			<span aria-hidden className="bg-border mx-1 h-4 w-px" />
			<Button
				variant={isSelectMode ? 'primary' : 'ghost'}
				className={iconButton}
				aria-pressed={isSelectMode}
				title={isSelectMode ? 'Select tool (on): drag to select. Press V or click to exit.' : 'Select multiple (V): drag to select components'}
				onClick={props.onToggleSelect}
			>
				Select
			</Button>
			<Button variant="ghost" className={iconButton} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={props.onShortcuts}>
				?
			</Button>
			<span aria-hidden className="bg-border mx-1 h-4 w-px" />
			<select
				aria-label="Installation standard"
				title="Installation standard: switches ampacity tables, validations, deratings, units and wire colours."
				value={standard}
				onChange={(event) => props.onStandardChange(event.target.value as StandardId)}
				className="hover:bg-secondary h-7 max-w-32 rounded bg-transparent px-1 text-xs"
			>
				{STANDARD_IDS.map((id) => (
					<option key={id} value={id}>
						{tables.standards[id].label}
					</option>
				))}
			</select>
		</div>
	);
});
