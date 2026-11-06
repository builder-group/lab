import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { findingView, notConnectedList, notCoveredList, SEVERITY_LABEL, SEVERITY_ORDER, suggestionView, type TFindingView, type TNotConnected, type TNotCovered } from '@/modules/inspector/analysis-fields';
import { ConditionChip, conditionsOf, ProjectConditions, projectWideConditionIds } from '@/modules/inspector/Conditions';
import { WorkingBlock } from '@/modules/inspector/Explain';
import { formatMetres, formatWorkingValue, parseNumberInput } from '@/modules/inspector/format';
import { ControlButton, SeverityGlyph, SourceLine, TextButton } from '@/modules/inspector/kit';
import { usePanels } from '@/modules/inspector/PanelsProvider';
import { connectionName, placementName } from '@/modules/parts/part-names';
import { useProjectCx } from '@/modules/project';
import { useShellCx } from '@/modules/shell';
import type { TCore } from '@/environment/core';
import { foldConsequences, foldFamilies, gatherQuestions, groupInstances, questionAsks, questionCheckTitle, ruleFamilies, type TCheckGroup, type TCheckInstance, type TQuestion } from './check-groups';

/**
 * The checks, beside the canvas. Quiet, with the title bar's counts on the chips. What a check found gathers per rule under
 * one row with a count, and opens to the places. What couldn't be checked gathers under what stops it, said once, with the
 * answer right there. A row goes to the problem on the canvas and opens in place, with its working, source and fix.
 */
