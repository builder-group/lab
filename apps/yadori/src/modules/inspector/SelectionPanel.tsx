import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { cn } from '@/lib';
import { materialSize } from '@/modules/catalog/catalog-search';
import { connectionName, jointName, placementName, portName } from '@/modules/parts/part-names';
import { FactsTable, hasFacts, PartFigures, PartHeading, PartLinks, PartNote, PartPurchase, PortsList, SizeUnknown } from '@/modules/parts/PartDetails';
import { rollLeftText, rollStanding } from '@/modules/canvas/rolls';
import { RollBars } from '@/modules/parts/RollPlan';
import { jointLead, originOf, ownPartStarts, pinnedDefinition, useProjectCx } from '@/modules/project';
import { factWordings } from './fact-wording';
import { useShellCx } from '@/modules/shell';
import { findingView, readingView, suggestionView, type TFindingView, type TSuggestionView } from './analysis-fields';
import { AssumedConditions, ConnectionConditions } from './Conditions';
import { Explained, type TExplanation } from './Explain';
import { formatFactValue, formatMetres, formatMoney, formatNumber, formatSize, humanise, parseNumberInput } from './format';
import { ControlButton, FactRow, MenuList, PanelSection, Popover, ProposedValue, SeverityGlyph, TextButton, TextField } from './kit';
import { IconArrange } from '@/modules/shell';
import { MaterialMenu } from './MaterialMenu';
import { statedWords } from './stated-by-agent';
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
	const connections = Object.keys(document.runs).length;
	const joints = Object.keys(document.joints).length;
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
					{joints > 0 ? `, ${joints === 1 ? '1 joint' : `${String(joints)} joints`}` : ''}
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
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const [showsWaiting, setShowsWaiting] = React.useState(false);
	const [openTitle, setOpenTitle] = React.useState<string | null>(null);
	if (!findings.length) {
		return null;
	}
	const found = findings.filter((finding) => finding.severity !== 'not-verified');
	const waiting = findings.filter((finding) => finding.severity === 'not-verified');
	// The same words several times, as on a part with four connections, are one line with a count, opening to which ones
	const sameWords = new Map<string, TFindingView[]>();
	for (const finding of found) {
		sameWords.set(finding.title, [...(sameWords.get(finding.title) ?? []), finding]);
	}
	const placeName = (finding: TFindingView): string => {
		const [runId] = finding.runIds;
		const [placementId] = finding.placementIds;
		return runId != null ? connectionName(document, runId) : placementId != null ? placementName(document, placementId) : finding.title;
	};
	// Two connections between the same two parts, such as a pair of + and -, are told apart by their ports
	const portsOf = (finding: TFindingView): string | null => {
		const conductor = document.runs[finding.runIds[0] ?? '']?.conductors[0];
		return conductor != null ? `${portName(document, conductor.a)} to ${portName(document, conductor.b)}` : null;
	};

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
			<span className="min-w-0 flex-1 py-[3px]">
				{finding.title}
				{finding.isProposed ? <span className="text-ink-2 block" data-testid="thing-proposal">Agent proposes dismissing</span> : null}
			</span>
		</button>
	);

	return (
		<PanelSection testId="thing-findings">
			{[...sameWords.entries()].map(([title, same]) =>
				same.length === 1 ? (
					same.map(row)
				) : (
					<React.Fragment key={title}>
						<button
							aria-expanded={openTitle === title}
							className="text-ui text-ink hover:bg-hover -mx-1 flex min-h-[24px] w-[calc(100%+2*var(--spacing))] items-start gap-2 rounded-sm px-1 text-left [&>[role=img]]:mt-[7px]"
							data-testid="thing-same"
							onClick={() => {
								setOpenTitle(openTitle === title ? null : title);
							}}
							type="button"
						>
							<SeverityGlyph severity={same[0]?.severity ?? 'warning'} />
							<span className="min-w-0 flex-1 py-[3px]">{title}</span>
							<span className="mono-tabular text-ink-2 shrink-0 py-[3px]">{same.length}</span>
						</button>
						{openTitle === title
							? same.map((finding) => (
									<button
										className="text-ui text-ink-2 hover:bg-hover hover:text-ink -mx-1 block w-[calc(100%+2*var(--spacing))] rounded-sm py-[3px] pr-1 pl-[20px] text-left"
										data-testid="thing-same-place"
										key={finding.instanceKey}
										onClick={() => {
											shell.openRight({ kind: 'checks', instanceKey: finding.instanceKey });
										}}
										type="button"
									>
										{placeName(finding)}
										{same.filter((other) => placeName(other) === placeName(finding)).length > 1 && portsOf(finding) != null ? <span className="text-ink-3 block">{portsOf(finding)}</span> : null}
									</button>
								))
							: null}
					</React.Fragment>
				)
			)}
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

/** What an agent stated or closed on this thing, only where there is some. Its length says so on its own row. */
const ThingByAgent: React.FC<{ placementId?: string; partId?: string; runId?: string }> = (props) => {
	const { placementId, partId, runId } = props;
	const project = useProjectCx();
	const analysis = useFeatureState(project.$analysis);
	const packs = useFeatureState(project.$catalog);
	const shell = useShellCx();
	const [isOpen, setIsOpen] = React.useState(false);
	const stated = (analysis?.statedByAgent ?? []).filter((item) => (partId != null && item.partId === partId) || (runId != null && item.runId === runId && item.name !== 'length'));
	const closed = (analysis?.findings ?? []).filter((finding) => finding.isDismissed && finding.dismissal?.by === 'agent' && ((placementId != null && finding.placementIds.includes(placementId)) || (runId != null && finding.runIds.includes(runId))));
	if (!stated.length && !closed.length) {
		return null;
	}
	const words = stated.map((item) => statedWords(item, packs)).join(', ');

	return (
		<PanelSection testId="thing-by-agent">
			{stated.length > 0 ? (
				<TextButton
					aria-expanded={isOpen}
					className={cn('block w-full', !isOpen && 'truncate')}
					data-testid="thing-stated-by-agent"
					onClick={() => {
						setIsOpen(!isOpen);
					}}
					title={words}
				>
					Stated by agent: {words}
				</TextButton>
			) : null}
			{closed.length > 0 ? (
				<TextButton
					className="block w-full truncate"
					data-testid="thing-dismissed-by-agent"
					onClick={() => {
						shell.openRight({ kind: 'checks', instanceKey: closed[0]?.instanceKey ?? null });
					}}
				>
					{closed.length === 1 ? '1 check dismissed by agent' : `${String(closed.length)} checks dismissed by agent`}
				</TextButton>
			) : null}
		</PanelSection>
	);
};

// MARK: - Part

const FACTS_KEY = 'yadori.facts-open';

function readFactsOpen(): boolean {
	try {
		return window.localStorage.getItem(FACTS_KEY) === '1';
	} catch {
		return false;
	}
}

/** A part's facts, one press away and staying open for the next part once opened. What it is and what's wrong with it come first. */
const FoldedFacts: React.FC<{ children: React.ReactNode }> = (props) => {
	const { children } = props;
	const [isOpen, setIsOpen] = React.useState(readFactsOpen);

	return (
		<PanelSection testId="part-facts-section">
			<button
				aria-expanded={isOpen}
				className="text-ui text-ink hover:text-ink-2 flex w-full items-center justify-between font-semibold"
				data-testid="part-facts-toggle"
				onClick={() => {
					const next = !isOpen;
					setIsOpen(next);
					try {
						window.localStorage.setItem(FACTS_KEY, next ? '1' : '0');
					} catch {
						// Storage is a convenience here. Without it, the facts start closed next time.
					}
				}}
				type="button"
			>
				<span>Facts</span>
			</button>
			{isOpen ? <div className="mt-1.5">{children}</div> : null}
		</PanelSection>
	);
};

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
			<ThingFindings findings={findings} />
			<PartNote definition={definition} packId={part.origin?.packId ?? null} />
			<ThingByAgent partId={placement.partId} placementId={placementId} />
			<NothingToConnect partId={placement.partId} definition={definition} />
			<StatedFacts partId={placement.partId} definition={definition} />
			{suggestions.map((suggestion) => (
				<PanelSection key={suggestion.instanceKey}>
					<SuggestionRow suggestion={suggestion} />
				</PanelSection>
			))}
			<ArrangeSection refs={[{ kind: 'placement', id: placementId }]} />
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
				<FoldedFacts>
					<FactsTable
						definition={definition}
						limit={6}
						partId={placement.partId}
						showsSources={false}
					/>
				</FoldedFacts>
			) : null}
			<PortsList definition={definition} />
			<PlacementLabel placementId={placementId} />
		</>
	);
};

