import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { cn } from '@/lib';
import { materialSize } from '@/modules/catalog/catalog-search';
import { connectionName, jointName, placementName, portName } from '@/modules/parts/part-names';
import { FactsTable, hasFacts, PartFigures, PartHeading, PartLinks, PartPurchase, PortsList, SizeUnknown } from '@/modules/parts/PartDetails';
import { rollLeftText, rollStanding } from '@/modules/canvas/rolls';
import { RollBars } from '@/modules/parts/RollPlan';
import { addFromCatalogCommands, useProjectCx } from '@/modules/project';
import { catalogParts } from '@/modules/project/catalog';
import { kindsAtEnds } from '@/modules/project/material-carries';
import { useShellCx } from '@/modules/shell';
import { findingView, readingView, suggestionView, type TFindingView, type TSuggestionView } from './analysis-fields';
import { AssumedConditions, ConnectionConditions } from './Conditions';
import { Explained, type TExplanation } from './Explain';
import { formatFactValue, formatMetres, formatMoney, formatNumber, formatSize, humanise, parseNumberInput } from './format';
import { ControlButton, FactRow, MenuList, PanelSection, Popover, SeverityGlyph, TextButton, TextField } from './kit';
import { IconArrange } from '@/modules/shell';
import { kindsRefused, materialFit, type TFitInput } from './material-fit';
import { usePanels } from './PanelsProvider';
import type { TCanvasRef } from './canvas-api';

/** One calm scrolling column for whatever is selected, with no tabs. Fine when fine: what has nothing to say isn't shown. */
export const SelectionPanel: React.FC = () => {
	const { canvas } = usePanels();
	const selection = useFeatureState(canvas.$selection);
	const heldMaterial = useFeatureState(canvas.$heldMaterial);
	const project = useProjectCx();
	const document = useFeatureState(project.$document);

	const live = selection.filter((ref) => exists(document, ref));
	const first = live[0];
	if (first == null) {
		return heldMaterial != null && document.parts[heldMaterial] != null ? (
			<div
				className="pb-6"
				data-testid="selection-panel"
			>
				<RollSelected materialId={heldMaterial} />
			</div>
		) : (
			<ProjectOverview />
		);
	}

	return (
		<div
			className="pb-6"
			data-testid="selection-panel"
		>
			{live.length > 1 ? <ManySelected refs={live} /> : <OneSelected item={first} />}
		</div>
	);
};

const DOCK_KEY = 'yadori.selectionDock';

/**
 * Checks, Simulate, the Guide and the Agent hold the column, so what's selected stands at its foot: one quiet line with its
 * name, and its whole detail one press away. It stays open or closed as a person leaves it, and the list above keeps its place.
 */
export const SelectionDock: React.FC = () => {
	const { canvas } = usePanels();
	const selection = useFeatureState(canvas.$selection);
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const [isOpen, setIsOpen] = React.useState(() => {
		try {
			return window.localStorage.getItem(DOCK_KEY) === '1';
		} catch {
			return false;
		}
	});
	const live = selection.filter((ref) => exists(document, ref));
	const findings = useThingFindings(
		live.flatMap((ref) => (ref.kind === 'placement' ? [ref.id] : [])),
		live.flatMap((ref) => (ref.kind === 'run' ? [ref.id] : []))
	);
	const first = live[0];
	if (first == null) {
		return null;
	}
	// What's selected has a problem: that shows on the line, open or not
	const worst = (['error', 'warning'] as const).find((severity) => findings.some((finding) => finding.severity === severity));

	return (
		<section
			className={cn('border-line bg-panel flex shrink-0 flex-col border-t', isOpen && 'max-h-[50%] min-h-[40%]')}
			data-testid="selection-dock"
		>
			<button
				aria-expanded={isOpen}
				className="text-ui text-ink-2 hover:bg-hover flex h-[32px] w-full shrink-0 items-center gap-2 px-4 text-left"
				data-testid="selection-dock-toggle"
				onClick={() => {
					const next = !isOpen;
					setIsOpen(next);
					try {
						window.localStorage.setItem(DOCK_KEY, next ? '1' : '0');
					} catch {
						// Storage is a convenience here. Without it, the line starts closed next time.
					}
				}}
				type="button"
			>
				{worst != null ? <SeverityGlyph severity={worst} /> : null}
				<span className="text-ink min-w-0 flex-1 truncate font-medium">{live.length > 1 ? `${String(live.length)} selected` : refName(document, first)}</span>
				<svg aria-hidden className={cn('shrink-0 transition-transform [transition-duration:var(--duration-fast)]', isOpen && 'rotate-180')} height={8} viewBox="0 0 8 8" width={8}>
					<path d="M1 5.5 4 2.5 7 5.5" fill="none" stroke="currentColor" strokeWidth={1.25} />
				</svg>
			</button>
			{isOpen ? (
				<div
					className="min-h-0 flex-1 overflow-y-auto"
					data-testid="selection-dock-detail"
				>
					<div className="pb-3">{live.length > 1 ? <ManySelected refs={live} /> : <OneSelected item={first} />}</div>
				</div>
			) : null}
		</section>
	);
};

function refName(project: TCore.Project, ref: TCanvasRef): string {
	switch (ref.kind) {
		case 'placement':
			return placementName(project, ref.id);
		case 'run':
			return connectionName(project, ref.id);
		case 'joint':
			return jointName(project, ref.id);
		case 'frame':
			return project.frames[ref.id]?.name ?? 'Frame';
		case 'note':
			return 'Note';
	}
}

