import { useFeatureState } from 'feature-react/state';
import { Check } from 'lucide-react';
import React from 'react';
import { HelpTip, InspectorHeader, Panel, ScrubField, SelectField, SliderField, SubPanel } from '@/components';
import { isDecorPatternGroup, type TDecorGroup, type TDecorPattern, type TDecorPatternGroup, type TProject } from '@/modules/project';
import { addedPacks } from '@/modules/library';
import { decorItem } from '@/modules/scene';
import type { StudioCx } from '@/modules/studio';
import { GroupIcon } from '@/modules/canvas';
import { applyDecorPattern, canMakeDecorPattern, decorPatternContext, makeDecorPattern, scatterDecor, scatterItems } from './decor-actions';
import { DECOR_LAYOUTS, decorLayoutLabel, lineWidth, withDecorLayout, type TDecorLayout } from './decor-patterns';
import { previewPointToWall } from './film-commands';

// A Decor Pattern's inspector, the shape of Track's: what it arranges and how, like Blender's Array modifier. Each change
// makes its items again as one Undo step; Flatten (⌥⌘B) keeps them as they are in a plain Group.

/** A Decor Group: a Pattern's Layout, items and settings, or a plain Group's name and count */
export const DecorGroupInspector: React.FC<{ cx: StudioCx; project: TProject; group: TDecorGroup }> = (props) => {
	const { cx, project, group } = props;
	const count = group.decorIds.length;
	const items = `${count} ${count === 1 ? 'item' : 'items'}`;
	const layout = group.pattern != null ? decorLayoutLabel(group.pattern.kind) : null;
	// A name that already says its Layout, as it does until renamed, isn't repeated under it
	const subtitle = layout != null && !group.name.startsWith(layout) ? `${layout} · ${items}` : items;
	return (
		<>
			<InspectorHeader icon={<GroupIcon group={group} size={16} />} title={group.name} subtitle={subtitle} />
			{isDecorPatternGroup(group) ? <DecorPatternSettings cx={cx} project={project} group={group} /> : null}
		</>
	);
};

const DecorPatternSettings: React.FC<{ cx: StudioCx; project: TProject; group: TDecorPatternGroup }> = (props) => {
	const { cx, project, group } = props;
	const { pattern } = group;
	const set = (next: TDecorPattern): void => void applyDecorPattern(cx, group, next);
	const first = project.film.decor.find((item) => item.id === group.decorIds[0]);

	function setLayout(kind: TDecorLayout): void {
		const sources = pattern.sources.flatMap((source) => decorPatternContext(cx).resolve(source) ?? []);
		const scale = first?.scale ?? 1;
		// A Scatter's first item can be anywhere along the film, so a Row or Zigzag made from it starts at the left of the
		// frame the playhead shows, where the person is looking, rather than off screen
		const position = pattern.kind === 'scatter' ? previewPointToWall(project, cx.simulation.$result.get(), cx.$playhead.get(), LINE_START.u, LINE_START.v) : (first?.position ?? { x: 0, y: 0 });
		set(withDecorLayout(pattern, kind, { position, scale, width: lineWidth(sources, scale) }));
	}

	return (
		<>
			<Panel id="decor.pattern" title="Pattern" accessory={<HelpTip text="Arranges its items as one thing, like Track's Patterns. A change places them again; Flatten (⌥⌘B) keeps them as they are to edit one by one." />}>
				<SelectField id="decor-pattern-layout" label="Layout" value={pattern.kind} options={DECOR_LAYOUTS.map((layout) => ({ value: layout.kind, label: layout.label }))} onChange={(value) => setLayout(value as TDecorLayout)} />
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

/** Where a Row or Zigzag made from a Scatter starts, in the frame's 0..1 image coordinates: left of center, a third down */
const LINE_START = { u: 0.15, v: 0.35 };

/** The items a Pattern repeats in turn, as toggles; one always stays */
const PatternItems: React.FC<{ cx: StudioCx; pattern: TDecorPattern; onChange: (sources: string[]) => void }> = (props) => {
	const { cx, pattern, onChange } = props;
	useFeatureState(addedPacks);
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
					<button key={item.id} className="mm-button" data-applied={isIn} aria-pressed={isIn} onClick={() => toggle(item.id)} title={isIn ? `${item.label} is in the Pattern; click to leave it out` : `Add ${item.label} to the Pattern`} type="button">
						{isIn ? <Check size={12} strokeWidth={2.2} aria-hidden /> : null}
						{item.label}
					</button>
				);
			})}
		</div>
	);
};

/** On Decor that isn't in a Pattern yet: Make Pattern repeats it, Scatter Decor fills the wall with it */
export const DecorPatternPanel: React.FC<{ cx: StudioCx }> = ({ cx }) => {
	useFeatureState(cx.$selection);
	return (
		<Panel id="film.decor.pattern" title="Pattern">
			{canMakeDecorPattern(cx) ? (
				<button className="mm-button" onClick={() => makeDecorPattern(cx)} title="A Row of this Decor, which its Layout makes a Zigzag or a Scatter" type="button">
					Make Pattern
				</button>
			) : null}
			<button className="mm-button" onClick={() => scatterDecor(cx)} title="Fills the free wall the camera shows beside the run" type="button">
				Scatter Decor
			</button>
		</Panel>
	);
};