/** A part with no ports can't be wired, so it says so where it can be answered: what does it connect with? */
const NothingToConnect: React.FC<{ partId: string; definition: TCore.PartDefinition }> = (props) => {
	const { partId, definition } = props;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const starts = ownPartStarts(packs);
	if ((definition.ports?.length ?? 0) > 0 || definition.material != null || starts.length === 0) {
		return null;
	}
	return (
		<PanelSection>
			<p className="text-ui text-ink-2 mb-1" data-testid="nothing-to-connect">
				It has nothing to connect to yet. What does it connect with?
			</p>
			<div className="flex flex-wrap gap-1">
				{starts.map((start) => (
					<ControlButton
						data-testid="own-part-start"
						key={start.part.id}
						onClick={() => {
							project.run('part.startFrom', { id: partId, definition: pinnedDefinition(start.pack, start.part), origin: originOf(start.pack) });
						}}
						title={start.connects}
					>
						{start.label}
					</ControlButton>
				))}
			</div>
		</PanelSection>
	);
};

/** What a pack lets a person state on the part, when no data sheet has said it */
const StatedFacts: React.FC<{ partId: string; definition: TCore.PartDefinition }> = (props) => {
	const { partId, definition } = props;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const wordings = factWordings(packs);
	const rows = (definition.behaviours ?? []).flatMap((behaviour) =>
		Object.entries(behaviour.facts ?? {}).flatMap(([name, fact]) => {
			const wording = wordings.get(name);
			return wording?.statedIn != null && (fact == null || fact.source == null) ? [{ behaviour: behaviour.type, name, label: wording.name ?? humanise(name), unit: wording.statedIn, value: typeof fact?.value === 'number' ? fact.value : null }] : [];
		})
	);
	if (rows.length === 0) {
		return null;
	}
	return (
		<PanelSection>
			{rows.map((row) => (
				<StatedFactRow
					key={`${row.behaviour}:${row.name}`}
					label={row.label}
					onCommit={(value) => {
						project.run('part.setFact', { id: partId, behaviour: row.behaviour, name: row.name, value, unit: value != null ? row.unit : null });
					}}
					unit={row.unit}
					value={row.value}
				/>
			))}
		</PanelSection>
	);
};

