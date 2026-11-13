import React from 'react';
import { Button, CommitInput, Field } from '@/components/ui';
import { setNodeData, setNodeSize, SIZE_LIMITS, SIZE_STEPS } from '@/modules/diagram';
import type { NodeSectionProps } from '../InspectorPanel';
import { ToggleRow, usePaletteEntry } from './shared';

const NEAR_STEP = 0.06;

/** Slider, exact size, scale, aspect lock and reset. */
export function SizeSection(props: NodeSectionProps) {
	const { editor, node } = props;
	const entry = usePaletteEntry(node.componentId);
	const defaultWidth = entry?.width ?? node.width;
	const defaultHeight = entry?.height ?? node.height;
	const lockedByDefault = node.data.freeAspect !== true && (node.type === 'image' || !!node.shape);
	const [isLocked, setIsLocked] = React.useState(lockedByDefault);
	const isWidthOnly = node.type === 'line';
	const scale = node.width / defaultWidth;
	const ratio = node.width / Math.max(node.height, 1);
	const resize = (width: number, height: number) => editor.apply((doc) => setNodeSize(doc, node.id, width, height));
	const setScale = (next: number) => {
		const width = defaultWidth * next;
		resize(width, isLocked ? width / ratio : defaultHeight * next);
	};
	const number = (value: string): number | null => {
		const parsed = Number(value);
		return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
	};
	return (
		<div className="space-y-2">
			<label className="block">
				<span className="text-muted-foreground mb-1 flex justify-between text-xs font-medium">
					<span>Component size</span>
					<span className="font-mono">{Math.round(scale * 100)}%</span>
				</span>
				<input
					type="range"
					aria-label="Component size"
					className="w-full"
					min={SIZE_LIMITS.minScale}
					max={SIZE_LIMITS.maxScale}
					step={0.05}
					value={Math.max(SIZE_LIMITS.minScale, Math.min(SIZE_LIMITS.maxScale, scale))}
					onChange={(event) => {
						const value = Number(event.target.value);
						setScale(SIZE_STEPS.find((step) => Math.abs(value - step.scale) <= NEAR_STEP)?.scale ?? value);
					}}
				/>
			</label>
			<div className="flex justify-between">
				{SIZE_STEPS.map((step) => (
					<button key={step.key} type="button" title={`${step.key}: ${Math.round(step.scale * 100)}%`} className={`text-xs ${Math.abs(scale - step.scale) < 0.02 ? 'text-primary font-semibold' : 'text-muted-foreground'}`} onClick={() => setScale(step.scale)}>
						{step.key}
					</button>
				))}
			</div>
			<div className="grid grid-cols-3 gap-2">
				<Field label="Scale %">
					<CommitInput
						type="number"
						value={String(Math.round(scale * 100))}
						onCommit={(value) => {
							const parsed = number(value);
							if (parsed) setScale(Math.max(0.01, Math.min(SIZE_LIMITS.exactMaxScale, parsed / 100)));
						}}
					/>
				</Field>
				<Field label="Width">
					<CommitInput
						type="number"
						value={String(Math.round(node.width))}
						onCommit={(value) => {
							const parsed = number(value);
							if (parsed) resize(parsed, isLocked && !isWidthOnly ? parsed / ratio : node.height);
						}}
					/>
				</Field>
				{isWidthOnly ? null : (
					<Field label="Height">
						<CommitInput
							type="number"
							value={String(Math.round(node.height))}
							onCommit={(value) => {
								const parsed = number(value);
								if (parsed) resize(isLocked ? parsed * ratio : node.width, parsed);
							}}
						/>
					</Field>
				)}
			</div>
			{isWidthOnly ? null : (
				<ToggleRow
					label="Lock aspect ratio"
					checked={isLocked}
					onChange={(checked) => {
						setIsLocked(checked);
						editor.apply((doc) => setNodeData(doc, node.id, { freeAspect: checked ? undefined : true }));
					}}
				/>
			)}
			<Button disabled={node.width === defaultWidth && node.height === defaultHeight} onClick={() => resize(defaultWidth, defaultHeight)}>
				Reset to {Math.round(defaultWidth)} × {Math.round(defaultHeight)}
			</Button>
		</div>
	);
}
