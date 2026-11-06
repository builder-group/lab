import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { partLook, type TCore } from '@/environment/core';
import { cn } from '@/lib';
import { noteFor } from '@/modules/canvas/add-parts';
import { catalogGroupOf } from '@/modules/catalog/catalog-search';
import { factLabel, factText, factWordings, isFactHidden, isFactUnknown, type TFactWordings } from '@/modules/inspector/fact-wording';
import { formatMoney, formatNumber, formatSize, formatUnit, humanise, parseSizeInput } from '@/modules/inspector/format';
import { CopyButton, FactRow, MenuList, OutLink, PanelSection, Popover, TextButton, TextField } from '@/modules/inspector/kit';
import { usePanels } from '@/modules/inspector/PanelsProvider';
import { useProjectCx } from '@/modules/project';
import { STATUS_LABEL, STATUS_ORDER, type TPartColumn } from './parts-model';
import { artUrl, findArt, StatusGlyph } from './PartThumb';

/** A part's name, with its brand and model under it when known */
export const PartHeading: React.FC<{ definition: TCore.PartDefinition; className?: string }> = (props) => {
	const { definition, className } = props;
	const maker = [definition.brand, definition.model].filter((item) => item != null).join(' ');

	return (
		<div className={className}>
			<h2 className="text-title text-ink font-semibold tracking-[var(--tracking-title)] break-words">{definition.name}</h2>
			{maker !== '' ? <div className="text-ui text-ink-2 mt-0.5">{maker}</div> : null}
		</div>
	);
};

/** The drawing beside its reference photo, equal in size, so the two can be compared */
export const PartFigures: React.FC<{ definition: TCore.PartDefinition; origin: TCore.PartOrigin | null; height?: number }> = (props) => {
	const { definition, origin, height = 112 } = props;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const look = partLook(definition);
	const art = findArt(packs, definition, origin);
	const photo = definition.referenceImage ?? definition.image;
	const [isPhotoBroken, setIsPhotoBroken] = React.useState(false);

	const showsPhoto = photo != null && !isPhotoBroken;

	return (
		<div
			className={cn('grid gap-2', showsPhoto ? 'grid-cols-2' : 'grid-cols-1')}
			data-testid="part-figures"
			style={{ height }}
		>
			<div className={cn('bg-canvas relative flex min-w-0 items-center justify-center overflow-hidden rounded-md border', look.isTrueScale ? 'border-line' : 'border-ink-3 border-dashed')}>
				{art != null ? (
					<img
						alt={`Drawing of ${definition.name}`}
						className="max-h-full max-w-full object-contain p-3"
						draggable={false}
						src={artUrl(art)}
					/>
				) : (
					<span className="text-ui text-ink-3 px-3 text-center">{look.isTrueScale ? 'No drawing yet' : 'No drawing, size unknown'}</span>
				)}
			</div>
			{showsPhoto ? (
				<div className="bg-track relative min-w-0 overflow-hidden rounded-md">
					<img
						alt={`Reference for ${definition.name}`}
						className="h-full w-full object-cover"
						draggable={false}
						onError={() => {
							setIsPhotoBroken(true);
						}}
						src={photo}
					/>
				</div>
			) : null}
		</div>
	);
};

// MARK: - Purchase

/** The status as a control, opening the same short menu as the table */
export const StatusControl: React.FC<{ partId: string; status: TCore.PurchaseStatus }> = (props) => {
	const { partId, status } = props;
	const project = useProjectCx();
	const [isOpen, setIsOpen] = React.useState(false);
	const ref = React.useRef<HTMLButtonElement>(null);

	return (
		<>
			<button
				aria-expanded={isOpen}
				className={cn('text-ui hover:bg-hover -mx-1 flex h-[24px] items-center gap-1.5 rounded-sm px-1', status === 'needed' ? 'text-ink-2' : 'text-ink')}
				data-testid="status-control"
				onClick={() => {
					setIsOpen(!isOpen);
				}}
				ref={ref}
				type="button"
			>
				<StatusGlyph status={status} />
				{STATUS_LABEL[status]}
			</button>
			{isOpen ? (
				<Popover
					anchorRef={ref}
					label="Status"
					onClose={() => {
						setIsOpen(false);
					}}
					width={150}
				>
					<MenuList
						items={STATUS_ORDER.map((id, index) => ({ id, label: STATUS_LABEL[id], glyph: <StatusGlyph status={id} />, keyHint: String(index + 1) }))}
						label="Status"
						onPick={(id) => {
							project.run('part.setPurchaseStatus', { id: partId, status: id });
							setIsOpen(false);
						}}
						selected={status}
					/>
				</Popover>
			) : null}
		</>
	);
};