const StatedFactRow: React.FC<{ label: string; unit: string; value: number | null; onCommit: (value: number | null) => void }> = (props) => {
	const { label, unit, value, onCommit } = props;
	const shown = value != null ? String(value) : '';
	const [text, setText] = React.useState(shown);
	const [seen, setSeen] = React.useState(shown);
	if (shown !== seen) {
		setSeen(shown);
		setText(shown);
	}
	const commit = (): void => {
		const next = text.trim() === '' ? null : parseNumberInput(text);
		if (next == null && text.trim() !== '') {
			setText(shown);
		} else if (next !== value) {
			onCommit(next);
		}
	};
	return (
		<label className="text-ui flex h-[26px] items-center gap-2" data-testid="stated-fact">
			<span className="text-ink-2 flex-1">{label}</span>
			<span className="bg-control border-line-strong focus-within:border-accent-strong flex h-[26px] w-[92px] items-center gap-1 rounded-md border px-1.5">
				<input
					aria-label={label}
					className="mono-tabular text-ink placeholder:text-ink-3 w-full min-w-0 bg-transparent text-right outline-none!"
					data-testid="stated-fact-input"
					onBlur={commit}
					onChange={(event) => {
						setText(event.target.value);
					}}
					onKeyDown={(event) => {
						event.stopPropagation();
						if (event.key === 'Enter') {
							commit();
						} else if (event.key === 'Escape') {
							setText(shown);
							event.currentTarget.blur();
						}
					}}
					placeholder="unknown"
					value={text}
				/>
				<span className="mono-tabular text-ink-3 shrink-0">{unit}</span>
			</span>
		</label>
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
	const hero = materialValue ?? (primary?.value != null ? <ProposedValue>{formatFactValue(primary.value.value, primary.value.unit)}</ProposedValue> : null);
	const heroExplanation: TExplanation | null = primary?.summary != null ? { summary: primary.summary, working: primary.working, source: primary.source, guideId: primary.guideId, sizing: primary.sizing, about } : null;
	const kindName = material?.definition.material != null ? humanise(material.definition.material.kind) : 'Connection';

	const why =
		primary?.why != null ? (
			<p className="text-ui text-ink-2 mt-1.5" data-testid="suggestion-why">
				{primary.why}
			</p>
		) : null;
	const suggestionLine =
		material == null && primary != null ? (
			<>
				<div className="mt-2 flex items-center gap-2">
					{primary.fix != null ? (
						<ControlButton
							data-testid="accept-suggestion"
							isPrimary={!primary.hasBetterWay}
							onClick={() => {
								project.runAll(primary.fix?.commands ?? []);
							}}
						>
							{primary.fix.label}
						</ControlButton>
					) : null}
					<span className="text-ui text-ink-2">Suggested</span>
				</div>
				{why}
			</>
		) : material != null && primary?.isHandPicked === true && primary.value != null ? (
			<>
				<div className="text-ui text-ink-2 mt-1.5">
					Suggested{' '}
						<span className="mono-tabular">
							<ProposedValue>{formatFactValue(primary.value.value, primary.value.unit)}</ProposedValue>
						</span>{' '}
						beside your choice
				</div>
				{why}
			</>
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
			<ThingByAgent runId={runId} />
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
	const restsOnConditions = suggestion.sizing?.assumptions.some((assumption) => /^(Installation|Temperature|Bundling) unknown/.test(assumption)) === true;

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
			label={`Suggested ${humanise(suggestion.kind).toLowerCase()}`}
			testId="suggestion-row"
			value={suggestion.value != null ? <ProposedValue>{formatFactValue(suggestion.value.value, suggestion.value.unit)}</ProposedValue> : 'not verified'}
		>
			{restsOnConditions ? <div className="text-micro text-ink-3 text-right font-sans">Going by assumed conditions</div> : null}
		</Explained>
	);
};

const MaterialRow: React.FC<{ runId: string; run: TCore.Run }> = (props) => {
	const { runId, run } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const current = run.materialId != null ? document.parts[run.materialId] : null;

	return (
		<MaterialChooser
			label={current?.definition.name}
			runIds={[runId]}
		/>
	);
};

/** One row that opens the chooser, for one connection or for many as one */
const MaterialChooser: React.FC<{ runIds: string[]; label: string | undefined }> = (props) => {
	const { runIds, label } = props;
	const { canvas } = usePanels();
	const [isOpen, setIsOpen] = React.useState(false);
	const ref = React.useRef<HTMLButtonElement>(null);
	const isAsked = useFeatureState(canvas.$isMaterialAsked);
	React.useEffect(() => {
		if (isAsked) {
			setIsOpen(true);
			canvas.$isMaterialAsked.set(false);
		}
	}, [canvas, isAsked]);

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
				{label ?? <span className="text-ink-2">Choose</span>}
			</button>
			{isOpen ? (
				<MaterialMenu
					anchorRef={ref}
					onClose={() => {
						setIsOpen(false);
					}}
					runIds={runIds}
				/>
			) : null}
		</div>
	);
};