export const ChecksPanel: React.FC<{ panel: { kind: 'checks'; instanceKey: string | null } }> = (props) => {
	const { panel } = props;
	const project = useProjectCx();
	const analysis = useFeatureState(project.$analysis);
	const issues = useFeatureState(project.$analysisIssues);
	const packs = useFeatureState(project.$catalog);

	const [filter, setFilter] = React.useState<TCore.Severity | null>(null);
	const [openKey, setOpenKey] = React.useState<string | null>(panel.instanceKey);
	const [applied, setApplied] = React.useState<string | null>(null);
	const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(() => new Set());
	const shell = useShellCx();

	// Reading on in the Guide and coming back finds the same check open
	React.useEffect(() => {
		shell.$openCheck.set(openKey);
	}, [shell, openKey]);

	const findings = React.useMemo(() => (analysis?.findings ?? []).map(findingView), [analysis]);
	const open = React.useMemo(() => findings.filter((finding) => !finding.isDismissed), [findings]);
	const dismissed = findings.filter((finding) => finding.isDismissed);
	const counts = new Map(SEVERITY_ORDER.map((severity) => [severity, open.filter((finding) => finding.severity === severity).length]));

	// Filtered to one severity, everything of that severity shows on its own
	const families = React.useMemo(() => ruleFamilies(packs), [packs]);
	const groups = React.useMemo(() => {
		const instances = foldFamilies(open.filter((finding) => finding.severity !== 'not-verified' && (filter == null || finding.severity === filter)), families);
		return groupInstances(filter == null ? foldConsequences(instances) : instances);
	}, [open, filter, families]);
	const projectWide = React.useMemo(() => projectWideConditionIds(packs), [packs]);
	const questions = React.useMemo(() => gatherQuestions(open.filter((finding) => finding.severity === 'not-verified'), projectWide), [open, projectWide]);

	// A pin or another panel asking for a check opens it here, and whatever holds it
	const [seenKey, setSeenKey] = React.useState<string | null>(null);
	if (panel.instanceKey !== seenKey) {
		setSeenKey(panel.instanceKey);
		setOpenKey(panel.instanceKey);
		setFilter(null);
		const holder = holderOf(panel.instanceKey, groups, questions);
		if (holder != null && !expanded.has(holder)) {
			setExpanded(new Set([...expanded, holder]));
		}
	}

	const toggle = (key: string): void => {
		const next = new Set(expanded);
		if (next.has(key)) {
			next.delete(key);
		} else {
			next.add(key);
		}
		setExpanded(next);
	};

	const notCovered = notCoveredList(analysis);
	const notConnected = notConnectedList(analysis);
	const shown = SEVERITY_ORDER.filter((severity) => severity !== 'not-verified' && (filter == null || filter === severity));
	const asksConditions = questions.some((question) => question.ask === 'conditions');

	const applyFix = (finding: TFindingView): void => {
		if (finding.fix == null) {
			return;
		}
		const [isFixOk] = project.runAll(finding.fix.commands);
		if (isFixOk) {
			setApplied(finding.fix.label);
			setOpenKey(null);
		}
	};

	const rowProps: TRowContext = {
		openKey,
		onToggleRow: (key) => {
			setOpenKey(openKey === key ? null : key);
		},
		onApplyFix: applyFix
	};

	return (
		<div
			className="flex min-h-full flex-col"
			data-testid="checks-panel"
		>
			<div className="flex h-[40px] shrink-0 items-center gap-1 pr-10 pl-3">
				{SEVERITY_ORDER.filter((severity) => severity !== 'info').map((severity) => {
					// What's waiting counts by the questions that would settle it, and says how many checks that is
					const count = severity === 'not-verified' ? questions.length : (counts.get(severity) ?? 0);
					return (
						<button
							aria-label={severity === 'not-verified' ? `${SEVERITY_LABEL[severity]}: ${String(count)} ${count === 1 ? 'question' : 'questions'}, ${String(counts.get(severity) ?? 0)} checks waiting` : `${SEVERITY_LABEL[severity]}: ${String(count)}`}
							aria-pressed={filter === severity}
							className={cn('text-ui flex h-[24px] items-center gap-1.5 rounded-md border px-2', filter === severity ? 'bg-control border-line-strong shadow-control text-ink' : 'text-ink-2 hover:bg-hover border-transparent')}
							data-testid={`chip-${severity}`}
							key={severity}
							onClick={() => {
								setFilter(filter === severity ? null : severity);
							}}
							type="button"
						>
							<SeverityGlyph severity={severity} />
							<span className="mono-tabular">{count}</span>
						</button>
					);
				})}
			</div>

			{applied != null ? (
				<div
					className="border-line text-ui text-ink-2 flex items-center justify-between gap-2 border-t px-4 py-2"
					data-testid="fix-applied"
					role="status"
				>
					<span className="min-w-0 truncate">{applied}</span>
					<TextButton
						data-testid="fix-undo"
						onClick={() => {
							project.undo();
							setApplied(null);
						}}
					>
						Undo
					</TextButton>
				</div>
			) : null}

			<div className="flex-1">
				{analysis == null ? (
					<div className="border-line text-ui text-ink-2 border-t px-4 py-3">
						<p>The checks can't run because this project has a problem of its own:</p>
						<ul className="mt-1 flex flex-col gap-0.5">
							{issues.slice(0, 5).map((issue) => (
								<li key={`${issue.path}-${issue.code}`}>{issue.message}</li>
							))}
						</ul>
					</div>
				) : null}
				{analysis != null && !open.length && !dismissed.length ? (
					<p
						className="border-line text-ui text-ink-2 border-t px-4 py-3"
						data-testid="checks-empty"
					>
						The checks that ran found nothing to show.
					</p>
				) : null}
				{shown.map((severity) => {
					const inSeverity = groups.filter((group) => group.severity === severity);
					if (!inSeverity.length) {
						return null;
					}
					return (
						<section
							className="border-line border-t py-1"
							data-testid={`group-${severity}`}
							key={severity}
						>
							<h3 className="text-label text-ink-2 flex h-[24px] items-center justify-between px-4 font-semibold">{SEVERITY_LABEL[severity]}</h3>
							{inSeverity.map((group) =>
								group.instances.length === 1 ? (
									(group.instances[0] as TCheckInstance).follows != null ? (
										<OriginRow
											key={group.key}
											{...rowProps}
											instance={group.instances[0] as TCheckInstance}
											isExpanded={expanded.has(followsKey(group.instances[0] as TCheckInstance))}
											onToggle={() => {
												toggle(followsKey(group.instances[0] as TCheckInstance));
											}}
										/>
									) : (
										<CheckRow
											key={group.key}
											{...rowProps}
											instance={group.instances[0] as TCheckInstance}
										/>
									)
								) : (
									<GroupRow
										key={group.key}
										{...rowProps}
										group={group}
										isExpanded={expanded.has(group.key)}
										onToggle={() => {
											toggle(group.key);
										}}
									/>
								)
							)}
						</section>
					);
				})}
				{questions.length > 0 && (filter == null || filter === 'not-verified') ? (
					<section
						className="border-line border-t py-1"
						data-testid="group-not-verified"
					>
						<h3 className="text-label text-ink-2 flex h-[24px] items-center px-4 font-semibold">{SEVERITY_LABEL['not-verified']}</h3>
						<p
							className="text-ui text-ink-2 px-4 pb-1.5"
							data-testid="not-verified-note"
						>
							{notVerifiedNote(questions)}
						</p>
						{questions.map((question, index) => (
							<React.Fragment key={question.key}>
								{index > 0 && question.ask == null && questions[index - 1]?.ask != null ? (
									<h4
										className="text-ui text-ink-2 mt-1.5 px-4 pb-0.5"
										data-testid="from-the-sheets"
									>
										From a part's data sheet
									</h4>
								) : null}
								<QuestionRow
									{...rowProps}
									isExpanded={expanded.has(question.key)}
									onToggle={() => {
										toggle(question.key);
									}}
									projectWide={projectWide}
									question={question}
								/>
							</React.Fragment>
						))}
					</section>
				) : null}
				{dismissed.length > 0 && filter == null ? (
					<section
						className="border-line border-t py-1"
						data-testid="group-dismissed"
					>
						<h3 className="text-label text-ink-2 flex h-[24px] items-center px-4 font-semibold">Dismissed</h3>
						{dismissed.map((finding) => (
							<div
								className="text-ui flex min-h-[28px] items-center gap-2 px-4"
								data-testid="dismissed-row"
								key={finding.instanceKey}
							>
								<SeverityGlyph severity={finding.severity} />
								<span className="text-ink-2 min-w-0 flex-1 truncate">{finding.title}</span>
								<TextButton
									data-testid="restore"
									onClick={() => {
										project.run('finding.restore', { instanceKey: finding.instanceKey });
									}}
								>
									Restore
								</TextButton>
							</div>
						))}
					</section>
				) : null}
			</div>

			{!asksConditions ? (
				<ConditionsFoot />
			) : null}
			{filter == null ? <NotConnectedYet items={notConnected} /> : null}
			<NotCovered items={notCovered} />
		</div>
	);
};