/** A value that turns into a field when clicked: Enter or leaving keeps it, Esc goes back */
export const InlineValue: React.FC<TInlineValueProps> = (props) => {
	const { display, raw, onCommit, label, testId, placeholder } = props;
	const [isEditing, setIsEditing] = React.useState(false);
	const [hasError, setHasError] = React.useState(false);

	if (!isEditing) {
		return (
			<button
				aria-label={`Edit ${label}`}
				className="mono-tabular text-ui text-ink hover:bg-hover -mx-1 min-h-[20px] rounded-sm px-1 text-right"
				data-testid={testId}
				onClick={() => {
					setIsEditing(true);
					setHasError(false);
				}}
				type="button"
			>
				{display}
			</button>
		);
	}

	const finish = (text: string): void => {
		if (onCommit(text)) {
			setIsEditing(false);
		} else {
			setHasError(true);
		}
	};

	return (
		<input
			aria-invalid={hasError}
			aria-label={label}
			autoFocus
			className={cn('bg-control mono-tabular text-ui text-ink h-[22px] w-[100px] rounded-sm border px-1 text-right outline-none!', hasError ? 'border-error' : 'border-accent-strong')}
			data-testid={testId != null ? `${testId}-input` : undefined}
			defaultValue={raw}
			onBlur={(event) => {
				if (!onCommit(event.target.value)) {
					setIsEditing(false);
					return;
				}
				setIsEditing(false);
			}}
			onFocus={(event) => {
				event.target.select();
			}}
			onKeyDown={(event) => {
				event.stopPropagation();
				if (event.key === 'Enter') {
					event.preventDefault();
					finish(event.currentTarget.value);
				} else if (event.key === 'Escape') {
					event.preventDefault();
					event.currentTarget.onblur = null;
					setIsEditing(false);
				}
			}}
			placeholder={placeholder}
		/>
	);
};

interface TInlineValueProps {
	display: React.ReactNode;
	raw: string;
	/** False keeps the field open, because the text can't be read */
	onCommit: (text: string) => boolean;
	label: string;
	testId?: string;
	placeholder?: string;
}

/** Status, quantity, price and what was paid: the part's line on the list, as it shows in the table */
/** The pack's one quiet line of what's typical for this sort of thing, such as how to go about a fuse's rating, wherever one is being looked at */
export const PartNote: React.FC<{ definition: TCore.PartDefinition; packId: string | null }> = (props) => {
	const { definition, packId } = props;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const pack = packs.find((one) => one.manifest.id === packId);
	const note = pack != null ? noteFor({ pack, part: definition }, catalogGroupOf(definition)?.name ?? null) : null;
	if (note == null) {
		return null;
	}

	return (
		<p className="text-ui text-ink-2 px-4 pb-2" data-testid="part-note">
			{note}
		</p>
	);
};

export const PartPurchase: React.FC<{ partId: string }> = (props) => {
	const { partId } = props;
	const { partsList } = usePanels();
	const rows = useFeatureState(partsList.$rows);
	const row = rows.find((candidate) => candidate.id === partId);
	if (row == null) {
		return null;
	}

	const edit = (column: TPartColumn) => (text: string) => {
		const isOk = partsList.applyEdit(partId, column, text);
		partsList.$hint.set(null);
		return isOk;
	};

	return (
		<div data-testid="part-purchase">
			<div className="flex min-h-[24px] items-center justify-between">
				<span className="text-ui text-ink-2">Buying</span>
				<StatusControl
					partId={partId}
					status={row.status}
				/>
			</div>
			<FactRow
				label="Quantity"
				value={
					<InlineValue
						display={`${formatNumber(row.quantity)}${row.unit === 'piece' ? '' : ` ${formatUnit(row.unit)}`}`}
						label="quantity"
						onCommit={edit('quantity')}
						raw={String(row.quantity)}
						testId="peek-quantity"
					/>
				}
			/>
			<FactRow
				label="Each"
				value={
					<InlineValue
						display={row.unitPrice != null ? formatMoney(row.unitPrice.amount, row.unitPrice.currency) : <span className="text-ink-3">Add price</span>}
						label="price"
						onCommit={edit('each')}
						raw={row.unitPrice != null ? row.unitPrice.amount.toFixed(2) : ''}
						testId="peek-each"
					/>
				}
			/>
			{row.pricePaid == null ? (
				<FactRow
					label="Total"
					value={row.total != null ? formatMoney(row.total.amount, row.total.currency) : <span className="text-ink-2">?</span>}
				/>
			) : null}
			{row.status === 'bought' || row.pricePaid != null ? (
				<FactRow
					label="Paid in all"
					value={
						<InlineValue
							display={row.pricePaid != null ? formatMoney(row.pricePaid.amount, row.pricePaid.currency) : <span className="text-ink-3">Add</span>}
							label="what you paid"
							onCommit={edit('total')}
							raw={row.pricePaid != null ? row.pricePaid.amount.toFixed(2) : ''}
							testId="peek-paid"
						/>
					}
				/>
			) : null}
		</div>
	);
};