/** What the column holds with nothing selected: this project, in brief */
const ProjectOverview: React.FC = () => {
	const project = useProjectCx();
	const name = useFeatureState(project.$documentName);
	const document = useFeatureState(project.$document);
	const analysis = useFeatureState(project.$analysis);
	const placed = Object.keys(document.placements).length;
	const connections = Object.keys(document.runs).length + Object.keys(document.joints).length;
	const totals = (analysis?.budget.totals ?? []).filter((total) => total.known !== 0 || total.bought !== 0);
	const unpriced = new Set((analysis?.budget.gaps ?? []).filter((gap) => gap.reason === 'missing-price').map((gap) => gap.partId)).size;

	return (
		<div
			className="pb-6"
			data-testid="project-overview"
		>
			<div className="px-4 pt-3 pb-3">
				<h2 className="text-title text-ink font-semibold tracking-[var(--tracking-title)] break-words">{name}</h2>
				<div className="text-ui text-ink-2 mt-0.5">
					{placed === 1 ? '1 part placed' : `${String(placed)} parts placed`}, {connections === 1 ? '1 connection' : `${String(connections)} connections`}
				</div>
			</div>
			{totals.length > 0 || unpriced > 0 ? (
				<PanelSection title="Budget">
					{totals.map((total) => (
						<FactRow
							key={total.currency}
							label={analysis?.budget.isComplete === true ? 'Total' : 'Known so far'}
							value={formatMoney(total.known, total.currency)}
						/>
					))}
					{totals
						.filter((total) => total.bought !== 0)
						.map((total) => (
							<FactRow
								key={`bought-${total.currency}`}
								label="Bought"
								value={formatMoney(total.bought, total.currency)}
							/>
						))}
					{unpriced > 0 ? (
						<FactRow
							label="No price"
							value={String(unpriced)}
						/>
					) : null}
				</PanelSection>
			) : null}
		</div>
	);
};

function exists(project: TCore.Project, ref: TCanvasRef): boolean {
	switch (ref.kind) {
		case 'placement':
			return project.placements[ref.id] != null;
		case 'frame':
			return project.frames[ref.id] != null;
		case 'run':
			return project.runs[ref.id] != null;
		case 'joint':
			return project.joints[ref.id] != null;
		case 'note':
			return project.notes[ref.id] != null;
	}
}

const OneSelected: React.FC<{ item: TCanvasRef }> = (props) => {
	const { item } = props;

	switch (item.kind) {
		case 'placement':
			return <PartSelected placementId={item.id} />;
		case 'run':
			return (
				<ConnectionSelected
					key={item.id}
					runId={item.id}
				/>
			);
		case 'frame':
			return <FrameSelected frameId={item.id} />;
		case 'note':
			return <NoteSelected noteId={item.id} />;
		case 'joint':
			return <JointSelected jointId={item.id} />;
	}
};

// MARK: - Checks on a thing

function useThingFindings(placementIds: string[], runIds: string[]): TFindingView[] {
	const project = useProjectCx();
	const analysis = useFeatureState(project.$analysis);
	return (analysis?.findings ?? [])
		.filter((finding) => !finding.isDismissed && (finding.placementIds.some((id) => placementIds.includes(id)) || finding.runIds.some((id) => runIds.includes(id))))
		.map(findingView);
}

/** The checks that concern this thing. Nothing when there's nothing to say, and never a word that it's fine. */
const ThingFindings: React.FC<{ findings: TFindingView[] }> = (props) => {
	const { findings } = props;
	const shell = useShellCx();
	const [showsWaiting, setShowsWaiting] = React.useState(false);
	if (!findings.length) {
		return null;
	}
	const found = findings.filter((finding) => finding.severity !== 'not-verified');
	const waiting = findings.filter((finding) => finding.severity === 'not-verified');

	const row = (finding: TFindingView): React.ReactElement => (
		<button
			className="text-ui text-ink hover:bg-hover -mx-1 flex min-h-[24px] w-[calc(100%+2*var(--spacing))] items-start gap-2 rounded-sm px-1 text-left [&>[role=img]]:mt-[7px]"
			key={finding.instanceKey}
			onClick={() => {
				shell.openRight({ kind: 'checks', instanceKey: finding.instanceKey });
			}}
			type="button"
		>
			<SeverityGlyph severity={finding.severity} />
			<span className="min-w-0 flex-1 py-[3px]">{finding.title}</span>
		</button>
	);

	return (
		<PanelSection testId="thing-findings">
			{found.map(row)}
			{waiting.length === 1 ? waiting.map(row) : null}
			{waiting.length > 1 ? (
				<button
					aria-expanded={showsWaiting}
					className="text-ui text-ink-2 hover:bg-hover hover:text-ink -mx-1 flex min-h-[24px] w-[calc(100%+2*var(--spacing))] items-center gap-2 rounded-sm px-1 text-left"
					data-testid="thing-waiting"
					onClick={() => {
						setShowsWaiting(!showsWaiting);
					}}
					type="button"
				>
					<SeverityGlyph severity="not-verified" />
					<span className="min-w-0 flex-1 py-[3px]">{waiting.length} checks are waiting on something</span>
				</button>
			) : null}
			{waiting.length > 1 && showsWaiting ? waiting.map(row) : null}
		</PanelSection>
	);
};

// MARK: - Part

const PartSelected: React.FC<{ placementId: string }> = (props) => {
	const { placementId } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const analysis = useFeatureState(project.$analysis);
	const packs = useFeatureState(project.$catalog);
	const findings = useThingFindings([placementId], []);

	const placement = document.placements[placementId];
	const part = placement != null ? document.parts[placement.partId] : null;
	if (placement == null || part == null) {
		return null;
	}
	const { definition } = part;
	// A part can be asked of by several connections, and they usually agree
	const suggestions = (analysis?.suggestions ?? [])
		.filter((suggestion, index, all) => suggestion.placementId === placementId && all.findIndex((other) => other.placementId === placementId && other.kind === suggestion.kind && other.value?.value === suggestion.value?.value) === index)
		.map(suggestionView);

	return (
		<>
			<div className="px-4 pt-3 pb-3">
				<PartHeading definition={definition} />
			</div>
			<div className="px-4 pb-3">
				<PartFigures
					definition={definition}
					origin={part.origin}
					height={92}
				/>
			</div>
			<ArrangeSection refs={[{ kind: 'placement', id: placementId }]} />
			<ThingFindings findings={findings} />
			{suggestions.map((suggestion) => (
				<PanelSection key={suggestion.instanceKey}>
					<SuggestionRow suggestion={suggestion} />
				</PanelSection>
			))}
			<PanelSection>
				<PartPurchase partId={placement.partId} />
				<div className="mt-2">
					<PartLinks definition={definition} />
				</div>
			</PanelSection>
			{definition.body == null || !isSizeKnown(definition) ? (
				<PanelSection title="Size">
					<SizeUnknown
						definition={definition}
						partId={placement.partId}
					/>
				</PanelSection>
			) : null}
			{hasFacts(definition, packs) ? (
				<PanelSection title="Facts">
					<FactsTable
						definition={definition}
						limit={6}
						partId={placement.partId}
						showsSources={false}
					/>
				</PanelSection>
			) : null}
			<PortsList definition={definition} />
			<PlacementLabel placementId={placementId} />
		</>
	);
};

