import React from 'react';
import { Button, Field, inputClass } from '@/components/ui';
import { cn } from '@/lib';
import { withStandard, type DiagramDoc } from '@/modules/diagram';
import { STANDARD_IDS, tables, type StandardId } from '@/modules/electrical';
import {
	getBatteryBankAh,
	getSystemVoltage,
	simulateEnergyFlow,
	standardOf,
	traceCircuits,
	type AutoFix,
	type DiagramIssue,
	type IssueSeverity
} from '@/modules/engine';
import { applyAutoFix, libraryForFix } from './autoFix';
import type { EditorDialog } from './commands';
import { issuesFor, type CanvasHighlight } from './issues';
import type { DiagramEditor } from './useDiagramEditor';

export const SEVERITY_CLASS: Record<IssueSeverity, string> = {
	safety: 'text-destructive',
	review: 'text-warning',
	info: 'text-muted-foreground'
};
export const SEVERITY_LABEL: Record<IssueSeverity, string> = { safety: 'Safety', review: 'Review', info: 'Info' };
const SEVERITY_NOTE: Record<IssueSeverity, string> = {
	safety: 'Critical issues that should be addressed',
	review: 'Recommendations to check',
	info: 'Optional suggestions'
};
const SEVERITIES: IssueSeverity[] = ['safety', 'review', 'info'];

/** What the issue lists can do to the diagram, wherever they're shown. */
export interface IssueActions {
	dismiss: (key: string) => void;
	dismissAll: (ruleId: string) => void;
	restore: (key: string) => void;
	fix: (fix: AutoFix) => void;
	action: (action: string) => void;
	locate: (nodeIds: string[], wireIds: string[]) => void;
	highlight: (highlight: CanvasHighlight | null) => void;
}

export function issueActionsFor(options: {
	editor: DiagramEditor;
	openDialog: (dialog: EditorDialog) => void;
	onLocate: (nodeIds: string[], wireIds: string[]) => void;
	onHighlight: (highlight: CanvasHighlight | null) => void;
	onNotice: (message: string) => void;
}): IssueActions {
	const { editor, openDialog, onLocate, onHighlight, onNotice } = options;
	const { apply, getDoc } = editor;
	const setDismissed = (keys: string[], isDismissed: boolean) => {
		apply((current) => {
			const known = new Set(current.dismissedIssueKeys ?? []);
			for (const key of keys) {
				if (isDismissed) known.add(key);
				else known.delete(key);
			}
			return { ...current, dismissedIssueKeys: [...known] };
		});
	};
	return {
		dismiss: (key) => setDismissed([key], true),
		dismissAll: (ruleId) =>
			setDismissed(
				issuesFor(getDoc())
					.issues.filter((issue) => issue.ruleId === ruleId && !issue.dismissed)
					.map((issue) => issue.instanceKey),
				true
			),
		restore: (key) => setDismissed([key], false),
		fix: (fix) => {
			if (fix.type === 'open-cable-runs') {
				openDialog({ kind: 'runLengths' });
				return;
			}
			void libraryForFix(getDoc(), fix).then((library) => {
				apply((current) => applyAutoFix(current, fix, library));
				onNotice('Fix applied');
			});
		},
		action: (action) => {
			if (action === 'open-cable-run-lengths') openDialog({ kind: 'runLengths' });
		},
		locate: onLocate,
		highlight: onHighlight
	};
}

type Illustrations = Record<string, string>;
let illustrationsPromise: Promise<Illustrations> | null = null;
const loadIllustrations = (): Promise<Illustrations> => {
	illustrationsPromise ??= import('./rule-illustrations.json').then((module) => module.default as Illustrations);
	return illustrationsPromise;
};

/** The before-and-after drawing for a rule, where it has one. */
export function FixIllustration(props: { ruleId: string }) {
	const { ruleId } = props;
	const [svg, setSvg] = React.useState<string | null>(null);
	React.useEffect(() => {
		let isCurrent = true;
		loadIllustrations()
			.then((all) => {
				if (isCurrent) setSvg(all[ruleId] ?? null);
			})
			.catch(() => undefined);
		return () => {
			isCurrent = false;
		};
	}, [ruleId]);
	if (!svg) return null;
	// Comes from our own data file, so it's trusted markup.
	return <div className="bg-background border-border mt-2 rounded-md border p-2" aria-hidden dangerouslySetInnerHTML={{ __html: svg }} />;
}

const OverlapContext = React.createContext(new Map<string, { coveredBy?: DiagramIssue; alsoFlagged: DiagramIssue[] }>());