/** Says once what the section is, and how little it takes */
function notVerifiedNote(questions: TQuestion[]): string {
	const checks = questions.reduce((sum, question) => sum + question.findings.length, 0);
	const canAnswer = questions.filter((question) => question.ask != null).length;
	const waiting = checks === 1 ? '1 check is waiting' : `${String(checks)} checks are waiting`;
	const on = questions.length === 1 ? 'on one question' : `on ${String(questions.length)} questions`;
	const here = canAnswer === questions.length ? 'You can answer here.' : canAnswer > 0 ? `You can answer ${String(canAnswer)} here, and the rest come from data sheets.` : 'The answers come from data sheets.';
	return `Nothing wrong was found in these. ${waiting} ${on}. ${here}`;
}

/** What holds a finding in the list, when it isn't a row of its own */
function holderOf(instanceKey: string | null, groups: TCheckGroup[], questions: TQuestion[]): string | null {
	if (instanceKey == null) {
		return null;
	}
	const origin = groups.flatMap((one) => one.instances).find((instance) => instance.follows?.some((finding) => finding.instanceKey === instanceKey));
	if (origin != null) {
		return followsKey(origin);
	}
	const group = groups.find((one) => one.instances.length > 1 && one.instances.some((instance) => instance.finding.instanceKey === instanceKey || instance.also.some((also) => also.instanceKey === instanceKey)));
	return group?.key ?? questions.find((question) => question.findings.some((finding) => finding.instanceKey === instanceKey))?.key ?? null;
}

interface TRowContext {
	openKey: string | null;
	onToggleRow: (instanceKey: string) => void;
	onApplyFix: (finding: TFindingView) => void;
}

const COUNT_CLASS = 'mono-tabular text-ink-2 text-ui shrink-0';

const Chevron: React.FC<{ isOpen: boolean }> = (props) => (
	<svg
		aria-hidden
		className={cn('text-ink-2 mt-[5px] shrink-0 transition-transform [transition-duration:var(--duration-fast)]', props.isOpen && 'rotate-90')}
		height={8}
		viewBox="0 0 8 8"
		width={8}
	>
		<path
			d="M2.5 1 5.5 4 2.5 7"
			fill="none"
			stroke="currentColor"
			strokeWidth={1.25}
		/>
	</svg>
);

