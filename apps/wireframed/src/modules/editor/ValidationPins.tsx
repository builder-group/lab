import React from 'react';
import { Button } from '@/components/ui';
import { cn } from '@/lib';
import { nodeBounds, type DiagramNode, type Point } from '@/modules/diagram';
import type { DiagramIssue, IssueSeverity } from '@/modules/engine';
import { FixIllustration, IssueButtons, SEVERITY_CLASS, SEVERITY_LABEL, type IssueActions } from './ValidationPanel';

const BASE_SIZE = 24;
const MIN_SIZE = 28;
const MAX_SIZE = 48;
const POPOVER_WIDTH = 320;
const POPOVER_GAP = 10;
const SEVERITY_ORDER: IssueSeverity[] = ['safety', 'review', 'info'];
const SEVERITY_COLOUR: Record<IssueSeverity, string> = { safety: 'hsl(0 72% 51%)', review: 'hsl(39 100% 45%)', info: 'hsl(215 15% 45%)' };

export interface NodePin {
	node: DiagramNode;
	issues: DiagramIssue[];
	severity: IssueSeverity;
}

/** Issues are pinned to the first part they name. An issue on a cable alone has no pin. */
export function pinsFor(issues: DiagramIssue[], nodes: DiagramNode[]): Map<string, NodePin> {
	const byId = new Map(nodes.map((node) => [node.id, node]));
	const pins = new Map<string, NodePin>();
	for (const issue of issues) {
		if (issue.dismissed) continue;
		const nodeId = issue.relatedNodeIds[0];
		const node = nodeId ? byId.get(nodeId) : undefined;
		if (!node) continue;
		const pin = pins.get(node.id);
		if (pin) {
			pin.issues.push(issue);
			if (SEVERITY_ORDER.indexOf(issue.severity) < SEVERITY_ORDER.indexOf(pin.severity)) pin.severity = issue.severity;
		} else {
			pins.set(node.id, { node, issues: [issue], severity: issue.severity });
		}
	}
	return pins;
}

function PinMark(props: { severity: IssueSeverity; count: number; size: number }) {
	const { severity, count, size } = props;
	const radius = size * 0.35;
	const middle = size / 2;
	const top = radius + 1;
	const tip = size - 1;
	const reach = tip - top;
	const angle = Math.asin(radius / reach);
	const dx = radius * Math.cos(angle);
	const dy = top + radius * Math.sin(angle);
	return (
		<svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
			<path d={`M ${middle} ${tip} L ${middle - dx} ${dy} A ${radius} ${radius} 0 1 1 ${middle + dx} ${dy} Z`} fill={SEVERITY_COLOUR[severity]} stroke="white" strokeWidth={1.5} />
			<text x={middle} y={top + size * 0.13} textAnchor="middle" fontSize={Math.max(10, size * 0.38)} fontWeight={700} fill="white">
				{count > 1 ? count : '!'}
			</text>
		</svg>
	);
}