function isSizeKnown(definition: TCore.PartDefinition): boolean {
	return formatSize(definition.body) != null;
}

const PlacementLabel: React.FC<{ placementId: string }> = (props) => {
	const { placementId } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const placement = document.placements[placementId];
	const [text, setText] = React.useState(placement?.label ?? '');
	const [seen, setSeen] = React.useState(placement?.label ?? '');
	if ((placement?.label ?? '') !== seen) {
		setSeen(placement?.label ?? '');
		setText(placement?.label ?? '');
	}

	const commit = (): void => {
		const trimmed = text.trim();
		if (trimmed !== (placement?.label ?? '')) {
			project.run('placement.update', { id: placementId, label: trimmed !== '' ? trimmed : null });
		}
	};

	return (
		<PanelSection title="Label">
			<TextField
				aria-label="Label on the canvas"
				onBlur={commit}
				onChange={(event) => {
					setText(event.target.value);
				}}
				onKeyDown={(event) => {
					event.stopPropagation();
					if (event.key === 'Enter') {
						commit();
						event.currentTarget.blur();
					}
				}}
				placeholder="Its name on the canvas"
				value={text}
			/>
		</PanelSection>
	);
};

// MARK: - Connection

const ConnectionSelected: React.FC<{ runId: string }> = (props) => {
	const { runId } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const analysis = useFeatureState(project.$analysis);
	const findings = useThingFindings([], [runId]);
	const shell = useShellCx();
	const isSimulating = useFeatureState(shell.$isSimulating);

	const run = document.runs[runId];
	if (run == null) {
		return null;
	}
	const material = run.materialId != null ? document.parts[run.materialId] : null;
	const suggestions = (analysis?.suggestions ?? []).filter((suggestion) => suggestion.runId === runId).map(suggestionView);
	// The one that chooses the material speaks for the connection. A pack's kinds are data, so this reads what the fix does.
	const primary = suggestions.find((suggestion) => suggestion.fix?.commands.some((command) => command.name === 'run.setMaterial')) ?? suggestions[0];
	const others = suggestions.filter((suggestion) => suggestion !== primary);
	const about = connectionName(document, runId);
	const readings = (analysis?.flows.runs ?? []).filter((reading) => reading.runId === runId).map(readingView);

	const materialValue = material != null ? materialSize(material.definition) : null;
	const hero = materialValue ?? (primary?.value != null ? formatFactValue(primary.value.value, primary.value.unit) : null);
	const heroExplanation: TExplanation | null = primary?.summary != null ? { summary: primary.summary, working: primary.working, source: primary.source, guideId: primary.guideId, sizing: primary.sizing, about } : null;
	const kindName = material?.definition.material != null ? humanise(material.definition.material.kind) : 'Connection';

	const suggestionLine =
		material == null && primary != null ? (
			<div className="mt-2 flex items-center gap-2">
				{primary.fix != null ? (
					<ControlButton
						data-testid="accept-suggestion"
						isPrimary
						onClick={() => {
							project.runAll(primary.fix?.commands ?? []);
						}}
					>
						{primary.fix.label}
					</ControlButton>
				) : null}
				<span className="text-ui text-ink-2">Suggested</span>
			</div>
		) : material != null && primary?.isHandPicked === true && primary.value != null ? (
			<div className="text-ui text-ink-2 mt-1.5">
				Suggested <span className="mono-tabular text-ink">{formatFactValue(primary.value.value, primary.value.unit)}</span> beside your choice
			</div>
		) : null;

	return (
		<>
			<div className="px-4 pt-3 pb-3">
				<div
					className="text-ui text-ink-2"
					data-testid="connection-ends"
				>
					{kindName}, {about}
				</div>
				<div className="mt-1.5">
					{hero != null ? (
						<Explained
							explanation={heroExplanation}
							testId="connection-value"
							value={hero}
							variant="hero"
						>
							{suggestionLine}
						</Explained>
					) : (
						<div className="text-title text-ink font-semibold">Undecided</div>
					)}
				</div>
				{hero == null && primary?.summary != null ? (
					<p
						className="text-ui text-ink-2 mt-1"
						data-testid="connection-answer"
					>
						{primary.summary}
					</p>
				) : null}
				<AssumedConditions
					isShown={(primary?.sizing?.assumptions.length ?? 0) > 0}
					opening={hero == null ? 'That is with the worst case assumed. Say how it really runs:' : 'Its checks assume the worst case. Say how it really runs:'}
					run={run}
					runId={runId}
				/>
			</div>
			<ThingFindings findings={findings} />
			<PanelSection>
				<MaterialRow run={run} runId={runId} />
				<LengthRow run={run} runId={runId} />
				<RollRow materialId={run.materialId} runId={runId} />
				{others.map((suggestion) => (
					<SuggestionRow
						key={suggestion.instanceKey}
						suggestion={suggestion}
					/>
				))}
			</PanelSection>
			{isSimulating && readings.length > 0 ? (
				<PanelSection title="Now">
					{readings.map((reading) => (
						<FactRow
							key={reading.name}
							label={reading.name}
							value={
								<>
									{reading.isEstimate ? '≈ ' : ''}
									{reading.value != null ? formatFactValue(reading.value.value, reading.value.unit) : <span className="text-ink-3">unknown</span>}
								</>
							}
						/>
					))}
				</PanelSection>
			) : null}
			<ConditionsSection run={run} runId={runId} />
		</>
	);
};