/** One rule's findings under one row. Opening it shows the places. */
const GroupRow: React.FC<TGroupRowProps> = (props) => {
	const { group, isExpanded, onToggle, ...context } = props;
	const { canvas } = usePanels();

	return (
		<div data-testid="check-group">
			<button
				aria-expanded={isExpanded}
				className={cn('hover:bg-hover flex w-full items-start gap-2 px-4 py-1.5 text-left')}
				data-check-button
				data-testid="check-group-row"
				onClick={() => {
					if (!isExpanded) {
						canvas.focusItems(group.instances.flatMap(({ finding }) => [...finding.placementIds.map((id) => ({ kind: 'placement' as const, id })), ...finding.runIds.map((id) => ({ kind: 'run' as const, id }))]));
					}
					onToggle();
				}}
				onKeyDown={moveAlongRows}
				type="button"
			>
				<span className="mt-[4px] grid w-[10px] shrink-0 place-items-center">
					<SeverityGlyph severity={group.severity} />
				</span>
				<span className="text-ui text-ink min-w-0 flex-1 font-medium">{group.title}</span>
				<span className={COUNT_CLASS}>{group.instances.length}</span>
				<Chevron isOpen={isExpanded} />
			</button>
			{isExpanded ? (
				<div data-testid="check-places">
					{group.instances.map((instance) => (
						<CheckRow
							key={instance.finding.instanceKey}
							{...context}
							instance={instance}
							isPlace
						/>
					))}
				</div>
			) : null}
		</div>
	);
};

interface TGroupRowProps extends TRowContext {
	group: TCheckGroup;
	isExpanded: boolean;
	onToggle: () => void;
}

function followsKey(instance: TCheckInstance): string {
	return `follows:${instance.finding.instanceKey}`;
}

/** Where to start, with what follows from it folded under it. Each of those stays a check of its own, with its own severity. */
const OriginRow: React.FC<TOriginRowProps> = (props) => {
	const { instance, isExpanded, onToggle, ...context } = props;
	const { canvas } = usePanels();
	const follows = instance.follows ?? [];

	return (
		<div data-testid="check-origin">
			<CheckRow
				{...context}
				instance={instance}
			/>
			<button
				aria-expanded={isExpanded}
				className="text-ui text-ink-2 hover:bg-hover flex w-full items-center gap-2 py-1 pr-4 pl-[28px] text-left"
				data-check-button
				data-testid="check-follows-row"
				onClick={() => {
					if (!isExpanded) {
						canvas.focusItems(follows.flatMap((finding) => [...finding.placementIds.map((id) => ({ kind: 'placement' as const, id })), ...finding.runIds.map((id) => ({ kind: 'run' as const, id }))]));
					}
					onToggle();
				}}
				onKeyDown={moveAlongRows}
				type="button"
			>
				<span className="min-w-0 flex-1">
					{follows.length} more {follows.length === 1 ? 'follows' : 'follow'} from this
				</span>
				<Chevron isOpen={isExpanded} />
			</button>
			{isExpanded ? (
				<div data-testid="check-follows">
					{follows.map((finding) => (
						<CheckRow
							key={finding.instanceKey}
							{...context}
							instance={{ finding, also: [] }}
							isFollowing
						/>
					))}
				</div>
			) : null}
		</div>
	);
};

interface TOriginRowProps extends TRowContext {
	instance: TCheckInstance;
	isExpanded: boolean;
	onToggle: () => void;
}

function moveAlongRows(event: React.KeyboardEvent<HTMLElement>): void {
	if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
		return;
	}
	event.preventDefault();
	const buttons = [...window.document.querySelectorAll<HTMLElement>('[data-check-button]')];
	buttons[buttons.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
}