function PinPopover(props: { pin: NodePin; at: Point; containerWidth: number; actions: IssueActions; onClose: () => void }) {
	const { pin, at, containerWidth, actions, onClose } = props;
	const [openDetail, setOpenDetail] = React.useState<string | null>(null);
	const fitsRight = at.x + POPOVER_GAP + POPOVER_WIDTH <= containerWidth;
	return (
		<div
			role="dialog"
			aria-label={`${pin.issues.length} ${pin.issues.length === 1 ? 'issue' : 'issues'} on ${pin.node.label}`}
			data-canvas-overlay
			className="border-border bg-card absolute z-20 max-h-[60vh] overflow-y-auto rounded-md border shadow-lg"
			style={{ width: POPOVER_WIDTH, top: Math.max(8, at.y), ...(fitsRight ? { left: at.x + POPOVER_GAP } : { left: Math.max(8, at.x - POPOVER_GAP - POPOVER_WIDTH) }) }}
			onPointerDown={(event) => event.stopPropagation()}
			onWheel={(event) => event.stopPropagation()}
		>
			<div className="border-border flex items-center justify-between gap-2 border-b p-3">
				<div>
					<h4 className="text-sm font-medium">
						{pin.issues.length} {pin.issues.length === 1 ? 'Issue' : 'Issues'} Detected
					</h4>
					<p className={cn('text-xs font-medium', SEVERITY_CLASS[pin.severity])}>{SEVERITY_LABEL[pin.severity]}</p>
				</div>
				<Button variant="ghost" aria-label="Close" className="h-7 w-7 px-0" onClick={onClose}>
					×
				</Button>
			</div>
			{pin.issues.map((issue, index) => (
				<div key={issue.id} className={cn('space-y-1 p-3', index > 0 && 'border-border border-t')}>
					<p className="text-sm font-medium">{issue.title}</p>
					<p className="text-muted-foreground text-xs">{issue.message}</p>
					<button type="button" aria-expanded={openDetail === issue.id} className="text-primary text-xs font-medium" onClick={() => setOpenDetail((current) => (current === issue.id ? null : issue.id))}>
						{openDetail === issue.id ? 'Hide details' : 'How to fix'}
					</button>
					{openDetail === issue.id ? (
						<div className="bg-muted/40 rounded-md p-2 text-xs">
							<p>
								<span className="font-medium">How to fix: </span>
								{issue.explanation}
							</p>
							<FixIllustration ruleId={issue.ruleId} />
						</div>
					) : null}
					<div className="pt-1">
						<IssueButtons
							issue={issue}
							actions={{
								...actions,
								fix: (fix) => {
									actions.fix(fix);
									onClose();
								},
								action: (action) => {
									actions.action(action);
									onClose();
								}
							}}
						/>
					</div>
				</div>
			))}
		</div>
	);
}

/** Markers over each part with an issue. Clicking one lists its issues beside it. */
export function ValidationPins(props: {
	issues: DiagramIssue[];
	nodes: DiagramNode[];
	scale: number;
	toScreen: (point: Point) => Point;
	containerWidth: number;
	actions: IssueActions;
	onSelectNode: (nodeId: string) => void;
}) {
	const { issues, nodes, scale, toScreen, containerWidth, actions, onSelectNode } = props;
	const [openId, setOpenId] = React.useState<string | null>(null);
	const pins = React.useMemo(() => pinsFor(issues, nodes), [issues, nodes]);
	const open = openId ? pins.get(openId) : undefined;
	const size = Math.min(MAX_SIZE, Math.max(MIN_SIZE, BASE_SIZE * scale));
	const close = React.useCallback(() => {
		setOpenId(null);
		actions.highlight(null);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	React.useEffect(() => {
		if (openId && !pins.has(openId)) close();
	}, [close, openId, pins]);

	React.useEffect(() => {
		if (!openId) return undefined;
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') close();
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [close, openId]);

	const positionOf = (node: DiagramNode): Point => {
		const box = nodeBounds(node);
		return toScreen({ x: box.x, y: box.y });
	};

	return (
		<>
			{[...pins.values()].map((pin) => {
				const at = positionOf(pin.node);
				return (
					<button
						key={pin.node.id}
						type="button"
						data-validation-pin
						data-canvas-overlay
						title={`${pin.issues.length} ${pin.issues.length === 1 ? 'issue' : 'issues'}`}
						aria-label={`${pin.issues.length} ${pin.issues.length === 1 ? 'issue' : 'issues'} on ${pin.node.label}`}
						className="absolute z-10 cursor-pointer"
						style={{ left: at.x - size / 2, top: at.y - size }}
						onPointerDown={(event) => event.stopPropagation()}
						onClick={() => {
							const isOpening = openId !== pin.node.id;
							setOpenId(isOpening ? pin.node.id : null);
							actions.highlight(
								isOpening
									? { nodeIds: [...new Set(pin.issues.flatMap((issue) => issue.relatedNodeIds))], wireIds: [...new Set(pin.issues.flatMap((issue) => issue.relatedWireIds))] }
									: null
							);
							if (isOpening) onSelectNode(pin.node.id);
						}}
					>
						<PinMark severity={pin.severity} count={pin.issues.length} size={size} />
					</button>
				);
			})}
			{open ? <PinPopover pin={open} at={positionOf(open.node)} containerWidth={containerWidth} actions={actions} onClose={close} /> : null}
		</>
	);
}