/** A proposed value with its accept button, for anything beside the main value, such as a rating */
const SuggestionRow: React.FC<{ suggestion: TSuggestionView }> = (props) => {
	const { suggestion } = props;
	const project = useProjectCx();
	const explanation: TExplanation | null = suggestion.summary != null ? { summary: suggestion.summary, working: suggestion.working, source: suggestion.source, guideId: suggestion.guideId, sizing: suggestion.sizing } : null;

	return (
		<Explained
			aside={
				suggestion.fix != null ? (
					<ControlButton
						onClick={() => {
							project.runAll(suggestion.fix?.commands ?? []);
						}}
						title={suggestion.fix.label}
					>
						Use
					</ControlButton>
				) : null
			}
			explanation={explanation}
			label={humanise(suggestion.kind)}
			testId="suggestion-row"
			value={suggestion.value != null ? formatFactValue(suggestion.value.value, suggestion.value.unit) : 'not verified'}
		/>
	);
};

const MaterialRow: React.FC<{ runId: string; run: TCore.Run }> = (props) => {
	const { runId, run } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const packs = useFeatureState(project.$catalog);
	const analysis = useFeatureState(project.$analysis);
	const [isOpen, setIsOpen] = React.useState(false);
	const [filter, setFilter] = React.useState('');
	const ref = React.useRef<HTMLButtonElement>(null);
	const listRef = React.useRef<HTMLDivElement>(null);

	const current = run.materialId != null ? document.parts[run.materialId] : null;
	const onList = Object.entries(document.parts).filter(([, part]) => part.definition.material != null);
	const fromCatalog = catalogParts(packs).filter(({ pack, part }) => part.material != null && !onList.some(([, listed]) => listed.origin?.packId === pack.manifest.id && listed.definition.id === part.id));
	const words = filter.trim().toLowerCase().split(/\s+/).filter((word) => word !== '');
	const fit = fitOfConnection(document, run, analysis, runId);
	const kindName = (kind: string): string => packs.flatMap((pack) => pack.portKinds).find((one) => one.id === kind)?.name ?? humanise(kind);
	const every = [
		...onList.map(([id, part]) => ({ id: `list:${id}`, label: part.definition.name, fit: materialFit(part.definition, fit), refused: kindsRefused(part.definition, fit), isListed: true })),
		...fromCatalog.map(({ pack, part }) => ({ id: `catalog:${pack.manifest.id}:${part.id}`, label: part.name, fit: materialFit(part, fit), refused: kindsRefused(part, fit), isListed: false }))
	]
		.filter((item) => words.every((word) => item.label.toLowerCase().includes(word)))
		.sort((a, b) => a.fit - b.fit || Number(b.isListed) - Number(a.isListed) || a.label.localeCompare(b.label, undefined, { numeric: true }));
	const items = every.filter((item) => item.refused.length === 0 || item.id === `list:${run.materialId ?? ''}`);
	// What can't go on this connection isn't a choice. Asked for by name, it says why.
	const refusals = new Map<string, string[]>();
	for (const item of every) {
		if (item.refused.length > 0 && item.id !== `list:${run.materialId ?? ''}`) {
			const reason = item.refused.map(kindName).join(' or ');
			refusals.set(reason, [...(refusals.get(reason) ?? []), item.label]);
		}
	}

	const pick = (id: string): void => {
		setIsOpen(false);
		setFilter('');
		if (id === 'none') {
			project.run('run.setMaterial', { id: runId, materialId: null });
		} else if (id.startsWith('list:')) {
			project.run('run.setMaterial', { id: runId, materialId: id.slice('list:'.length) });
		} else {
			const [, packId, partId] = /^catalog:([^:]+):(.*)$/.exec(id) ?? [];
			const entry = fromCatalog.find(({ pack, part }) => pack.manifest.id === packId && part.id === partId);
			if (entry != null) {
				const { partId: listId, commands } = addFromCatalogCommands(document, entry.pack, entry.part);
				// Drawing with it says how much is needed, so nothing extra is wanted on top
				project.runAll([...commands, { name: 'part.setExtraQuantity', input: { id: listId, extraQuantity: 0 } }, { name: 'run.setMaterial', input: { id: runId, materialId: listId } }]);
			}
		}
	};

	return (
		<div className="text-ui flex min-h-[24px] items-center justify-between gap-3 py-[3px]">
			<span className="text-ink-2 shrink-0">Material</span>
			<button
				aria-expanded={isOpen}
				className="text-ink hover:bg-hover -mx-1 min-w-0 truncate rounded-sm px-1 text-right"
				data-testid="material-button"
				onClick={() => {
					setIsOpen(!isOpen);
				}}
				ref={ref}
				type="button"
			>
				{current?.definition.name ?? <span className="text-ink-2">Choose</span>}
			</button>
			{isOpen ? (
				<Popover
					align="end"
					anchorRef={ref}
					label="Material"
					onClose={() => {
						setIsOpen(false);
					}}
					testId="material-menu"
					width={240}
				>
					{onList.length + fromCatalog.length > 8 ? (
						<div className="p-1.5 pb-0">
							<TextField
								autoFocus
								onChange={(event) => {
									setFilter(event.target.value);
								}}
								onKeyDown={(event) => {
									event.stopPropagation();
									if (event.key === 'Enter' && items[0] != null) {
										event.preventDefault();
										pick(items[0].id);
									} else if (event.key === 'ArrowDown') {
										event.preventDefault();
										listRef.current?.querySelector<HTMLElement>('[role=listbox]')?.focus();
									}
								}}
								placeholder="Find a material"
								value={filter}
							/>
						</div>
					) : null}
					<div
						className="max-h-[280px] overflow-y-auto"
						ref={listRef}
					>
						<MenuList
							items={[...(run.materialId != null && words.length === 0 ? [{ id: 'none', label: 'Undecided' }] : []), ...items.map(({ id, label }) => ({ id, label }))]}
							label="Material"
							leavesFocus={onList.length + fromCatalog.length > 8}
							onPick={pick}
							selected={run.materialId != null ? `list:${run.materialId}` : null}
						/>
						{[...refusals.entries()].map(([reason, names]) => (
							<div
								className="border-line text-ui text-ink-3 border-t px-3 py-1.5"
								data-testid="material-refused"
								key={reason}
							>
								{words.length > 0 ? (
									<>
										<div className="text-ink-2">Doesn't carry {reason}</div>
										{names.slice(0, 6).map((name) => (
											<div key={name}>{name}</div>
										))}
										{names.length > 6 ? <div>and {names.length - 6} more</div> : null}
									</>
								) : (
									<>Materials that don't carry {reason} aren't listed.</>
								)}
							</div>
						))}
					</div>
				</Popover>
			) : null}
		</div>
	);
};