const CheckRow: React.FC<TCheckRowProps> = (props) => {
	const { instance, isPlace = false, isQuestion = false, isFollowing = false, openKey, onToggleRow, onApplyFix } = props;
	const { finding, also } = instance;
	const isOpen = openKey === finding.instanceKey || also.some((one) => one.instanceKey === openKey);
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const { canvas } = usePanels();
	const [showsWorking, setShowsWorking] = React.useState(false);
	const ref = React.useRef<HTMLDivElement>(null);

	React.useEffect(() => {
		if (isOpen) {
			ref.current?.scrollIntoView({ block: 'nearest' });
		}
	}, [isOpen]);

	const onClick = (): void => {
		if (!isOpen) {
			canvas.focusFinding(finding);
		}
		onToggleRow(finding.instanceKey);
	};

	const where = whereOf(document, finding);
	const deciding = finding.working.deciding;
	const hasWorking = finding.working.inputs.length > 0 || finding.working.numbers.length > 0 || finding.working.formula != null || finding.working.method !== '' || finding.guideId != null;
	const title = isQuestion ? questionCheckTitle(finding.title) : finding.title;

	return (
		<div
			className={cn(isOpen && 'bg-accent-tint')}
			data-instance-key={finding.instanceKey}
			data-testid="check-row"
			ref={ref}
		>
			<button
				aria-expanded={isOpen}
				className={cn('flex w-full items-start gap-2 py-1.5 pr-4 text-left', isPlace || isQuestion ? 'pl-[34px]' : isFollowing ? 'pl-[28px]' : 'pl-4', !isOpen && 'hover:bg-hover')}
				data-check-button
				onClick={onClick}
				onKeyDown={moveAlongRows}
				type="button"
			>
				{isPlace || isQuestion ? null : (
					<span className="mt-[4px] grid w-[10px] shrink-0 place-items-center">
						<SeverityGlyph severity={finding.severity} />
					</span>
				)}
				<span className="min-w-0 flex-1">
					{isPlace ? (
						<span className="text-ui text-ink block truncate">{where ?? finding.title}</span>
					) : (
						<>
							<span className={cn('text-ui text-ink block', !isQuestion && !isFollowing && 'font-medium')}>{title}</span>
							{where != null && !isQuestion ? <span className="text-ui text-ink-2 block truncate">{where}</span> : null}
						</>
					)}
				</span>
				{isPlace && deciding != null ? <span className={COUNT_CLASS}>{formatWorkingValue(deciding)}</span> : null}
			</button>
			{isOpen ? (
				<div
					className={cn('flex flex-col gap-2 pr-4 pb-3', isPlace || isQuestion ? 'pl-[34px]' : isFollowing ? 'pl-[46px]' : 'pl-[28px]')}
					data-testid="check-detail"
				>
					<p className="text-ui text-ink">{finding.summary}</p>
					{deciding != null ? (
						<div className="text-ui flex items-baseline justify-between gap-3">
							<span className="text-ink-2">{deciding.name}</span>
							<span className="mono-tabular text-ink font-semibold">{formatWorkingValue(deciding)}</span>
						</div>
					) : null}
					{finding.working.formula != null && !showsWorking ? <pre className="mono-tabular text-ui text-ink break-words whitespace-pre-wrap">{finding.working.formula}</pre> : null}
					{finding.source != null && !showsWorking ? <SourceLine source={finding.source} /> : null}
					{showsWorking ? (
						<WorkingBlock
							explanation={{ summary: finding.summary, working: finding.working, source: finding.source, guideId: finding.guideId, about: where ?? '' }}
							onHide={() => {
								setShowsWorking(false);
							}}
						/>
					) : null}
					{finding.fix != null ? (
						<ControlButton
							className="self-start"
							data-testid="apply-fix"
							isPrimary
							onClick={() => {
								onApplyFix(finding);
							}}
						>
							{finding.fix.label}
						</ControlButton>
					) : null}
					<div className="flex items-center gap-3">
						{hasWorking && !showsWorking ? (
							<TextButton
								data-testid="show-working"
								onClick={() => {
									setShowsWorking(true);
								}}
							>
								Show working
							</TextButton>
						) : null}
						<TextButton
							data-testid="dismiss"
							onClick={() => {
								project.run('finding.dismiss', { instanceKey: finding.instanceKey });
							}}
						>
							Dismiss
						</TextButton>
					</div>
					{also.length > 0 ? (
						<div
							className="border-line mt-1 flex flex-col gap-2 border-t pt-2"
							data-testid="check-also"
						>
							<h4 className="text-ui text-ink-2">The same problem, as other rules say it</h4>
							{also.map((one) => (
								<div
									data-instance-key={one.instanceKey}
									data-testid="check-also-row"
									key={one.instanceKey}
								>
									<div className="flex items-baseline gap-2">
										<span className="grid w-[10px] shrink-0 translate-y-[-1px] place-items-center">
											<SeverityGlyph severity={one.severity} />
										</span>
										<span className="text-ui text-ink min-w-0 flex-1">{one.summary !== '' ? one.summary : one.title}</span>
									</div>
									<div className="mt-0.5 flex items-center gap-3 pl-[18px]">
										{one.source != null ? <SourceLine source={one.source} /> : null}
										<TextButton
											onClick={() => {
												project.run('finding.dismiss', { instanceKey: one.instanceKey });
											}}
										>
											Dismiss
										</TextButton>
									</div>
								</div>
							))}
						</div>
					) : null}
				</div>
			) : null}
		</div>
	);
};

