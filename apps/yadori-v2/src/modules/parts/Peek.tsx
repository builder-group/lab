import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { formatMoney, parseMoneyInput } from '@/modules/inspector/format';
import { ControlButton, FactRow, PanelSection, TextButton, TextField } from '@/modules/inspector/kit';
import { usePanels } from '@/modules/inspector/PanelsProvider';
import { useProjectCx } from '@/modules/project';
import { useShellCx } from '@/modules/shell';
import { connectionName, placementName, portName } from './part-names';
import { FactsTable, PartFigures, PartHeading, PartLinks, PartPurchase, PortsList, SizeUnknown } from './PartDetails';
import { usualCurrency } from './parts-model';

/** A part's details beside the table, which stays usable: everything rare that the rows leave out */
export const Peek: React.FC<{ panel: { kind: 'peek'; partId: string } }> = (props) => {
	const { panel } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const shell = useShellCx();
	const part = document.parts[panel.partId];

	React.useEffect(() => {
		if (part == null) {
			shell.closeRight();
		}
	}, [part, shell]);

	if (part == null) {
		return null;
	}
	const { definition } = part;
	const hasFacts = definition.body != null || (definition.behaviours ?? []).some((behaviour) => Object.keys(behaviour.facts ?? {}).length > 0) || definition.material?.facts != null;

	return (
		<div
			className="pb-6"
			data-testid="peek"
		>
			<div className="px-4 pt-3 pr-10 pb-3">
				<PartHeading definition={definition} />
			</div>
			<div className="px-4 pb-3">
				<PartFigures
					definition={definition}
					origin={part.origin}
					height={136}
				/>
			</div>
			<PanelSection>
				<PartPurchase partId={panel.partId} />
				<div className="mt-2">
					<PartLinks definition={definition} />
				</div>
			</PanelSection>
			{hasFacts ? (
				<PanelSection title="Facts and sources">
					<FactsTable
						definition={definition}
						partId={panel.partId}
						showsSources
					/>
				</PanelSection>
			) : null}
			<SizeSection
				definition={definition}
				partId={panel.partId}
			/>
			<PortsList definition={definition} />
			<PriceHistory definition={definition} />
			<WhereUsed
				partId={panel.partId}
				project={document}
			/>
			<AddPrice
				definition={definition}
				partId={panel.partId}
			/>
			<RemoveLine partId={panel.partId} />
		</div>
	);
};

const SizeSection: React.FC<{ partId: string; definition: TCore.PartDefinition }> = (props) => {
	const { partId, definition } = props;
	// Something with a unit like square metres has no shape to know, so it asks for nothing
	if (definition.unit !== 'piece' || definition.material != null || definition.body != null) {
		return null;
	}

	return (
		<PanelSection title="Size">
			<SizeUnknown
				definition={definition}
				partId={panel.partId}
			/>
		</PanelSection>
	);
};

// MARK: - Price history

const PriceHistory: React.FC<{ definition: TCore.PartDefinition }> = (props) => {
	const { definition } = props;
	const history = definition.priceHistory ?? [];
	if (!history.length) {
		return null;
	}
	const latest = [...history].sort((a, b) => a.date.localeCompare(b.date))[history.length - 1];
	const currency = latest?.currency ?? 'EUR';
	const points = history.filter((point) => point.currency === currency).sort((a, b) => a.date.localeCompare(b.date));
	const others = history.length - points.length;

	return (
		<PanelSection
			testId="price-history"
			title="Price history"
		>
			{points.length >= 2 ? (
				<PriceChart points={points} />
			) : (
				points.map((point) => (
					<FactRow
						key={`${point.date}-${String(point.amount)}`}
						label={point.date}
						value={formatMoney(point.amount, point.currency)}
					/>
				))
			)}
			{latest?.seller != null ? <div className="text-ui text-ink-2 mt-1">Last seen at {latest.seller}</div> : null}
			{others > 0 ? <div className="text-ui text-ink-2 mt-1">{others} more in other currencies</div> : null}
		</PanelSection>
	);
};

const CHART_WIDTH = 400;
const CHART_HEIGHT = 64;