/** What a material has to suit on this connection: the kinds at its ends, its conductors, and what the checks suggest */
function fitOfConnection(document: TCore.Project, run: TCore.Run, analysis: TCore.Analysis | null, runId: string): TFitInput {
	const value = (analysis?.suggestions ?? []).find((suggestion) => suggestion.runId === runId && suggestion.fix?.commands.some((command) => command.name === 'run.setMaterial'))?.value;
	return { kinds: kindsAtEnds(document, run.conductors), conductors: run.conductors.length, suggested: typeof value?.value === 'number' ? { value: value.value, unit: value.unit } : null };
}

const LENGTH_ESTIMATE = "Drawn on the canvas, not measured. It's used for the materials estimate, and checks that depend on length wait until you confirm it.";

const LengthRow: React.FC<{ runId: string; run: TCore.Run }> = (props) => {
	const { runId, run } = props;
	const project = useProjectCx();
	const [isEditing, setIsEditing] = React.useState(false);
	const { metres, status } = run.length;

	const confirmAt = (text: string): void => {
		const value = parseNumberInput(text);
		if (value != null) {
			project.run('run.confirmLength', { id: runId, metres: value });
		}
		setIsEditing(false);
	};

	const field = (
		<input
			aria-label="Real length in metres"
			autoFocus
			className="bg-control border-accent-strong mono-tabular text-ui text-ink h-[22px] w-[72px] rounded-sm border px-1 text-right outline-none!"
			data-testid="length-input"
			defaultValue={metres != null ? formatNumber(metres, 2) : ''}
			onBlur={(event) => {
				confirmAt(event.target.value);
			}}
			onFocus={(event) => {
				event.target.select();
			}}
			onKeyDown={(event) => {
				event.stopPropagation();
				if (event.key === 'Enter') {
					confirmAt(event.currentTarget.value);
				} else if (event.key === 'Escape') {
					setIsEditing(false);
				}
			}}
			placeholder="m"
		/>
	);

	if (isEditing) {
		return (
			<div className="text-ui flex min-h-[24px] items-center justify-between py-[3px]">
				<span className="text-ink-2">Length</span>
				{field}
			</div>
		);
	}

	if (metres == null) {
		return (
			<div className="text-ui flex min-h-[24px] items-center justify-between py-[3px]">
				<span className="text-ink-2">Length</span>
				<button
					className="mono-tabular text-ink-2 hover:bg-hover -mx-1 rounded-sm px-1"
					data-testid="length-add"
					onClick={() => {
						setIsEditing(true);
					}}
					type="button"
				>
					Type it
				</button>
			</div>
		);
	}

	return (
		<Explained
			aside={
				status === 'drawn' ? (
					<ControlButton
						data-testid="confirm-length"
						onClick={() => {
							project.run('run.confirmLength', { id: runId, metres });
						}}
						title="Say this drawn length is the real one"
					>
						Confirm
					</ControlButton>
				) : (
					<TextButton
						data-testid="unconfirm-length"
						onClick={() => {
							project.run('run.unconfirmLength', { id: runId });
						}}
						title="Go back to the length drawn on the canvas"
					>
						Use drawn
					</TextButton>
				)
			}
			explanation={status === 'drawn' ? { summary: LENGTH_ESTIMATE } : null}
			label="Length"
			testId="length-row"
			value={
				<button
					aria-label="Change length"
					className="hover:bg-hover -mx-1 rounded-sm px-1"
					data-testid="length-value"
					onClick={() => {
						setIsEditing(true);
					}}
					type="button"
				>
					{status === 'drawn' ? <span className="text-ink-2">≈ </span> : null}
					{formatNumber(metres, 2)} m{status === 'drawn' ? <span className="text-ink-2"> estimate</span> : <span className="text-ink-2"> confirmed</span>}
				</button>
			}
		/>
	);
};

const RollRow: React.FC<{ runId: string; materialId: string | null }> = (props) => {
	const { runId, materialId } = props;
	const project = useProjectCx();
	const analysis = useFeatureState(project.$analysis);
	const [isOpen, setIsOpen] = React.useState(false);
	const plan = analysis?.materials.rollPlans.find((candidate) => candidate.materialId === materialId);
	if (plan == null || materialId == null) {
		return null;
	}
	const index = plan.rolls.findIndex((roll) => roll.runs.some((run) => run.runId === runId));
	const roll = plan.rolls[index];
	if (roll == null) {
		return plan.unplanned.some((run) => run.runId === runId) ? (
			<FactRow
				isMono={false}
				label="Roll"
				value={<span className="text-ink-2">Not on a roll</span>}
			/>
		) : null;
	}

	return (
		<>
			<div className="text-ui flex min-h-[24px] items-center justify-between py-[3px]">
				<span className="text-ink-2">Roll</span>
				<button
					aria-expanded={isOpen}
					className="mono-tabular text-ink hover:bg-hover -mx-1 rounded-sm px-1"
					data-testid="roll-link"
					onClick={() => {
						setIsOpen(!isOpen);
					}}
					type="button"
				>
					{index + 1} of {plan.rolls.length}, {formatMetres(roll.leftover)} left
				</button>
			</div>
			{isOpen ? (
				<div className="border-line my-1.5 border-y py-1.5">
					<RollDetails materialId={materialId} />
				</div>
			) : null}
		</>
	);
};