interface TCheckRowProps extends TRowContext {
	instance: TCheckInstance;
	/** Under a row that already says the rule, so it says the place */
	isPlace?: boolean;
	/** Under what it waits for, so it says the check */
	isQuestion?: boolean;
	/** Under the fault it follows from, so it reads quieter and keeps its own severity */
	isFollowing?: boolean;
}

function whereOf(project: TCore.Project, finding: TFindingView): string | null {
	if (finding.runIds.length + finding.placementIds.length > 1) {
		return placesText(finding.runIds.length, finding.placementIds.length);
	}
	const runId = finding.runIds[0];
	if (runId != null && project.runs[runId] != null) {
		return connectionName(project, runId);
	}
	// The same part placed twice reads as one name
	const names = [...new Set(finding.placementIds.map((id) => placementName(project, id)))];
	return names.length > 0 ? names.slice(0, 3).join(', ') : null;
}

function placesText(runs: number, placements: number): string {
	const parts: string[] = [];
	if (runs > 0) {
		parts.push(`${String(runs)} ${runs === 1 ? 'connection' : 'connections'}`);
	}
	if (placements > 0) {
		parts.push(`${String(placements)} ${placements === 1 ? 'part' : 'parts'}`);
	}
	return parts.join(', ');
}

// MARK: - What couldn't be checked

/** What stops some checks, once, with the answer right there when a person can give it. It reads as a question. */
const QuestionRow: React.FC<TQuestionRowProps> = (props) => {
	const { question, isExpanded, onToggle, projectWide, ...context } = props;
	const project = useProjectCx();
	const count = question.findings.length;
	const places = placesText(question.runIds.length, question.placementIds.length);
	const asks = questionAsks(question, projectWide);

	return (
		<div
			data-question={question.key}
			data-testid="question"
		>
			<button
				aria-expanded={isExpanded}
				className="hover:bg-hover flex w-full items-start gap-2 px-4 py-1.5 text-left"
				data-check-button
				data-testid="question-row"
				onClick={onToggle}
				onKeyDown={moveAlongRows}
				type="button"
			>
				<span className="mt-[4px] grid w-[10px] shrink-0 place-items-center">
					<SeverityGlyph severity="not-verified" />
				</span>
				<span className="min-w-0 flex-1">
					<span className="text-ui text-ink block font-medium">{question.title}</span>
					{asks.length > 0 ? (
						<span
							className="text-ui text-ink-2 block"
							data-testid="question-asks"
						>
							{isExpanded || asks.length <= 3 ? asks.join('; ') : `${asks.slice(0, 3).join('; ')}, and ${String(asks.length - 3)} more`}
						</span>
					) : null}
					<span className="text-ui text-ink-3 block">{`Holds up ${String(count)} ${count === 1 ? 'check' : 'checks'}${places !== '' ? ` on ${places}` : ''}`}</span>
				</span>
				<Chevron isOpen={isExpanded} />
			</button>
			{question.ask === 'conditions' ? (
				<div className="flex flex-col gap-1 pr-4 pb-2 pl-[34px]">
					<span className="text-ui text-ink-2">Assumed until you say:</span>
					<ProjectConditions testId="question-conditions" />
				</div>
			) : null}
			{isExpanded ? (
				<div
					className="flex flex-col pb-2"
					data-testid="question-detail"
				>
					{question.ask === 'length' ? <LengthPlaces runIds={question.runIds} /> : null}
					{question.ask === 'material' ? <MaterialPlaces runIds={question.runIds} /> : null}
					{question.ask?.startsWith('condition:') === true ? (
						<ConditionPlaces
							conditionId={question.ask.slice('condition:'.length)}
							runIds={question.runIds}
						/>
					) : null}
					{question.ask == null || question.ask === 'conditions' ? (
						<PlainPlaces
							placementIds={question.placementIds}
							runIds={question.runIds}
						/>
					) : null}
					<h4 className="text-ui text-ink-2 mt-1.5 pr-4 pb-0.5 pl-[34px]">{count === 1 ? 'The check waiting on this' : 'The checks waiting on this'}</h4>
					{question.findings.map((finding) => (
						<CheckRow
							key={finding.instanceKey}
							{...context}
							instance={{ finding, also: [] }}
							isQuestion
						/>
					))}
					{count > 1 ? (
						<TextButton
							className="mt-1 self-start pl-[34px]"
							data-testid="dismiss-all"
							onClick={() => {
								project.runAll(question.findings.map((finding) => ({ name: 'finding.dismiss', input: { instanceKey: finding.instanceKey } })));
							}}
						>
							Dismiss all {count}
						</TextButton>
					) : null}
				</div>
			) : null}
		</div>
	);
};

