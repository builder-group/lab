import React from 'react';
import { Button } from '@/components/ui';
import type { PaletteEntry } from '@/modules/catalog';
import { configDimensions, factorPairs } from '@/modules/calculators/logic/series-parallel';
import { snapToGrid, type DiagramDoc, type DiagramNode, type Point } from '@/modules/diagram';
import { coldVocMultiplier, describeNode, stringSummary } from '@/modules/engine';
import { getDiagramDefaults } from '@/modules/settings/store';
import {
	ARRAY_MAX,
	ARRAY_MIN,
	buildArray,
	canCombine,
	findArray,
	FUSED_STRINGS_FROM,
	insertGroup,
	isBuildError,
	type BuilderOrientation,
	type BuiltArray,
	type CombineMode,
	type ExistingGroup
} from './builders';
import { ModelSelect, PartPicker, recentPart, rememberPart, Segmented, SectionLabel, Stat, Stepper, StringsPreview, useBuilderCatalog } from './BuilderParts';

const RECENT_KEY = 'wireframe.array-builder.recent';
const DEFAULT_PART = 'monocrystalline-panel';
const DEFAULT_COUNT = 4;

const FORMS = ['Rigid', 'Flexible'];

const formOf = (part: PaletteEntry): string => (/flex/i.test(part.id) || /flex/i.test(part.label) ? 'Flexible' : 'Rigid');

const COMBINE_LABELS: Record<CombineMode, string> = { mc4: 'MC4 branch', 'combiner-box': 'Combiner box', busbar: 'PV busbars', none: 'Direct' };
const DISABLED_REASONS: Record<CombineMode, string> = {
	mc4: 'MC4 branch connectors join 2–4 strings',
	'combiner-box': 'A combiner box takes at most 4 strings',
	busbar: 'Nothing to combine with a single string',
	none: 'Nothing to combine with a single string'
};

const numberOr = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** What an array adds up to, with its open-circuit voltage at the coldest the site gets. */
export function arraySummary(panels: DiagramNode[], series: number, siteMinTempC: number) {
	const [first] = panels;
	if (!first) return null;
	const totals = stringSummary(panels, series);
	const description = describeNode(first);
	const voc = numberOr(description['panelVocOrEstimate']);
	const hasStatedVoltage = numberOr(description['panelVoc']) !== null && numberOr(description['panelVmp']) !== null;
	const hasStatedIsc = (first.modelProperties ?? []).some((property) => property.id === 'isc' && property.value !== '') || (first.data['isc'] !== undefined && first.data['isc'] !== '');
	return {
		totalWatts: totals.totalWattage > 0 ? totals.totalWattage : null,
		coldVoc: voc === null ? null : voc * series * coldVocMultiplier(siteMinTempC),
		totalIsc: totals.totalIsc,
		iscEstimated: totals.totalIsc !== null && !hasStatedIsc,
		voltageEstimated: voc !== null && !hasStatedVoltage
	};
}