/** What the checks read about how this runs, in its domain's words, and the spare length. Findable, and quiet until asked for. */
const ConditionsSection: React.FC<{ runId: string; run: TCore.Run }> = (props) => {
	const { runId, run } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const [isOpen, setIsOpen] = React.useState(false);
	const stated = new Set([...Object.keys(run.conditions ?? {}), ...Object.keys(document.conditions ?? {})]).size;

	return (
		<PanelSection>
			<button
				aria-expanded={isOpen}
				className="text-ui text-ink-2 hover:text-ink flex w-full items-center justify-between"
				data-testid="conditions-toggle"
				onClick={() => {
					setIsOpen(!isOpen);
				}}
				type="button"
			>
				<span>Conditions and spare length</span>
				<span className="mono-tabular">{stated > 0 || run.extraMetres > 0 ? stated + (run.extraMetres > 0 ? 1 : 0) : ''}</span>
			</button>
			{isOpen ? (
				<div className="mt-2 flex flex-col gap-1.5">
					<ConnectionConditions
						run={run}
						runId={runId}
					/>
					<div className="text-ui flex min-h-[24px] items-center justify-between">
						<span className="text-ink-2">Spare on the roll</span>
						<input
							aria-label="Spare metres on the roll"
							className="bg-control border-line-strong focus:border-accent-strong mono-tabular text-ui text-ink h-[22px] w-[72px] rounded-sm border px-1 text-right outline-none!"
							defaultValue={run.extraMetres > 0 ? String(run.extraMetres) : ''}
							onBlur={(event) => {
								const metres = parseNumberInput(event.target.value) ?? 0;
								if (metres !== run.extraMetres) {
									project.run('run.setExtraMetres', { id: runId, extraMetres: metres });
								}
							}}
							onKeyDown={(event) => {
								event.stopPropagation();
							}}
							placeholder="0 m"
						/>
					</div>
				</div>
			) : null}
		</PanelSection>
	);
};

// MARK: - Frame, note, joint

const FrameSelected: React.FC<{ frameId: string }> = (props) => {
	const { frameId } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const frame = document.frames[frameId];
	if (frame == null) {
		return null;
	}
	const inside = Object.values(document.placements).filter((placement) => placement.frameId === frameId);
	const group = frame.groupId != null ? document.groups[frame.groupId] : null;

	return (
		<>
			<div className="px-4 pt-3 pb-3">
				<NameField
					label="Frame name"
					onCommit={(name) => {
						project.run('frame.update', { id: frameId, name });
					}}
					value={frame.name}
				/>
				<div className="text-ui text-ink-2 mt-1">{inside.length === 1 ? '1 part' : `${String(inside.length)} parts`}</div>
			</div>
			<ArrangeSection refs={[{ kind: 'frame', id: frameId }]} />
			<PanelSection>
				<FactRow
					label="Size"
					value={`${formatNumber(frame.width)} × ${formatNumber(frame.height)} mm`}
				/>
				<label className="text-ui flex min-h-[24px] items-center justify-between py-[3px]">
					<span className="text-ink-2">Real size</span>
					<input
						aria-label="Real size"
						checked={frame.isRealSize}
						className="accent-[var(--color-accent-strong)]"
						data-testid="frame-real-size"
						onChange={(event) => {
							project.run('frame.update', { id: frameId, isRealSize: event.target.checked });
						}}
						type="checkbox"
					/>
				</label>
				<p className="text-ui text-ink-2 mt-1">{frame.isRealSize ? 'Distances drawn in this frame are real distances, so lengths inside it are estimates to confirm.' : 'Drawn distances mean nothing here, so lengths stay unknown until typed.'}</p>
				{group != null ? (
					<FactRow
						isMono={false}
						label="Group"
						value={group.name}
					/>
				) : null}
			</PanelSection>
			<CostOf
				partIds={inside.map((placement) => placement.partId)}
				title="In this frame"
			/>
		</>
	);
};

const NoteSelected: React.FC<{ noteId: string }> = (props) => {
	const { noteId } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const note = document.notes[noteId];
	const [text, setText] = React.useState(note?.text ?? '');
	if (note == null) {
		return null;
	}

	return (
		<div className="px-4 pt-3">
			<h2 className="text-title text-ink mb-2 font-semibold">Note</h2>
			<textarea
				aria-label="Note text"
				className="bg-control border-line-strong focus:border-accent-strong text-body text-ink min-h-[96px] w-full resize-y rounded-md border p-2 outline-none!"
				data-testid="note-text"
				onBlur={() => {
					if (text !== note.text) {
						project.run('note.update', { id: noteId, text });
					}
				}}
				onChange={(event) => {
					setText(event.target.value);
				}}
				onKeyDown={(event) => {
					event.stopPropagation();
				}}
				value={text}
			/>
		</div>
	);
};

const JointSelected: React.FC<{ jointId: string }> = (props) => {
	const { jointId } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const joint = document.joints[jointId];
	if (joint == null) {
		return null;
	}

	return (
		<>
			<div className="px-4 pt-3 pb-3">
				<div className="text-ui text-ink-2">Joined with no cable</div>
				<h2 className="text-title text-ink mt-1 font-semibold">{jointName(document, jointId)}</h2>
			</div>
			<PanelSection>
				<FactRow
					isMono={false}
					label={placementName(document, joint.a.placementId)}
					value={<span className="text-ink-2">{portName(document, joint.a)}</span>}
				/>
				<FactRow
					isMono={false}
					label={placementName(document, joint.b.placementId)}
					value={<span className="text-ink-2">{portName(document, joint.b)}</span>}
				/>
			</PanelSection>
		</>
	);
};