interface TQuestionRowProps extends TRowContext {
	question: TQuestion;
	projectWide: ReadonlySet<string>;
	isExpanded: boolean;
	onToggle: () => void;
}

const PLACE_ROW = 'text-ui hover:bg-hover flex min-h-[28px] items-center gap-2 pr-4 pl-[34px]';

/** Goes to the thing on the canvas */
const PlaceName: React.FC<{ kind: 'run' | 'placement'; id: string }> = (props) => {
	const { kind, id } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const { canvas } = usePanels();
	const name = kind === 'run' ? connectionName(document, id) : placementName(document, id);

	return (
		<button
			className="text-ink min-w-0 flex-1 truncate text-left"
			data-testid="question-place"
			title={name}
			onClick={() => {
				canvas.focusItems([{ kind, id }]);
			}}
			type="button"
		>
			{name}
		</button>
	);
};

const PlainPlaces: React.FC<{ runIds: string[]; placementIds: string[] }> = (props) => (
	<>
		{props.runIds.map((id) => (
			<div className={PLACE_ROW} key={id}>
				<PlaceName id={id} kind="run" />
			</div>
		))}
		{props.placementIds.map((id) => (
			<div className={PLACE_ROW} key={id}>
				<PlaceName id={id} kind="placement" />
			</div>
		))}
	</>
);

/** Each length one press from confirmed, and one more from typed. Drawn lengths stay estimates until a person says so. */
const LengthPlaces: React.FC<{ runIds: string[] }> = (props) => {
	const { runIds } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);

	return (
		<>
			{runIds.map((id) => {
				const metres = document.runs[id]?.length.metres;
				return (
					<div className={PLACE_ROW} data-testid="length-place" key={id}>
						<PlaceName id={id} kind="run" />
						<input
							aria-label="Real length in metres"
							className="bg-control border-line-strong focus:border-accent-strong mono-tabular text-ui text-ink h-[22px] w-[58px] shrink-0 rounded-sm border px-1 text-right outline-none!"
							data-testid="length-place-input"
							defaultValue={metres != null ? String(Number(metres.toFixed(2))) : ''}
							onKeyDown={(event) => {
								event.stopPropagation();
								const value = parseNumberInput(event.currentTarget.value);
								if (event.key === 'Enter' && value != null) {
									project.run('run.confirmLength', { id, metres: value });
								}
							}}
							placeholder="m"
						/>
						<button
							aria-label="Confirm this length"
							className="bg-control border-line-strong text-ink-2 hover:text-ink shadow-control grid size-[22px] shrink-0 place-items-center rounded-sm border"
							data-testid="length-place-confirm"
							onClick={(event) => {
								const input = event.currentTarget.parentElement?.querySelector('input');
								const value = input != null ? parseNumberInput(input.value) : null;
								if (value != null) {
									project.run('run.confirmLength', { id, metres: value });
								}
							}}
							title={metres != null ? `Say ${formatMetres(metres)} is the real length` : 'Say this is the real length'}
							type="button"
						>
							<svg aria-hidden height={10} viewBox="0 0 10 10" width={10}>
								<path d="M1.5 5.5 4 8l4.5-6" fill="none" stroke="currentColor" strokeWidth={1.4} />
							</svg>
						</button>
					</div>
				);
			})}
		</>
	);
};

/** A connection with no material: the suggestion, one press from accepted, and otherwise the place to choose one */
const MaterialPlaces: React.FC<{ runIds: string[] }> = (props) => {
	const { runIds } = props;
	const project = useProjectCx();
	const analysis = useFeatureState(project.$analysis);

	return (
		<>
			{runIds.map((id) => {
				const suggestion = (analysis?.suggestions ?? []).map(suggestionView).find((one) => one.runId === id && one.fix?.commands.some((command) => command.name === 'run.setMaterial'));
				return (
					<div className={PLACE_ROW} data-testid="material-place" key={id}>
						<PlaceName id={id} kind="run" />
						{suggestion?.fix != null ? (
							<ControlButton
								data-testid="material-place-accept"
								onClick={() => {
									project.runAll(suggestion.fix?.commands ?? []);
								}}
							>
								{suggestion.fix.label}
							</ControlButton>
						) : null}
					</div>
				);
			})}
		</>
	);
};