export function SolarArrayDialog(props: {
	doc: DiagramDoc;
	palette: PaletteEntry[];
	seedNodeId?: string | undefined;
	viewCenter: () => Point;
	onDone: (doc: DiagramDoc, insertedNodeIds: string[], message: string) => void;
	onClose: () => void;
}) {
	const { doc, palette, seedNodeId, viewCenter, onDone, onClose } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const seed = seedNodeId ? doc.nodes.find((node) => node.id === seedNodeId) : undefined;
	const existing = React.useMemo<ExistingGroup | null>(() => (seed ? findArray(doc, seed.id) : null), [doc, seed]);
	const panels = React.useMemo(() => palette.filter((part) => part.type === 'solarPanel'), [palette]);
	const [partId, setPartId] = React.useState(() => seed?.componentId ?? recentPart(RECENT_KEY) ?? DEFAULT_PART);
	const part = panels.find((candidate) => candidate.id === partId) ?? panels.find((candidate) => candidate.id === DEFAULT_PART);
	const [modelId, setModelId] = React.useState<string | undefined>(() => seed?.modelId);
	const [count, setCount] = React.useState(() => (existing && existing.count >= ARRAY_MIN && existing.count <= ARRAY_MAX ? existing.count : DEFAULT_COUNT));
	const [seriesChoice, setSeriesChoice] = React.useState(1);
	const [combineChoice, setCombineChoice] = React.useState<CombineMode>('mc4');
	const [fuseChoice, setFuseChoice] = React.useState<boolean | null>(null);
	const [orientation, setOrientation] = React.useState<BuilderOrientation>('vertical');
	const { catalog, library } = useBuilderCatalog(palette, part);
	const siteMinTempC = getDiagramDefaults().siteMinTempC;

	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);

	const configs = React.useMemo(() => factorPairs(count), [count]);
	const config = configs.find((candidate) => candidate.series === seriesChoice) ?? configs[0] ?? { series: 1, parallel: count, label: '' };
	const upright = configDimensions(config);
	const { rows, cols } = orientation === 'horizontal' ? { rows: upright.cols, cols: upright.rows } : upright;
	const seriesDirection = orientation === 'horizontal' ? 'columns' : 'rows';
	// A way of combining that this many strings can't use falls back to busbars.
	const combineMode: CombineMode = config.parallel <= 1 || canCombine(combineChoice, config.parallel) ? combineChoice : 'busbar';
	const canFuse = combineMode !== 'none' && config.parallel > 1;
	const wantsFuses = fuseChoice ?? config.parallel >= FUSED_STRINGS_FROM;
	const chosenModel = modelId ?? part?.modelId;

	const options = { modelId: chosenModel, count, series: config.series, rows, cols, combineMode, fuseStrings: canFuse && wantsFuses, seriesDirection, orientation } as const;
	const built = React.useMemo(() => (part ? buildArray({ ...options, entry: part, anchor: { x: 0, y: 0 } }, catalog) : { error: 'There are no panels in the catalogue.' }), [catalog, part, options.modelId, options.count, options.series, options.rows, options.cols, options.combineMode, options.fuseStrings, options.seriesDirection, options.orientation]); // eslint-disable-line react-hooks/exhaustive-deps
	const error = isBuildError(built) ? built.error : null;
	const summary = isBuildError(built) ? null : arraySummary((built as BuiltArray).nodes.filter((node) => (built as BuiltArray).panelNodeIds.includes(node.id)), config.series, siteMinTempC);
	const caveat = summary
		? part?.baseComponentId
			? 'From the properties you saved on this component.'
			: !library
				? 'Approximate — this panel has no model data.'
				: summary.iscEstimated && summary.voltageEstimated
					? 'Isc and voltages estimated — this panel states neither.'
					: summary.iscEstimated
						? 'Isc estimated — this panel does not state one.'
						: summary.voltageEstimated
							? 'Voltages estimated — this panel does not state them.'
							: null
		: null;

	const insert = () => {
		if (!part) return;
		const center = viewCenter();
		const placed = buildArray(
			{
				...options,
				entry: part,
				anchor: existing ? existing.anchor : seed ? { x: seed.x, y: snapToGrid(seed.y + seed.height + 120) } : center,
				anchorMode: existing || seed ? 'top-left' : 'center'
			},
			catalog
		);
		if (isBuildError(placed)) return;
		rememberPart(RECENT_KEY, part.id);
		const result = insertGroup(doc, placed, existing, 'solar', seed?.id);
		const units = placed.panelNodeIds.length;
		const extras = [
			placed.combinerKind === 'combiner-box' ? 'a combiner box' : placed.combinerKind === 'mc4' ? 'MC4 combiners' : placed.combinerKind === 'busbar' ? 'busbars' : null,
			placed.fuseNodeIds.length > 0 ? 'string fuses' : null
		].filter(Boolean);
		const message = existing
			? result.reconnected > 0
				? `Array replaced with ${units} panels, ${result.reconnected} ${result.reconnected === 1 ? 'connection' : 'connections'} reconnected`
				: `Array replaced with ${units} panels`
			: extras.length > 0
				? `Added ${units} panels, ${extras.join(' and ')}`
				: `Added ${units} panels`;
		onDone(result.doc, result.insertedNodeIds, message);
		dialogRef.current?.close();
	};

	const combineHint = (() => {
		if (config.parallel === 1) return 'One string — nothing to combine.';
		switch (combineMode) {
			case 'mc4':
				return 'Adds a PV+ and PV− branch connector, one branch per string.';
			case 'combiner-box': {
				const spare = 4 - config.parallel;
				return spare > 0 ? `Adds a combiner box; ${spare} of its four inputs stay spare.` : 'Adds a combiner box with all four inputs used.';
			}
			case 'busbar':
				return 'Adds a PV+ and PV− busbar with one leg per string.';
			default:
				return 'Links each string to the next, tapping opposite corners.';
		}
	})();

	return (
		<dialog ref={dialogRef} aria-labelledby="array-title" onClose={onClose} className="bg-card text-foreground m-auto max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-lg p-6 shadow-xl backdrop:bg-black/40">
			<h2 id="array-title" className="font-display mb-4 text-xl font-semibold">
				Build a solar array
			</h2>
			<div className="grid gap-5 md:grid-cols-2">
				<div className="space-y-4">
					<div className="bg-muted/30 border-border relative rounded-md border p-3">
						<StringsPreview count={count} rows={rows} cols={cols} series={config.series} joined={config.parallel > 1 ? (combineMode === 'none' ? 'links' : 'busbar') : 'none'} orientation={orientation} fused={canFuse && wantsFuses} />
						<Button
							className="absolute right-2 bottom-2 h-7 px-2 text-xs"
							title={orientation === 'vertical' ? 'Lay the array out horizontally' : 'Stand the array up vertically'}
							onClick={() => setOrientation((current) => (current === 'vertical' ? 'horizontal' : 'vertical'))}
						>
							Rotate
						</Button>
					</div>
					{summary ? (
						<div className="space-y-2">
							<p className="text-muted-foreground text-center font-mono text-xs">
								{count} × {config.series}S{config.parallel}P
							</p>
							<div className="grid grid-cols-3 gap-2">
								<Stat value={summary.totalWatts === null ? '—' : `${Math.round(summary.totalWatts)} W`} label="Array power" />
								<Stat value={summary.coldVoc === null ? '—' : `${summary.coldVoc.toFixed(0)} V`} label={`String Voc @ ${siteMinTempC}°C`} />
								<Stat value={summary.totalIsc === null ? '—' : `${summary.totalIsc.toFixed(1)} A`} label="Array Isc" />
							</div>
							{caveat ? <p className="text-muted-foreground text-center text-xs">{caveat}</p> : null}
						</div>
					) : null}
					<div>
						<SectionLabel>How many panels</SectionLabel>
						<Stepper value={count} min={ARRAY_MIN} max={ARRAY_MAX} lessLabel="One fewer panel" moreLabel="One more panel" onChange={setCount} />
					</div>
					<div>
						<SectionLabel>Configuration</SectionLabel>
						<Segmented
							label="Series and parallel configuration"
							items={configs.map((candidate) => ({ value: String(candidate.series), label: candidate.label }))}
							value={String(config.series)}
							onChange={(value) => setSeriesChoice(Number(value))}
						/>
					</div>
					<div>
						<SectionLabel dim={config.parallel <= 1}>Combining</SectionLabel>
						<Segmented<CombineMode>
							label="How the strings are combined"
							items={(['mc4', 'combiner-box', 'busbar', 'none'] as const).map((value) => {
								const usable = canCombine(value, config.parallel);
								return { value, label: COMBINE_LABELS[value], disabled: !usable, ...(usable ? {} : { title: DISABLED_REASONS[value] }) };
							})}
							value={config.parallel > 1 ? combineMode : ''}
							onChange={setCombineChoice}
						/>
						<p className="text-muted-foreground mt-1 text-xs">{combineHint}</p>
					</div>
					<label className={`flex items-start gap-2 text-sm ${canFuse ? '' : 'cursor-not-allowed opacity-50'}`}>
						<input type="checkbox" className="mt-0.5" disabled={!canFuse} checked={canFuse && wantsFuses} onChange={(event) => setFuseChoice(event.target.checked)} />
						<span>
							<span className="font-medium">Fuse each string</span>
							<span className="text-muted-foreground block text-xs">
								{config.parallel >= FUSED_STRINGS_FROM ? 'Required from three strings up (NEC 690.9) — an inline MC4 fuse on each positive leg.' : 'Adds an inline MC4 fuse to each positive leg. Not required below three strings.'}
							</span>
						</span>
					</label>
				</div>
				<div className="space-y-3">
					<SectionLabel>Panel</SectionLabel>
					<PartPicker
						label="Panels"
						searchLabel="Search panels…"
						emptyLabel="No panels match."
						filterLabel="Panel form factor"
						filterValues={FORMS}
						filterOf={formOf}
						parts={panels}
						selectedId={part?.id ?? ''}
						onSelect={(next) => {
							setPartId(next.id);
							setModelId(next.modelId);
						}}
					/>
					<ModelSelect library={library} modelId={chosenModel} hint="Change the model to pick a different wattage or voltage." typical="Typical figures — no model data" onChange={setModelId} />
				</div>
			</div>
			<div className="mt-5 flex items-center justify-end gap-2">
				{error ? (
					<p role="alert" className="text-destructive mr-auto text-sm">
						{error}
					</p>
				) : null}
				<Button onClick={() => dialogRef.current?.close()}>Cancel</Button>
				<Button variant="primary" disabled={!!error} onClick={insert}>
					{existing ? `Replace array with ${count}` : `Add ${count} panels`}
				</Button>
			</div>
		</dialog>
	);
}