/** Links out to the seller and datasheet */
export const PartLinks: React.FC<{ definition: TCore.PartDefinition }> = (props) => {
	const { definition } = props;
	const links = [...(definition.links ?? []), ...(definition.price?.link != null ? [{ title: 'Shop', url: definition.price.link }] : [])];
	if (!links.length) {
		return null;
	}

	return (
		<div className="flex flex-wrap gap-x-3 gap-y-1">
			{links.map((link) => (
				<OutLink
					href={link.url}
					key={`${link.title}-${link.url}`}
				>
					{link.title}
				</OutLink>
			))}
		</div>
	);
};

// MARK: - Facts

export interface TFactLine {
	key: string;
	label: string;
	value: string;
	isUnknown: boolean;
	source: TCore.Source | null;
	/** The behaviour it belongs to, when a person can state it in this project */
	behaviour: string | null;
	/** Stated by hand, so it can be changed by hand */
	isByHand: boolean;
	isByAgent: boolean;
}

function factLine(key: string, fact: TCore.Fact<TCore.FactValue>, sources: TCore.PartDefinition['sources'], wordings: TFactWordings, behaviour: string | null = null): TFactLine {
	return {
		key,
		label: factLabel(key, wordings),
		value: factText(key, fact, wordings),
		isUnknown: isFactUnknown(fact),
		source: fact?.source != null ? (sources?.[fact.source] ?? null) : null,
		behaviour,
		isByHand: fact != null && fact.source == null,
		isByAgent: fact?.by === 'agent'
	};
}

/**
 * Everything a person would read about the part, in one list and in its pack's words. A fact nobody knows says so, as unknown
 * never turns into a number. What a pack marks as for the checks stays out of it.
 */
export function partFacts(definition: TCore.PartDefinition, wordings: TFactWordings): TFactLine[] {
	const lines = new Map<string, TFactLine>();
	const { sources } = definition;
	for (const behaviour of definition.behaviours ?? []) {
		for (const [key, fact] of Object.entries(behaviour.facts ?? {})) {
			if (key !== 'catalogGroup' && !isFactHidden(key, wordings) && !lines.has(key)) {
				lines.set(key, factLine(key, fact, sources, wordings, behaviour.type));
			}
		}
	}
	for (const [key, fact] of Object.entries(definition.material?.facts ?? {})) {
		if (!isFactHidden(key, wordings) && !lines.has(key)) {
			lines.set(key, factLine(key, fact, sources, wordings));
		}
	}
	return [...lines.values()];
}

/** Whether a `Facts` section has anything to hold */
export function hasFacts(definition: TCore.PartDefinition, packs: TCore.Pack[]): boolean {
	return formatSize(definition.body) != null || partFacts(definition, factWordings(packs)).length > 0;
}

/** The unit the catalog's parts state a fact in, when one does. Facts a part leaves open that others give in a unit are the ones to ask for. */
function unitInCatalog(packs: TCore.Pack[], behaviour: string, name: string): string | null {
	for (const pack of packs) {
		for (const part of pack.parts) {
			for (const candidate of part.behaviours ?? []) {
				const fact = candidate.type === behaviour ? candidate.facts?.[name] : null;
				if (fact?.unit != null && typeof fact.value === 'number') {
					return fact.unit;
				}
			}
		}
	}
	return null;
}