function overlaps(issues: DiagramIssue[]) {
	const active = new Map(issues.filter((issue) => !issue.dismissed).map((issue) => [issue.id, issue]));
	const notes = new Map<string, { coveredBy?: DiagramIssue; alsoFlagged: DiagramIssue[] }>();
	const noteFor = (id: string) => {
		let note = notes.get(id);
		if (!note) {
			note = { alsoFlagged: [] };
			notes.set(id, note);
		}
		return note;
	};
	for (const issue of active.values()) {
		const cover = issue.coveredBy ? active.get(issue.coveredBy) : undefined;
		if (!cover) continue;
		noteFor(issue.id).coveredBy = cover;
		noteFor(cover.id).alsoFlagged.push(issue);
	}
	return notes;
}

function OverlapNotes(props: { issue: DiagramIssue }) {
	const { issue } = props;
	const note = React.useContext(OverlapContext).get(issue.id);
	if (!note) return null;
	const titles = [...new Set(note.alsoFlagged.map((other) => other.title))];
	return (
		<>
			{note.coveredBy ? (
				<p className="text-muted-foreground mt-1 text-xs">
					Covered by <b className="font-medium">{note.coveredBy.title}</b> on the same {issue.relatedWireIds.length > 0 ? 'cable' : 'device'}: fixing that fixes this.
				</p>
			) : null}
			{titles.length > 0 ? (
				<p className="text-muted-foreground mt-1 text-xs">
					Also flagged: <b className="font-medium">{titles.join(', ')}</b>
				</p>
			) : null}
		</>
	);
}

export function IssueButtons(props: { issue: DiagramIssue; actions: IssueActions; size?: 'small' }) {
	const { issue, actions } = props;
	const [isApplied, setIsApplied] = React.useState(false);
	const buttonSize = 'h-7 px-2 text-xs';
	return (
		<div className="flex flex-wrap items-center gap-1.5">
			<Button className={buttonSize} onClick={() => actions.locate(issue.relatedNodeIds, issue.relatedWireIds)}>
				Locate on canvas
			</Button>
			{issue.autoFix ? (
				<Button
					variant="primary"
					className={buttonSize}
					disabled={isApplied}
					onClick={() => {
						setIsApplied(true);
						actions.fix(issue.autoFix as AutoFix);
					}}
				>
					{isApplied ? 'Applied!' : 'Fix it for me'}
				</Button>
			) : null}
			{issue.strandStepper ? (
				<Button
					variant="primary"
					className={buttonSize}
					onClick={() => actions.fix({ type: 'set-parallel-strand-count', wireId: issue.strandStepper?.wireId as string, count: issue.strandStepper?.suggestedCount as number })}
				>
					Split into {issue.strandStepper.suggestedCount} parallel wires
				</Button>
			) : null}
			{issue.actionButton ? (
				<Button className={buttonSize} onClick={() => actions.action(issue.actionButton?.action as string)}>
					{issue.actionButton.label}
				</Button>
			) : null}
			<Button variant="ghost" className={buttonSize} onClick={() => actions.dismiss(issue.instanceKey)}>
				Dismiss
			</Button>
		</div>
	);
}

function IssueCard(props: { issue: DiagramIssue; actions: IssueActions }) {
	const { issue, actions } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const clearRef = React.useRef(actions.highlight);
	React.useEffect(() => {
		clearRef.current = actions.highlight;
	});
	// A card fixed or dismissed under the pointer goes without the pointer ever leaving it.
	React.useEffect(() => () => clearRef.current(null), []);
	const hover = {
		onMouseEnter: () => actions.highlight({ nodeIds: issue.relatedNodeIds, wireIds: issue.relatedWireIds }),
		onMouseLeave: () => actions.highlight(null)
	};
	return (
		<li className="border-border rounded-md border" {...hover}>
			<button type="button" aria-expanded={isOpen} onClick={() => setIsOpen((current) => !current)} className="hover:bg-muted flex w-full items-start gap-2 p-3 text-left">
				<span className="min-w-0 flex-1">
					<span className="block text-sm font-medium">{issue.title}</span>
					{issue.message ? <span className="text-muted-foreground mt-0.5 block text-xs">{issue.message}</span> : null}
					<OverlapNotes issue={issue} />
				</span>
				<span aria-hidden className={cn('text-muted-foreground mt-0.5 shrink-0 text-xs transition-transform', isOpen && 'rotate-180')}>
					▾
				</span>
			</button>
			{isOpen ? (
				<div className="space-y-3 px-3 pb-3">
					{issue.explanation ? (
						<div className="bg-muted/40 rounded-md p-3 text-xs">
							<p>
								<span className="font-medium">How to fix: </span>
								{issue.explanation}
							</p>
							<FixIllustration ruleId={issue.ruleId} />
							{issue.detailItems?.length ? (
								<div className="mt-2">
									<p className="text-muted-foreground mb-1 font-medium">
										{issue.detailLabel ?? 'Details'} ({issue.detailItems.length}):
									</p>
									<ul className="text-muted-foreground list-disc space-y-0.5 pl-4">
										{issue.detailItems.map((item, index) => (
											<li key={`${index}-${item}`}>{item}</li>
										))}
									</ul>
								</div>
							) : null}
						</div>
					) : null}
					<IssueButtons issue={issue} actions={actions} />
				</div>
			) : null}
		</li>
	);
}