const NameField: React.FC<{ value: string; label: string; onCommit: (name: string) => void }> = (props) => {
	const { value, label, onCommit } = props;
	const [text, setText] = React.useState(value);
	const [seen, setSeen] = React.useState(value);
	if (value !== seen) {
		setSeen(value);
		setText(value);
	}

	const commit = (): void => {
		const trimmed = text.trim();
		if (trimmed !== '' && trimmed !== value) {
			onCommit(trimmed);
		} else {
			setText(value);
		}
	};

	return (
		<input
			aria-label={label}
			className="text-title text-ink hover:border-line focus:border-accent-strong -mx-1 w-[calc(100%+8px)] rounded-sm border border-transparent bg-transparent px-1 font-semibold tracking-[var(--tracking-title)] outline-none!"
			data-testid="name-field"
			onBlur={commit}
			onChange={(event) => {
				setText(event.target.value);
			}}
			onKeyDown={(event) => {
				event.stopPropagation();
				if (event.key === 'Enter') {
					event.currentTarget.blur();
				}
			}}
			value={text}
		/>
	);
};

// MARK: - Arranging

/** Where it sits, and for several how they line up. A field reads the selection as one box. Only what applies shows. */
const ArrangeSection: React.FC<{ refs: TCanvasRef[] }> = (props) => {
	const { refs } = props;
	const { canvas } = usePanels();
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const box = canvas.selectionBox();
	const movable = refs.filter((ref) => ref.kind === 'placement' || ref.kind === 'frame' || ref.kind === 'note');
	if (box == null || movable.length === 0) {
		return null;
	}
	const units = canvas.selectionUnits();
	const only = movable.length === 1 && movable[0]?.kind === 'placement' ? document.placements[movable[0].id] : null;

	return (
		<PanelSection testId="arrange-section">
			{units >= 2 ? (
				<div
					className="mb-2 flex items-center justify-between"
					data-testid="align-buttons"
				>
					{ALIGN_BUTTONS.map(([edge, label]) => (
						<ArrangeButton
							key={edge}
							label={label}
							onPress={() => {
								canvas.alignSelection(edge);
							}}
							shape={edge}
						/>
					))}
					{units >= 3 ? (
						<>
							<span className="bg-line mx-0.5 h-[14px] w-px" />
							<ArrangeButton
								label="Distribute horizontally"
								onPress={() => {
									canvas.distributeSelection('x');
								}}
								shape="distribute-x"
							/>
							<ArrangeButton
								label="Distribute vertically"
								onPress={() => {
									canvas.distributeSelection('y');
								}}
								shape="distribute-y"
							/>
						</>
					) : null}
				</div>
			) : null}
			<div className="grid grid-cols-3 gap-1.5">
				<NumberField
					label="X"
					onCommit={(x) => {
						canvas.moveSelectionTo({ x });
					}}
					testId="position-x"
					title="Left edge, in millimetres"
					value={box.x}
				/>
				<NumberField
					label="Y"
					onCommit={(y) => {
						canvas.moveSelectionTo({ y });
					}}
					testId="position-y"
					title="Top edge, in millimetres"
					value={box.y}
				/>
				{only != null ? (
					<NumberField
						label="∠"
						onCommit={(degrees) => {
							canvas.rotateSelectionTo(((Math.round(degrees / 90) % 4) + 4) % 4);
						}}
						step={90}
						testId="position-rotation"
						title="Rotation, in quarter turns"
						unit="°"
						value={only.rotation * 90}
					/>
				) : null}
			</div>
		</PanelSection>
	);
};

const ALIGN_BUTTONS = [
	['left', 'Align left'],
	['center-x', 'Align horizontal centres'],
	['right', 'Align right'],
	['top', 'Align top'],
	['center-y', 'Align vertical centres'],
	['bottom', 'Align bottom']
] as const;

const ArrangeButton: React.FC<{ shape: React.ComponentProps<typeof IconArrange>['shape']; label: string; onPress: () => void }> = (props) => {
	const { shape, label, onPress } = props;

	return (
		<button
			aria-label={label}
			className="text-ink-2 hover:bg-hover hover:text-ink active:bg-press grid size-[26px] place-items-center rounded-md"
			data-testid={`arrange-${shape}`}
			onClick={onPress}
			title={label}
			type="button"
		>
			<IconArrange shape={shape} size={16} />
		</button>
	);
};

/** A number with its letter inside. Enter or leaving keeps it, Esc goes back, and arrows step it. */
const NumberField: React.FC<{ label: string; value: number; onCommit: (value: number) => void; step?: number; unit?: string; title: string; testId: string }> = (props) => {
	const { label, value, onCommit, step = 1, unit = '', title, testId } = props;
	const shown = `${formatNumber(value, 1)}${unit}`;
	const [text, setText] = React.useState(shown);
	const [seen, setSeen] = React.useState(shown);
	if (shown !== seen) {
		setSeen(shown);
		setText(shown);
	}

	const parse = (raw: string): number | null => {
		const cleaned = raw.replace(/[°\s]/g, '').replace('−', '-');
		const size = parseNumberInput(cleaned.replace(/^-/, ''));
		return size != null ? (cleaned.startsWith('-') ? -size : size) : null;
	};
	const commit = (): void => {
		const next = parse(text);
		if (next == null) {
			setText(shown);
		} else if (Math.abs(next - value) > 1e-6) {
			onCommit(next);
		}
	};

	return (
		<label
			className="bg-control border-line-strong focus-within:border-accent-strong text-ui flex h-[26px] min-w-0 items-center gap-1 rounded-md border px-1.5"
			title={title}
		>
			<span className="text-ink-3 shrink-0 select-none">{label}</span>
			<input
				aria-label={title}
				className="mono-tabular text-ink w-full min-w-0 bg-transparent text-right outline-none!"
				data-testid={testId}
				onBlur={commit}
				onChange={(event) => {
					setText(event.target.value);
				}}
				onFocus={(event) => {
					event.target.select();
				}}
				onKeyDown={(event) => {
					event.stopPropagation();
					if (event.key === 'Enter') {
						commit();
					} else if (event.key === 'Escape') {
						setText(shown);
						event.currentTarget.blur();
					} else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
						event.preventDefault();
						onCommit(value + (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? step * 10 : step));
					}
				}}
				value={text}
			/>
		</label>
	);
};