/** A fact a person can state here: an unknown one the catalog gives in a unit, or one they stated before */
const StatedFact: React.FC<{ partId: string; fact: TFactLine; unit: string; value: unknown }> = (props) => {
	const { partId, fact, unit, value } = props;
	const project = useProjectCx();
	const shown = typeof value === 'number' ? String(value) : '';
	const [text, setText] = React.useState(shown);
	const [seen, setSeen] = React.useState(shown);
	if (shown !== seen) {
		setSeen(shown);
		setText(shown);
	}

	const commit = (): void => {
		const number = Number(text.trim().replace(',', '.'));
		if (text.trim() === '') {
			if (shown !== '') {
				project.run('part.setFact', { id: partId, behaviour: fact.behaviour, name: fact.key, value: null, unit: null });
			}
		} else if (Number.isFinite(number) && String(number) !== shown) {
			project.run('part.setFact', { id: partId, behaviour: fact.behaviour, name: fact.key, value: number, unit });
		} else if (!Number.isFinite(number)) {
			setText(shown);
		}
	};

	return (
		<span className="flex items-baseline justify-end gap-1">
			<input
				aria-label={fact.label}
				className="mono-tabular text-ink placeholder:text-ink-3 hover:bg-hover focus:bg-control w-16 rounded-xs bg-transparent px-1 text-right outline-none"
				data-testid={`fact-input-${fact.key}`}
				onBlur={commit}
				onChange={(event) => {
					setText(event.target.value);
				}}
				onKeyDown={(event) => {
					if (event.key === 'Enter') {
						event.currentTarget.blur();
					}
				}}
				placeholder="unknown"
				value={text}
			/>
			<span className="text-ink-2">{formatUnit(unit)}</span>
		</span>
	);
};

export const FactsTable: React.FC<{ definition: TCore.PartDefinition; showsSources: boolean; limit?: number; partId?: string }> = (props) => {
	const { definition, showsSources, limit, partId } = props;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const [isExpanded, setIsExpanded] = React.useState(false);
	const facts = partFacts(definition, factWordings(packs));
	const statedUnit = (fact: TFactLine): string | null => (partId != null && fact.behaviour != null && (fact.isUnknown || fact.isByHand) ? unitInCatalog(packs, fact.behaviour, fact.key) : null);
	const factValue = (fact: TFactLine): unknown => (definition.behaviours ?? []).find((behaviour) => behaviour.type === fact.behaviour)?.facts?.[fact.key]?.value;
	const sizeSource = definition.body?.width?.source != null ? (definition.sources?.[definition.body.width.source] ?? null) : null;
	const known = facts.filter((fact) => !fact.isUnknown);
	const askedFor = facts.filter((fact) => statedUnit(fact) != null);
	const shown = limit != null && !isExpanded ? [...askedFor, ...known.filter((fact) => !askedFor.includes(fact)), ...facts.filter((fact) => fact.isUnknown && !askedFor.includes(fact))].slice(0, Math.max(limit, askedFor.length)) : facts;
	const size = formatSize(definition.body);

	// One source usually says many facts, so it's named under the first of them
	const named = new Set<string>();
	const sourceBelow = (source: TCore.Source | null): React.ReactNode => {
		if (!showsSources || source == null || named.has(source.title)) {
			return null;
		}
		named.add(source.title);
		return (
			<span className="text-micro text-ink-2 block text-right">
				{source?.link != null ? (
					<a
						className="underline decoration-[0.5px] underline-offset-2"
						href={source.link}
						rel="noreferrer"
						target="_blank"
						title={source.title}
					>
						{source.title}
					</a>
				) : (
					<span title={source?.title}>{source?.title ?? ''}</span>
				)}
			</span>
		);
	};

	return (
		<div data-testid="part-facts">
			{size != null ? (
				<FactRow
					below={sourceBelow(sizeSource)}
					label="Size"
					title={sizeSource?.title}
					value={size}
				/>
			) : null}
			{shown.map((fact) => {
				const unit = statedUnit(fact);
				return (
					<FactRow
						below={
							fact.isByAgent ? (
								<span
									className="text-micro text-ink-2 block text-right"
									data-testid="fact-by-agent"
								>
									Stated by agent
								</span>
							) : (
								sourceBelow(fact.source)
							)
						}
						key={fact.key}
						label={fact.label}
						title={fact.source?.title}
						value={
							unit != null && partId != null ? (
								<StatedFact
									fact={fact}
									partId={partId}
									unit={unit}
									value={factValue(fact)}
								/>
							) : fact.isUnknown ? (
								<span className="text-ink-3">unknown</span>
							) : (
								fact.value
							)
						}
					/>
				);
			})}
			{limit != null && facts.length > limit && !isExpanded ? (
				<TextButton
					className="mt-1"
					onClick={() => {
						setIsExpanded(true);
					}}
				>
					All {facts.length} facts
				</TextButton>
			) : null}
		</div>
	);
};