function IssueGroup(props: { ruleId: string; items: DiagramIssue[]; actions: IssueActions }) {
	const { ruleId, items, actions } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const [first] = items;
	if (!first) return null;
	return (
		<li className="border-border rounded-md border">
			<button type="button" aria-expanded={isOpen} onClick={() => setIsOpen((current) => !current)} className="hover:bg-muted flex w-full items-start gap-2 p-3 text-left">
				<span className="min-w-0 flex-1">
					<span className="flex items-center gap-2">
						<span className="truncate text-sm font-medium">{first.title}</span>
						<span className="text-muted-foreground shrink-0 font-mono text-xs">×{items.length}</span>
					</span>
					<span className="text-muted-foreground mt-0.5 block text-xs">{isOpen ? 'Showing every occurrence below.' : `${items.length} affected components. Tap to see each one.`}</span>
				</span>
				<span aria-hidden className={cn('text-muted-foreground mt-0.5 shrink-0 text-xs transition-transform', isOpen && 'rotate-180')}>
					▾
				</span>
			</button>
			{isOpen ? (
				<div className="border-border space-y-2 border-t p-3">
					<ul className="space-y-2">
						{items.map((issue) => (
							<IssueCard key={issue.id} issue={issue} actions={actions} />
						))}
					</ul>
					<Button variant="ghost" className="h-7 w-full text-xs" title="Hide every current occurrence of this issue" onClick={() => actions.dismissAll(ruleId)}>
						Dismiss all
					</Button>
				</div>
			) : null}
		</li>
	);
}

/** Active issues under their severity, with repeats of a rule folded together. */
export function IssueList(props: { issues: DiagramIssue[]; actions: IssueActions }) {
	const { issues, actions } = props;
	const active = issues.filter((issue) => !issue.dismissed);
	const notes = React.useMemo(() => overlaps(issues), [issues]);
	return (
		<OverlapContext.Provider value={notes}>
			<div className="space-y-4">
				{SEVERITIES.map((severity) => {
					const inSeverity = active.filter((issue) => issue.severity === severity);
					if (inSeverity.length === 0) return null;
					const rules = new Map<string, DiagramIssue[]>();
					for (const issue of inSeverity) rules.set(issue.ruleId, [...(rules.get(issue.ruleId) ?? []), issue]);
					return (
						<section key={severity} aria-label={SEVERITY_LABEL[severity]}>
							<h3 className="mb-2 flex items-baseline gap-2">
								<span className={cn('text-sm font-semibold', SEVERITY_CLASS[severity])}>
									{SEVERITY_LABEL[severity]} ({inSeverity.length})
								</span>
								<span className="text-muted-foreground text-xs">{SEVERITY_NOTE[severity]}</span>
							</h3>
							<ul className="space-y-2">
								{[...rules.entries()].map(([ruleId, items]) =>
									items.length === 1 ? (
										<IssueCard key={(items[0] as DiagramIssue).id} issue={items[0] as DiagramIssue} actions={actions} />
									) : (
										<IssueGroup key={ruleId} ruleId={ruleId} items={items} actions={actions} />
									)
								)}
							</ul>
						</section>
					);
				})}
			</div>
		</OverlapContext.Provider>
	);
}