// MARK: - Several

/** What several things add up to, and if they share a group, the group's name */
const ManySelected: React.FC<{ refs: TCanvasRef[] }> = (props) => {
	const { refs } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const findings = useThingFindings(
		refs.flatMap((ref) => (ref.kind === 'placement' ? [ref.id] : [])),
		refs.flatMap((ref) => (ref.kind === 'run' ? [ref.id] : []))
	);

	const placements = refs.flatMap((ref) => (ref.kind === 'placement' ? [document.placements[ref.id]] : []));
	const frames = refs.flatMap((ref) => (ref.kind === 'frame' ? [document.frames[ref.id]] : []));
	const groupIds = new Set([...placements, ...frames].map((item) => item?.groupId ?? null));
	const onlyGroupId = groupIds.size === 1 ? [...groupIds][0] : null;
	const group = onlyGroupId != null ? document.groups[onlyGroupId] : null;

	const counts = new Map<string, number>();
	for (const ref of refs) {
		const label = KIND_LABEL[ref.kind];
		counts.set(label, (counts.get(label) ?? 0) + 1);
	}

	return (
		<>
			<div className="px-4 pt-3 pb-3">
				{group != null && onlyGroupId != null ? (
					<NameField
						label="Group name"
						onCommit={(name) => {
							project.run('group.rename', { id: onlyGroupId, name });
						}}
						value={group.name}
					/>
				) : (
					<h2 className="text-title text-ink font-semibold tracking-[var(--tracking-title)]">{refs.length} selected</h2>
				)}
				<div
					className="text-ui text-ink-2 mt-1"
					data-testid="selection-counts"
				>
					{[...counts.entries()].map(([label, count]) => `${String(count)} ${count === 1 ? label : `${label}s`}`).join(', ')}
				</div>
			</div>
			<ArrangeSection refs={refs} />
			<ThingFindings findings={findings} />
			<CostOf
				partIds={placements.flatMap((placement) => (placement != null ? [placement.partId] : []))}
				title="Parts"
			/>
		</>
	);
};

const KIND_LABEL: Record<TCanvasRef['kind'], string> = { placement: 'part', frame: 'frame', run: 'connection', joint: 'joint', note: 'note' };

/** The list price of what's selected, per currency, and honest about what has no price */
const CostOf: React.FC<{ partIds: string[]; title: string }> = (props) => {
	const { partIds, title } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	if (!partIds.length) {
		return null;
	}
	const cents = new Map<string, number>();
	let unpriced = 0;
	for (const partId of partIds) {
		const price = document.parts[partId]?.definition.price;
		if (price == null) {
			unpriced += 1;
		} else {
			cents.set(price.currency, (cents.get(price.currency) ?? 0) + Math.round(price.amount * 100));
		}
	}

	return (
		<PanelSection title={title}>
			{[...cents.entries()].map(([currency, amount]) => (
				<FactRow
					key={currency}
					label="List price"
					value={formatMoney(amount / 100, currency)}
				/>
			))}
			{unpriced > 0 ? (
				<FactRow
					label="No price"
					value={String(unpriced)}
				/>
			) : null}
		</PanelSection>
	);
};

// MARK: - Roll

/** A material picked up as a roll: how much is left, and which connections it feeds */
const RollSelected: React.FC<{ materialId: string }> = (props) => {
	const { materialId } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const part = document.parts[materialId];
	if (part == null) {
		return null;
	}

	return (
		<>
			<div className="px-4 pt-3 pb-3">
				<PartHeading definition={part.definition} />
			</div>
			<PanelSection>
				<RollDetails materialId={materialId} />
			</PanelSection>
		</>
	);
};

const RollDetails: React.FC<{ materialId: string }> = (props) => {
	const { materialId } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const analysis = useFeatureState(project.$analysis);
	const { canvas } = usePanels();

	const part = document.parts[materialId];
	const plan = analysis?.materials.rollPlans.find((candidate) => candidate.materialId === materialId);
	const standing = part != null ? rollStanding(part.definition, plan) : null;
	const longest = Math.max(1, ...(plan?.rolls.map((roll) => roll.length) ?? [1]));
	const runs = Object.entries(document.runs).filter(([, run]) => run.materialId === materialId);
	const estimate = plan?.isEstimate === true ? '~' : '';

	return (
		<div data-testid="roll-details">
			<FactRow
				label="Left on the roll"
				testId="roll-left"
				value={standing?.left != null ? rollLeftText(standing, standing.left) : 'cut to length'}
			/>
			{plan != null ? (
				<FactRow
					label="Rolls needed"
					value={`${estimate}${String(plan.rolls.length)}`}
				/>
			) : null}
			{plan != null ? (
				<div className="my-2">
					<RollBars
						document={document}
						focusRun={(runId) => {
							canvas.focusItems([{ kind: 'run', id: runId }]);
						}}
						longest={longest}
						plan={plan}
					/>
				</div>
			) : null}
			{runs.length > 0 ? (
				<div data-testid="roll-runs">
					<h4 className="text-ui text-ink mt-2 mb-0.5 font-semibold">Feeding</h4>
					{runs.map(([id, run]) => (
						<button
							className="text-ui text-ink hover:bg-hover -mx-1 flex min-h-[24px] w-[calc(100%+2*var(--spacing))] items-center justify-between gap-3 rounded-sm px-1 text-left"
							key={id}
							onClick={() => {
								canvas.focusItems([{ kind: 'run', id }]);
							}}
							type="button"
						>
							<span className="min-w-0 truncate">{connectionName(document, id)}</span>
							<span className="mono-tabular text-ink-2 shrink-0">{run.length.metres != null ? formatMetres(run.length.metres) : 'unknown'}</span>
						</button>
					))}
				</div>
			) : null}
		</div>
	);
};