/** One line over time, to scale in both directions, with the price under the pointer */
const PriceChart: React.FC<{ points: TCore.PriceObservation[] }> = (props) => {
	const { points } = props;
	const [hovered, setHovered] = React.useState<number | null>(null);
	const amounts = points.map((point) => point.amount);
	const low = Math.min(...amounts);
	const high = Math.max(...amounts);
	const times = points.map((point) => Date.parse(point.date));
	const start = times[0] ?? 0;
	const span = Math.max(1, (times[times.length - 1] ?? 0) - start);
	const padding = 6;

	const xy = points.map((point, index) => ({
		x: padding + (((times[index] ?? 0) - start) / span) * (CHART_WIDTH - padding * 2),
		y: padding + (high === low ? 0.5 : 1 - (point.amount - low) / (high - low)) * (CHART_HEIGHT - padding * 2)
	}));
	const line = xy.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');
	const last = xy[xy.length - 1];
	const current = points[hovered ?? points.length - 1];
	const lowest = points.reduce((best, point) => (point.amount < best.amount ? point : best), points[0] as TCore.PriceObservation);

	const onPointerMove = (event: React.PointerEvent<SVGSVGElement>): void => {
		const box = event.currentTarget.getBoundingClientRect();
		const x = ((event.clientX - box.left) / box.width) * CHART_WIDTH;
		let best = 0;
		xy.forEach((point, index) => {
			if (Math.abs(point.x - x) < Math.abs((xy[best]?.x ?? 0) - x)) {
				best = index;
			}
		});
		setHovered(best);
	};

	return (
		<div data-testid="price-chart">
			<svg
				aria-label={`Price from ${formatMoney(points[0]?.amount ?? 0, points[0]?.currency ?? 'EUR')} to ${formatMoney(current?.amount ?? 0, current?.currency ?? 'EUR')}`}
				className="text-ink block w-full"
				onPointerLeave={() => {
					setHovered(null);
				}}
				onPointerMove={onPointerMove}
				role="img"
				viewBox={`0 0 ${String(CHART_WIDTH)} ${String(CHART_HEIGHT)}`}
			>
				<line
					className="stroke-line"
					strokeWidth="1"
					x1={0}
					x2={CHART_WIDTH}
					y1={CHART_HEIGHT - 0.5}
					y2={CHART_HEIGHT - 0.5}
				/>
				<path
					d={line}
					fill="none"
					stroke="currentColor"
					strokeLinecap="round"
					strokeLinejoin="round"
					strokeWidth="1.5"
					vectorEffect="non-scaling-stroke"
				/>
				{hovered != null && xy[hovered] != null ? (
					<line
						className="stroke-line-strong"
						strokeWidth="1"
						x1={xy[hovered].x}
						x2={xy[hovered].x}
						y1={0}
						y2={CHART_HEIGHT}
					/>
				) : null}
				{(hovered != null ? xy[hovered] : last) != null ? (
					<circle
						cx={(hovered != null ? xy[hovered] : last)?.x}
						cy={(hovered != null ? xy[hovered] : last)?.y}
						fill="currentColor"
						r="3"
					/>
				) : null}
			</svg>
			<div className="mono-tabular text-micro text-ink-2 mt-1 flex justify-between">
				<span>{current?.date}</span>
				<span>
					{formatMoney(current?.amount ?? 0, current?.currency ?? 'EUR')}
					{hovered == null ? `, lowest ${formatMoney(lowest.amount, lowest.currency)}` : current?.seller != null ? `, ${current.seller}` : ''}
				</span>
			</div>
		</div>
	);
};

// MARK: - Where used

const WhereUsed: React.FC<{ partId: string; project: TCore.Project }> = (props) => {
	const { partId, project } = props;
	const { canvas } = usePanels();

	const placements = Object.entries(project.placements).filter(([, placement]) => placement.partId === partId);
	const runs = Object.entries(project.runs).filter(([, run]) => run.materialId === partId);
	const connected = new Map<string, string>();
	const placementIds = new Set(placements.map(([id]) => id));
	for (const run of Object.values(project.runs)) {
		for (const conductor of run.conductors) {
			if (placementIds.has(conductor.a.placementId)) {
				connected.set(conductor.b.placementId, `${placementName(project, conductor.b.placementId)}, ${portName(project, conductor.b)}`);
			}
			if (placementIds.has(conductor.b.placementId)) {
				connected.set(conductor.a.placementId, `${placementName(project, conductor.a.placementId)}, ${portName(project, conductor.a)}`);
			}
		}
	}
	if (!placements.length && !runs.length) {
		return null;
	}

	const placedOn = project.canvases.flatMap((canvasEntry) => {
		const onCanvas = placements.filter(([, placement]) => placement.canvasId === canvasEntry.id);
		return onCanvas.length > 0 ? [{ canvas: canvasEntry, ids: onCanvas.map(([id]) => id) }] : [];
	});

	return (
		<PanelSection
			testId="where-used"
			title="Used"
		>
			{placedOn.map((entry) => (
				<button
					className="text-ui hover:bg-hover -mx-1 flex min-h-[24px] w-[calc(100%+2*var(--spacing))] items-center justify-between rounded-sm px-1 text-left"
					key={entry.canvas.id}
					onClick={() => {
						canvas.focusItems(entry.ids.map((id) => ({ kind: 'placement' as const, id })));
					}}
					type="button"
				>
					<span className="text-ink">{entry.canvas.name}</span>
					<span className="mono-tabular text-ink-2">{entry.ids.length} placed</span>
				</button>
			))}
			{runs.map(([id]) => (
				<button
					className="text-ui text-ink hover:bg-hover -mx-1 flex min-h-[24px] w-[calc(100%+2*var(--spacing))] items-center rounded-sm px-1 text-left"
					key={id}
					onClick={() => {
						canvas.focusItems([{ kind: 'run', id }]);
					}}
					type="button"
				>
					{connectionName(project, id)}
				</button>
			))}
			{connected.size > 0 ? (
				<FactRow
					isMono={false}
					label="Connected to"
					value={<span className="text-ink-2">{[...connected.values()].join('; ')}</span>}
				/>
			) : null}
		</PanelSection>
	);
};

