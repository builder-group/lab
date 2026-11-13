import { useFeatureState } from 'feature-react/state';
import { Check } from 'lucide-react';
import React from 'react';
import { HelpTip, InspectorHeader, Panel, ScrubField, SelectField, SliderField, SubPanel } from '@/components';
import { isDecorPatternGroup, type TDecorGroup, type TDecorPattern, type TDecorPatternGroup, type TProject } from '@/modules/project';
import { packsOnThisMac } from '@/modules/library';
import { decorItem } from '@/modules/scene';
import type { StudioCx } from '@/modules/studio';
import { GroupIcon } from '@/modules/canvas';
import { applyDecorPattern, scatterItems } from './decor-actions';
import { ARRAY_LAYOUTS, arrayLayoutLabel, withArrayLayout, type TArrayLayout } from './decor-patterns';

// The inspector of an Array, like Blender's Array modifier, or a Scatter, the shape of Track's Patterns' own. Each change
// makes its items again as one Undo step; Flatten (⌥⌘B) keeps them as they are in a plain Group.

/** A Decor Group: an Array's Layout, items and settings, a Scatter's, or a plain Group's name and count */
export const DecorGroupInspector: React.FC<{ cx: StudioCx; project: TProject; group: TDecorGroup }> = (props) => {
	const { cx, group } = props;
	const count = group.decorIds.length;
	const items = `${count} ${count === 1 ? 'item' : 'items'}`;
	// An Array says its Layout, a Scatter what it is unless its name does
	const kind = group.pattern?.kind;
	const what = kind == null ? null : kind === 'scatter' ? (group.name.startsWith('Scatter') ? null : 'Scatter') : `${group.name.startsWith('Array') ? '' : 'Array · '}${arrayLayoutLabel(kind)}`;
	const subtitle = what != null ? `${what} · ${items}` : items;
	return (
		<>
			<InspectorHeader icon={<GroupIcon group={group} size={16} />} title={group.name} subtitle={subtitle} />
			{isDecorPatternGroup(group) ? <DecorPatternSettings cx={cx} group={group} /> : null}
		</>
	);
};

const DecorPatternSettings: React.FC<{ cx: StudioCx; group: TDecorPatternGroup }> = (props) => {
	const { cx, group } = props;
	const { pattern } = group;
	const set = (next: TDecorPattern): void => void applyDecorPattern(cx, group, next);
	const isScatter = pattern.kind === 'scatter';
	const help = isScatter ? 'Fills the free wall the camera shows beside the run with its items, clear of every path and piece. A change places them again; Flatten (⌥⌘B) keeps them as they are to edit one by one.' : "Repeats its items in a line, like Blender's Array modifier. A change places them again; Flatten (⌥⌘B) keeps them as they are to edit one by one.";

	return (
		<>
			<Panel id="decor.pattern" title={isScatter ? 'Scatter' : 'Array'} accessory={<HelpTip text={help} />}>
				{pattern.kind !== 'scatter' ? <SelectField id="decor-pattern-layout" label="Layout" value={pattern.kind} options={ARRAY_LAYOUTS.map((layout) => ({ value: layout.kind, label: layout.label }))} onChange={(value) => set(withArrayLayout(pattern, value as TArrayLayout))} /> : null}
				<PatternItems cx={cx} pattern={pattern} onChange={(sources) => set({ ...pattern, sources })} />
				{pattern.kind === 'scatter' ? (
					<>
						<SliderField id="decor-pattern-density" label="Density" value={pattern.density * 100} min={0} max={100} step={5} format={(value) => String(Math.round(value))} unit="%" onCommit={(value) => set({ ...pattern, density: value / 100 })} />
						<button className="mm-button" data-span="2" onClick={() => set({ ...pattern, seed: pattern.seed + 1 })} title="The same items and density in new places" type="button">
							Scatter Again
						</button>
					</>
				) : (
					<>
						<ScrubField id="decor-pattern-count" label="Count" name="How many items" value={pattern.count} unit="" step={1} precision={0} min={2} max={60} onCommit={(value) => set({ ...pattern, count: Math.round(value) })} />
						<ScrubField id="decor-pattern-width" label="Width" name="Width: item centers apart" value={pattern.width * 100} unit="cm" step={0.1} precision={1} min={0.5} max={100} onCommit={(value) => set({ ...pattern, width: value / 100 })} />
						{pattern.kind === 'zigzag' ? <ScrubField id="decor-pattern-height" label="Height" name="Height: the step to the side and back" value={pattern.height * 100} unit="cm" step={0.1} precision={1} min={0.5} max={100} onCommit={(value) => set({ ...pattern, height: value / 100 })} /> : null}
						<ScrubField id="decor-pattern-scale" label="Scale" name="Scale of every item" value={pattern.scale * 100} unit="%" step={1} min={10} max={1000} onCommit={(value) => set({ ...pattern, scale: value / 100 })} />
					</>
				)}
			</Panel>
			{pattern.kind !== 'scatter' ? (
				<Panel id="decor.pattern.place" title="Position">
					<ScrubField id="decor-pattern-x" label="X" name="Where it starts: X" value={pattern.position.x * 100} unit="cm" step={0.1} precision={1} onCommit={(value) => set({ ...pattern, position: { ...pattern.position, x: value / 100 } })} />
					<ScrubField id="decor-pattern-y" label="Y" name="Where it starts: Y" value={pattern.position.y * 100} unit="cm" step={0.1} precision={1} onCommit={(value) => set({ ...pattern, position: { ...pattern.position, y: value / 100 } })} />
					<SubPanel id="decor.pattern.rotation" title="Rotation">
						<ScrubField id="decor-pattern-rotation" label="Rotation" name="Which way it runs" value={(pattern.rotation * 180) / Math.PI} unit="°" step={1} onCommit={(value) => set({ ...pattern, rotation: (value * Math.PI) / 180 })} />
					</SubPanel>
				</Panel>
			) : null}
		</>
	);
};

/** The items an Array repeats or a Scatter scatters, in turn, as toggles; one always stays */
const PatternItems: React.FC<{ cx: StudioCx; pattern: TDecorPattern; onChange: (sources: string[]) => void }> = (props) => {
	const { cx, pattern, onChange } = props;
	useFeatureState(packsOnThisMac);
	useFeatureState(cx.library.$projectItems);
	const offered = scatterItems(cx);
	// What it holds stays listed even when its Pack is gone
	const items = [...offered, ...pattern.sources.filter((source) => !offered.some((item) => item.id === source)).map((source) => ({ id: source, label: decorItem(source)?.label ?? source }))];

	function toggle(source: string): void {
		const isIn = pattern.sources.includes(source);
		const sources = isIn ? pattern.sources.filter((item) => item !== source) : [...pattern.sources, source];
		if (sources.length > 0) onChange(sources);
	}

	return (
		<div className="flex flex-wrap gap-1" data-span="2" role="group" aria-label="Items">
			{/* Like Finder's tag list: a check on what's in, and what's out quieter, so either reads at a glance */}
			{items.map((item) => {
				const isIn = pattern.sources.includes(item.id);
				return (
					<button key={item.id} className="mm-button" data-applied={isIn} aria-pressed={isIn} onClick={() => toggle(item.id)} title={isIn ? `${item.label} is in it; click to leave it out` : `Add ${item.label}`} type="button">
						{isIn ? <Check size={12} strokeWidth={2.2} aria-hidden /> : null}
						{item.label}
					</button>
				);
			})}
		</div>
	);
};