export const PortsList: React.FC<{ definition: TCore.PartDefinition }> = (props) => {
	const { definition } = props;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const [isOpen, setIsOpen] = React.useState(false);
	const ports = definition.ports ?? [];
	if (!ports.length) {
		return null;
	}
	const kinds = new Map(packs.flatMap((pack) => pack.portKinds).map((kind) => [kind.id, kind]));

	return (
		<PanelSection testId="part-ports">
			<button
				aria-expanded={isOpen}
				className="text-ui text-ink hover:text-ink-2 flex w-full items-center justify-between font-semibold"
				data-testid="part-ports-toggle"
				onClick={() => {
					setIsOpen(!isOpen);
				}}
				type="button"
			>
				<span>Ports</span>
				<span className="mono-tabular text-ink-2 font-normal">{ports.length}</span>
			</button>
			{isOpen ? (
				<div className="mt-1.5">
					{ports.map((port) => (
						<FactRow
							isMono={false}
							key={port.id}
							label={port.name}
							value={<span className="text-ink-2">{kinds.get(port.kind)?.name ?? humanise(port.kind)}</span>}
						/>
					))}
				</div>
			) : null}
		</PanelSection>
	);
};

/** A part whose size isn't known: type it, or ask an agent to find it. Either way, until then nothing says it's to scale. */
export const SizeUnknown: React.FC<{ partId: string; definition: TCore.PartDefinition }> = (props) => {
	const { partId, definition } = props;
	const project = useProjectCx();
	const [error, setError] = React.useState<string | null>(null);
	const [isWhyOpen, setIsWhyOpen] = React.useState(false);
	const look = partLook(definition);
	if (look.isTrueScale) {
		return null;
	}

	const commit = (text: string): void => {
		if (text.trim() === '') {
			return;
		}
		const size = parseSizeInput(text);
		if (size == null) {
			setError('Type width × height in mm, such as 130 × 100.');
			return;
		}
		const fact = (value: number): TCore.KnownFact<number> => ({ value, unit: 'mm', source: null });
		const [isEditOk, editErr] = project.run('part.edit', { id: partId, body: { width: fact(size.width), height: fact(size.height), depth: size.depth != null ? fact(size.depth) : null } });
		setError(isEditOk ? null : editErr.message);
	};

	return (
		<div
			className="flex flex-col gap-2"
			data-testid="size-unknown"
		>
			<p className="text-ui text-ink-2">
				Size unknown, so not to scale.{' '}
				{isWhyOpen ? (
					'Any length touching it is not verified.'
				) : (
					<TextButton
						data-testid="size-why"
						onClick={() => {
							setIsWhyOpen(true);
						}}
					>
						Why
					</TextButton>
				)}
			</p>
			<TextField
				aria-invalid={error != null}
				data-testid="size-input"
				onBlur={(event) => {
					commit(event.target.value);
				}}
				onKeyDown={(event) => {
					event.stopPropagation();
					if (event.key === 'Enter') {
						event.preventDefault();
						commit(event.currentTarget.value);
					}
				}}
				placeholder="Width × height × depth in mm"
			/>
			{error != null ? <p className="text-ui text-ink-2">{error}</p> : null}
			<div className="flex items-center gap-2">
				<CopyButton
					label="Copy prompt"
					text={`Find the real size of this part for my Yadori project and set it, leaving anything you can't confirm as unknown: ${[definition.brand, definition.model, definition.name].filter((item) => item != null).join(' ')}`}
				/>
				<span className="text-ui text-ink-2">to ask your agent</span>
			</div>
		</div>
	);
};