// MARK: - Add price

/** Records a price seen somewhere. It joins the history, and the first one becomes the part's price. */
const AddPrice: React.FC<{ partId: string; definition: TCore.PartDefinition }> = (props) => {
	const { partId, definition } = props;
	const project = useProjectCx();
	const { partsList } = usePanels();
	const [amount, setAmount] = React.useState('');
	const [seller, setSeller] = React.useState('');
	const [link, setLink] = React.useState('');
	const [hasError, setHasError] = React.useState(false);

	const submit = (event: React.FormEvent): void => {
		event.preventDefault();
		const parsed = parseMoneyInput(amount);
		if (parsed == null) {
			setHasError(true);
			return;
		}
		const currency = parsed.currency ?? definition.price?.currency ?? usualCurrency(partsList.$rows.value);
		const date = new Date().toISOString().slice(0, 10);
		const trimmedLink = link.trim();
		const observation = { amount: parsed.amount, currency, date, seller: seller.trim() !== '' ? seller.trim() : null, link: trimmedLink !== '' ? trimmedLink : null, recordedBy: 'person' };
		project.runAll([
			{ name: 'part.addPriceObservation', input: { id: partId, observation } },
			...(definition.price == null ? [{ name: 'part.edit', input: { id: partId, price: { amount: parsed.amount, currency, date, link: observation.link } } }] : [])
		]);
		setAmount('');
		setSeller('');
		setLink('');
		setHasError(false);
	};

	return (
		<PanelSection title="Add a price">
			<form
				className="flex flex-col gap-1.5"
				data-testid="add-price"
				onSubmit={submit}
			>
				<div className="grid grid-cols-[96px_1fr] gap-1.5">
					<TextField
						aria-invalid={hasError}
						aria-label="Price"
						className="mono-tabular"
						data-testid="add-price-amount"
						onChange={(event) => {
							setAmount(event.target.value);
							setHasError(false);
						}}
						onKeyDown={(event) => {
							event.stopPropagation();
						}}
						placeholder="Price"
						value={amount}
					/>
					<TextField
						aria-label="Seller"
						onChange={(event) => {
							setSeller(event.target.value);
						}}
						onKeyDown={(event) => {
							event.stopPropagation();
						}}
						placeholder="Seller"
						value={seller}
					/>
				</div>
				<div className="grid grid-cols-[1fr_auto] gap-1.5">
					<TextField
						aria-label="Link"
						onChange={(event) => {
							setLink(event.target.value);
						}}
						onKeyDown={(event) => {
							event.stopPropagation();
						}}
						placeholder="Link, if any"
						value={link}
					/>
					<ControlButton type="submit">Record</ControlButton>
				</div>
				{hasError ? <p className="text-ui text-ink-2">Type a price, such as 12.50.</p> : null}
			</form>
		</PanelSection>
	);
};

const RemoveLine: React.FC<{ partId: string }> = (props) => {
	const { partId } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const isUsed = Object.values(document.placements).some((placement) => placement.partId === partId) || Object.values(document.runs).some((run) => run.materialId === partId);
	if (isUsed) {
		return null;
	}

	return (
		<div className="px-4 pt-3">
			<TextButton
				data-testid="remove-line"
				onClick={() => {
					project.run('part.remove', { id: partId });
				}}
			>
				Remove from the list
			</TextButton>
		</div>
	);
};