/** A condition that differs per connection, stated on each */
const ConditionPlaces: React.FC<{ conditionId: string; runIds: string[] }> = (props) => {
	const { conditionId, runIds } = props;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const document = useFeatureState(project.$document);
	const condition = conditionsOf(packs).find((one) => one.id === conditionId);
	if (condition == null) {
		return <PlainPlaces placementIds={[]} runIds={runIds} />;
	}

	return (
		<>
			{runIds.map((id) => (
				<div className={PLACE_ROW} key={id}>
					<PlaceName id={id} kind="run" />
					<ConditionChip
						condition={condition}
						onPick={(value) => {
							project.run('run.setConditions', { id, conditions: { ...(document.runs[id]?.conditions ?? {}), [conditionId]: { value, unit: condition.unit, source: null } } });
						}}
						value={document.runs[id]?.conditions?.[conditionId]?.value}
					/>
				</div>
			))}
		</>
	);
};

/** With nothing waiting on them, conditions stay findable at the foot of the list */
const ConditionsFoot: React.FC = () => {
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	if (!conditionsOf(packs).some((condition) => condition.isProjectWide)) {
		return null;
	}

	return (
		<section
			className="border-line mt-4 border-t px-4 py-3"
			data-testid="conditions-foot"
		>
			<h3 className="text-ui text-ink mb-1.5 font-semibold">Conditions for the whole project</h3>
			<ProjectConditions />
		</section>
	);
};

/** What isn't connected yet. A person may still be drawing it, so it's no fault and no question, only what's so, and it stays closed. */
const NotConnectedYet: React.FC<{ items: TNotConnected[] }> = (props) => {
	const { items } = props;
	const [isOpen, setIsOpen] = React.useState(false);

	if (items.length === 0) {
		return null;
	}
	return (
		<section
			className="border-line mt-4 border-t px-4 pt-2"
			data-testid="not-connected"
		>
			<button
				aria-expanded={isOpen}
				className="text-ui text-ink-2 hover:text-ink flex min-h-[28px] w-full items-center text-left"
				onClick={() => {
					setIsOpen(!isOpen);
				}}
				type="button"
			>
				{items.length === 1 ? '1 part not connected yet' : `${String(items.length)} parts not connected yet`}
			</button>
			{isOpen
				? items.map((item) => (
						<p
							className="text-ui text-ink-3 py-[3px]"
							data-testid="not-connected-row"
							key={item.placementId}
						>
							{item.partName}: {item.isWholePart ? 'nothing on it yet' : item.ports.map((port) => port.name).join(', ')}
						</p>
					))
				: null}
		</section>
	);
};

/** What the checks don't cover and which standard does, then, once, the words about a qualified person */
const NotCovered: React.FC<{ items: TNotCovered[] }> = (props) => {
	const { items } = props;
	const { guide } = usePanels();

	return (
		<footer
			className="border-line mt-4 border-t px-4 py-3"
			data-testid="not-covered"
		>
			{items.length > 0 ? (
				<>
					<h3 className="text-ui text-ink mb-1 font-semibold">Not covered by these checks</h3>
					{items.map((item) => (
						<div
							className="text-ui py-[3px]"
							key={item.id}
						>
							<p className="text-ink-2">
								{item.what}{' '}
								{item.guideId != null ? (
									<button
										className="text-accent-strong hover:underline"
										data-testid="not-covered-guide"
										onClick={() => {
											guide.open(item.guideId);
										}}
										type="button"
									>
										Read more
									</button>
								) : (
									<span className="text-ink-3">No Guide article yet.</span>
								)}
							</p>
							{item.standard != null ? <p className="text-micro text-ink-3 break-words">{item.standard}</p> : null}
						</div>
					))}
				</>
			) : null}
			<p className={cn('text-ui text-ink-2', items.length > 0 && 'mt-2')}>Checks find problems. They can't prove there are none, so have a qualified person check the installation.</p>
		</footer>
	);
};