const LENGTH_ESTIMATE = "Drawn on the canvas, not measured. It's used for the materials estimate, and checks that depend on length wait until you confirm it.";

const LengthRow: React.FC<{ runId: string; run: TCore.Run }> = (props) => {
	const { runId, run } = props;
	const project = useProjectCx();
	const [isEditing, setIsEditing] = React.useState(false);
	const { metres, status, by } = run.length;
	const isByAgent = status === 'confirmed' && by === 'agent';

	const confirmAt = (text: string, isDeliberate = false): void => {
		const value = parseNumberInput(text);
		// Looking at an agent's length and leaving doesn't make it the person's. Enter on it does.
		if (value != null && (isDeliberate || !isByAgent || formatNumber(value, 2) !== formatNumber(metres ?? Number.NaN, 2))) {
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
					confirmAt(event.currentTarget.value, true);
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
					{formatNumber(metres, 2)} m{status === 'drawn' ? <span className="text-ink-2"> estimate</span> : <span className="text-ink-2"> {isByAgent ? 'stated by agent' : 'confirmed'}</span>}
				</button>
			}
		/>
	);
};

/** Several connections' lengths in one line, and the ones still drawn all confirmed in one press, as one Undo step */
const LengthsRow: React.FC<{ runIds: string[] }> = (props) => {
	const { runIds } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const lengths = runIds.flatMap((id) => {
		const metres = document.runs[id]?.length.metres;
		return metres != null ? [{ id, metres, isDrawn: document.runs[id]?.length.status === 'drawn' }] : [];
	});
	if (!lengths.length) {
		return null;
	}
	const drawn = lengths.filter((one) => one.isDrawn);
	const total = lengths.reduce((sum, one) => sum + one.metres, 0);

	return (
		<FactRow
			aside={
				drawn.length > 0 ? (
					<ControlButton
						data-testid="confirm-lengths"
						onClick={() => {
							project.runAll(drawn.map(({ id, metres }) => ({ name: 'run.confirmLength', input: { id, metres } })));
						}}
						title="Say these drawn lengths are the real ones"
					>
						Confirm {drawn.length}
					</ControlButton>
				) : null
			}
			label="Length"
			testId="lengths-row"
			value={
				<>
					{drawn.length > 0 ? <span className="text-ink-2">≈ </span> : null}
					{formatNumber(total, 2)} m{drawn.length === 0 ? <span className="text-ink-2"> confirmed</span> : null}
				</>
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
	const { canvas } = usePanels();
	const document = useFeatureState(project.$document);
	const resizing = useFeatureState(canvas.$frameResize);
	const frame = document.frames[frameId];
	if (frame == null) {
		return null;
	}
	const frameBox = resizing?.id === frameId ? resizing.box : frame;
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
					value={`${formatNumber(frameBox.width)} × ${formatNumber(frameBox.height)} mm`}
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
	const packs = useFeatureState(project.$catalog);
	const joint = document.joints[jointId];
	if (joint == null) {
		return null;
	}

	return (
		<>
			<div className="px-4 pt-3 pb-3">
				<div className="text-ui text-ink-2">{jointLead(document, packs, joint)}</div>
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
	const moving = useFeatureState(canvas.$moveOffset);
	const resizing = useFeatureState(canvas.$frameResize);
	const atRest = canvas.selectionBox();
	const movable = refs.filter((ref) => ref.kind === 'placement' || ref.kind === 'frame' || ref.kind === 'note');
	if (atRest == null || movable.length === 0) {
		return null;
	}
	// Under a drag it says where the thing is now, not where it was
	const box = resizing != null && refs.some((ref) => ref.kind === 'frame' && ref.id === resizing.id) ? resizing.box : moving != null ? { ...atRest, x: atRest.x + moving.dx, y: atRest.y + moving.dy } : atRest;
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

	const runIds = refs.flatMap((ref) => (ref.kind === 'run' ? [ref.id] : []));
	const materials = new Set(runIds.map((id) => document.runs[id]?.materialId ?? null));
	const commonMaterial = materials.size === 1 ? [...materials][0] : null;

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
			{runIds.length > 1 ? (
				<PanelSection>
					<MaterialChooser
						label={commonMaterial != null ? (document.parts[commonMaterial]?.definition.name ?? undefined) : undefined}
						runIds={runIds}
					/>
					<LengthsRow runIds={runIds} />
				</PanelSection>
			) : null}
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