function DismissedList(props: { issues: DiagramIssue[]; actions: IssueActions }) {
	const { issues, actions } = props;
	const dismissed = issues.filter((issue) => issue.dismissed);
	if (dismissed.length === 0) {
		return (
			<div className="p-6 text-center">
				<p className="text-sm font-medium">No dismissed checks</p>
				<p className="text-muted-foreground mt-1 text-xs">Dismissed validations will appear here so you can review and restore them anytime.</p>
			</div>
		);
	}
	return (
		<div className="space-y-4">
			{SEVERITIES.map((severity) => {
				const inSeverity = dismissed.filter((issue) => issue.severity === severity);
				if (inSeverity.length === 0) return null;
				return (
					<section key={severity} aria-label={`Dismissed ${SEVERITY_LABEL[severity]}`}>
						<h3 className={cn('mb-2 text-sm font-semibold', SEVERITY_CLASS[severity])}>
							{SEVERITY_LABEL[severity]} ({inSeverity.length})
						</h3>
						<ul className="space-y-2">
							{inSeverity.map((issue) => (
								<li key={issue.id} className="border-border flex items-center gap-2 rounded-md border p-3">
									<span className="text-muted-foreground min-w-0 flex-1 truncate text-sm">{issue.title}</span>
									<Button className="h-7 px-2 text-xs" onClick={() => actions.locate(issue.relatedNodeIds, issue.relatedWireIds)}>
										Locate on canvas
									</Button>
									<Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => actions.restore(issue.instanceKey)}>
										Restore
									</Button>
								</li>
							))}
						</ul>
					</section>
				);
			})}
		</div>
	);
}

/** The System Checks window behind the issue count in the toolbar. */
export function ChecksDialog(props: { doc: DiagramDoc; actions: IssueActions; onClose: () => void }) {
	const { doc, actions, onClose } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const [tab, setTab] = React.useState<'active' | 'dismissed'>('active');
	const { issues, error } = issuesFor(doc);
	const active = issues.filter((issue) => !issue.dismissed);
	const dismissedCount = issues.length - active.length;
	const count = (severity: IssueSeverity): number => active.filter((issue) => issue.severity === severity).length;

	React.useEffect(() => {
		dialogRef.current?.showModal();
		return () => actions.highlight(null);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const withClose: IssueActions = {
		...actions,
		locate: (nodeIds, wireIds) => {
			dialogRef.current?.close();
			actions.locate(nodeIds, wireIds);
		}
	};
	const tabClass = (isCurrent: boolean): string => cn('rounded px-2 py-1 text-xs', isCurrent ? 'bg-foreground text-background font-medium' : 'hover:bg-muted');

	return (
		<dialog ref={dialogRef} aria-labelledby="checks-title" onClose={onClose} className="bg-card text-foreground m-auto flex max-h-[85dvh] w-full max-w-2xl flex-col overflow-hidden rounded-lg p-0 shadow-xl backdrop:bg-black/40 open:flex">
			<div className="border-border flex items-start justify-between gap-4 border-b p-4">
				<div>
					<h2 id="checks-title" className="font-display text-xl font-semibold">
						System Checks
					</h2>
					{active.length > 0 ? (
						<p className="text-muted-foreground text-sm">
							{active.length} {active.length === 1 ? 'issue' : 'issues'} found
						</p>
					) : null}
				</div>
				<Button variant="ghost" onClick={() => dialogRef.current?.close()}>
					Close
				</Button>
			</div>
			{active.length > 0 || dismissedCount > 0 ? (
				<div className="border-border flex flex-wrap items-center gap-2 border-b px-4 py-2 text-xs">
					{count('safety') > 0 ? <span className="text-destructive font-medium">{count('safety')} Safety</span> : null}
					{count('review') > 0 ? <span className="text-warning font-medium">{count('review')} Review</span> : null}
					{count('info') > 0 ? <span className="text-muted-foreground font-medium">{count('info')} Info</span> : null}
					<div role="tablist" aria-label="Show active or dismissed checks" className="ml-auto flex gap-1">
						<button type="button" role="tab" aria-selected={tab === 'active'} className={tabClass(tab === 'active')} onClick={() => setTab('active')}>
							Active{active.length > 0 ? ` (${active.length})` : ''}
						</button>
						<button type="button" role="tab" aria-selected={tab === 'dismissed'} className={tabClass(tab === 'dismissed')} onClick={() => setTab('dismissed')}>
							Dismissed{dismissedCount > 0 ? ` (${dismissedCount})` : ''}
						</button>
					</div>
				</div>
			) : null}
			<div className="min-h-0 flex-1 overflow-y-auto p-4">
				{error ? (
					<p role="alert" className="text-destructive text-sm">
						Checks couldn't run: {error}
					</p>
				) : tab === 'dismissed' ? (
					<DismissedList issues={issues} actions={withClose} />
				) : active.length === 0 ? (
					<div className="p-6 text-center">
						<p className="text-success text-sm font-medium">All checks passed</p>
						<p className="text-muted-foreground mt-1 text-xs">Your system design looks good. No issues were detected.</p>
					</div>
				) : (
					<IssueList issues={issues} actions={withClose} />
				)}
			</div>
		</dialog>
	);
}

function SystemSummary(props: { doc: DiagramDoc }) {
	const { doc } = props;
	const summary = React.useMemo(() => {
		const labels = new Map(doc.nodes.map((node) => [node.id, node.label]));
		return {
			voltage: getSystemVoltage(doc),
			bankAh: getBatteryBankAh(doc),
			circuits: traceCircuits(doc).length,
			flows: simulateEnergyFlow(doc)
				.nodes.filter((node) => node.amps !== null && node.amps !== 0)
				.map((node) => ({ ...node, label: labels.get(node.id) ?? node.id }))
		};
	}, [doc]);
	return (
		<section className="border-border border-b p-4">
			<h2 className="text-muted-foreground mb-2 text-xs font-medium">System</h2>
			<dl className="space-y-1 text-sm">
				<div className="flex justify-between">
					<dt className="text-muted-foreground">Voltage</dt>
					<dd className="font-medium">{summary.voltage} V</dd>
				</div>
				{summary.bankAh !== null ? (
					<div className="flex justify-between">
						<dt className="text-muted-foreground">Battery bank</dt>
						<dd className="font-medium">{summary.bankAh} Ah</dd>
					</div>
				) : null}
				<div className="flex justify-between">
					<dt className="text-muted-foreground">Circuits</dt>
					<dd className="font-medium">{summary.circuits}</dd>
				</div>
			</dl>
			{summary.flows.length > 0 ? (
				<>
					<h3 className="text-muted-foreground mt-3 mb-1 text-xs font-medium">With everything switched on</h3>
					<ul className="space-y-1 text-sm">
						{summary.flows.map((flow) => (
							<li key={flow.id} className="flex justify-between gap-3">
								<span className="truncate">{flow.label}</span>
								<span className="shrink-0 font-mono text-xs">
									{Math.abs(flow.amps ?? 0).toFixed(1)} A{flow.batteryMode ? ` ${flow.batteryMode}` : ''}
								</span>
							</li>
						))}
					</ul>
				</>
			) : null}
		</section>
	);
}

/** What the right panel shows with nothing selected: the system at a glance and its checks. */
export function DiagramChecks(props: { editor: DiagramEditor; actions: IssueActions }) {
	const { editor, actions } = props;
	const { doc, apply } = editor;
	const result = issuesFor(doc);
	const active = result.issues.filter((issue) => !issue.dismissed);
	const dismissed = result.issues.filter((issue) => issue.dismissed);
	const [showDismissed, setShowDismissed] = React.useState(false);

	if (doc.nodes.length === 0) {
		return (
			<div className="p-4">
				<h2 className="text-muted-foreground mb-2 text-xs font-medium">Checks</h2>
				<p className="text-muted-foreground text-sm">Add components from the left. Drag from one port to another to wire them.</p>
			</div>
		);
	}

	return (
		<>
			<SystemSummary doc={doc} />
			<section className="p-4">
				<h2 className="text-muted-foreground mb-2 text-xs font-medium">Checks</h2>
				<Field label="Standard">
					<select
						className={inputClass}
						value={standardOf(doc)}
						onChange={(event) => {
							const installationStandard = event.target.value as StandardId;
							apply((current) => withStandard(current, installationStandard));
						}}
					>
						{STANDARD_IDS.map((id) => (
							<option key={id} value={id}>
								{tables.standards[id].label}
							</option>
						))}
					</select>
				</Field>
				<label className="mt-2 flex items-center gap-2 text-sm">
					<input
						type="checkbox"
						checked={doc.settings?.showCableTags === true}
						onChange={(event) => {
							const showCableTags = event.target.checked;
							apply((current) => ({ ...current, settings: { ...current.settings, showCableTags } }));
						}}
					/>
					Show cable tags
				</label>
				<div className="mt-3">
					{result.error ? (
						<p role="alert" className="text-destructive text-sm">
							Checks couldn't run: {result.error}
						</p>
					) : active.length === 0 ? (
						<p className="text-success text-sm">No issues found.</p>
					) : (
						<IssueList issues={result.issues} actions={actions} />
					)}
				</div>
				{dismissed.length > 0 ? (
					<div className="mt-3 text-xs">
						<button type="button" className="text-muted-foreground underline underline-offset-2" onClick={() => setShowDismissed((current) => !current)}>
							{showDismissed ? 'Hide' : 'Show'} {dismissed.length} dismissed
						</button>
						{showDismissed ? (
							<div className="mt-2">
								<DismissedList issues={result.issues} actions={actions} />
							</div>
						) : null}
					</div>
				) : null}
			</section>
		</>
	);
}
