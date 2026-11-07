import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { RollShelf } from '@/modules/canvas/RollShelf';
import { formatNumber, formatQuantity } from '@/modules/inspector/format';
import { TextField } from '@/modules/inspector/kit';
import { usePanels } from '@/modules/inspector/PanelsProvider';
import { useProjectCx } from '@/modules/project';
import { UNFOLD, useShellCx } from '@/modules/shell';
import { sidebarSections, type TPartRow } from './parts-model';
import { PlacedGlyph } from './PartThumb';

/** A long list earns a filter field. A short one needs none. */
const FIND_FIELD_AT = 12;

/** The sidebar: cables and hoses, then Not placed, Placed and List only. Drag a row to place it. A click selects it on the canvas. */
export const PartsPanel: React.FC = () => {
	const { partsList, canvas } = usePanels();
	const rows = useFeatureState(partsList.$rows);
	const selection = useFeatureState(canvas.$selection);
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const [query, setQuery] = React.useState('');
	const shell = useShellCx();
	// A project with nothing in it has nothing to list yet, and the way to start is in the middle of the window
	const isStarted = useFeatureState(shell.$unfolded) > UNFOLD.empty;

	const shown = React.useMemo(() => {
		const words = query.trim().toLowerCase().split(/\s+/).filter((word) => word !== '');
		// A part with nothing left of it has no row until it's needed again, and stays in the table
		const needed = rows.filter((row) => row.quantity > 0);
		return words.length > 0 ? needed.filter((row) => words.every((word) => row.searchText.includes(word))) : needed;
	}, [rows, query]);
	// What's drawn with has its own shelf
	const sections = React.useMemo(() => sidebarSections(shown.filter((row) => row.definition.material == null)), [shown]);

	const selectedParts = React.useMemo(() => {
		const parts = new Set<string>();
		for (const ref of selection) {
			if (ref.kind === 'placement') {
				const partId = document.placements[ref.id]?.partId;
				if (partId != null) {
					parts.add(partId);
				}
			}
		}
		return parts;
	}, [selection, document]);

	return (
		<div
			className="flex min-h-0 flex-1 flex-col"
			data-testid="parts-panel"
		>
			{rows.length >= FIND_FIELD_AT ? (
				<div className="shrink-0 px-2 pb-1.5">
					<TextField
						aria-label="Find a part"
						data-testid="parts-panel-find"
						onChange={(event) => {
							setQuery(event.target.value);
						}}
						onKeyDown={(event) => {
							if (event.key === 'Escape') {
								setQuery('');
								return;
							}
							const first = window.document.querySelector<HTMLButtonElement>('[data-testid=sidebar-part]');
							if (event.key === 'Enter') {
								// The field keeps its focus, so another word can follow
								event.preventDefault();
								first?.click();
							} else if (event.key === 'ArrowDown') {
								event.preventDefault();
								first?.focus();
								first?.click();
							}
						}}
						placeholder="Find a part"
						value={query}
					/>
				</div>
			) : null}
			<div className="min-h-0 flex-1 overflow-y-auto pb-2">
				{isStarted ? <RollShelf /> : null}
				<Section
					rows={sections.notPlaced}
					selectedParts={selectedParts}
					testId="section-not-placed"
					title="Not placed"
				/>
				<Section
					rows={sections.placed}
					selectedParts={selectedParts}
					testId="section-placed"
					title="Placed"
				/>
				<Section
					rows={sections.listOnly}
					selectedParts={selectedParts}
					testId="section-list-only"
					title="List only"
				/>
			</div>
		</div>
	);
};

const Section: React.FC<TSectionProps> = (props) => {
	const { title, rows, selectedParts, testId } = props;
	if (!rows.length) {
		return null;
	}

	return (
		<section
			className="mt-2 first:mt-0"
			data-testid={testId}
		>
			<div className="text-label text-ink-2 flex h-[22px] items-center justify-between px-3 font-semibold">
				<span>{title}</span>
				<span className="mono-tabular font-normal">{title === 'Placed' ? rows.reduce((sum, row) => sum + row.placed, 0) : rows.length}</span>
			</div>
			<ul className="px-1.5">
				{rows.map((row) => (
					<Row
						isSelected={selectedParts.has(row.id)}
						key={row.id}
						row={row}
					/>
				))}
			</ul>
		</section>
	);
};

interface TSectionProps {
	title: string;
	rows: TPartRow[];
	selectedParts: ReadonlySet<string>;
	testId: string;
}

const Row: React.FC<{ row: TPartRow; isSelected: boolean }> = React.memo(function Row(props) {
	const { row, isSelected } = props;
	const shell = useShellCx();
	const project = useProjectCx();
	const { canvas } = usePanels();
	const pressRef = React.useRef<{ x: number; y: number } | null>(null);

	const onClick = (event: React.MouseEvent): void => {
		const press = pressRef.current;
		if (press != null && Math.hypot(event.clientX - press.x, event.clientY - press.y) >= 4) {
			return;
		}
		const document = project.$document.value;
		const placements = Object.entries(document.placements).flatMap(([id, placement]) => (placement.partId === row.id ? [{ kind: 'placement' as const, id }] : []));
		const runs = placements.length > 0 ? [] : Object.entries(document.runs).flatMap(([id, run]) => (run.materialId === row.id ? [{ kind: 'run' as const, id }] : []));
		const refs = [...placements, ...runs];
		if (refs.length > 0) {
			canvas.focusItems(refs);
		} else {
			shell.openRight({ kind: 'peek', partId: row.id });
		}
	};

	return (
		<li>
			<button
				className={cn(
					'text-ui flex h-[26px] w-full items-center gap-2 rounded-sm px-1.5 text-left',
					isSelected ? 'bg-accent-tint text-ink' : 'hover:bg-hover active:bg-press',
					row.placedKind === 'list-only' ? 'text-ink-2' : 'text-ink'
				)}
				data-part-id={row.id}
				data-testid="sidebar-part"
				onClick={onClick}
				onKeyDown={(event) => {
					if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
						return;
					}
					// Arrows walk the list and what's selected follows, rather than nudging what's on the canvas
					event.preventDefault();
					event.stopPropagation();
					pressRef.current = null;
					const rows = [...window.document.querySelectorAll<HTMLButtonElement>('[data-testid=sidebar-part]')];
					const next = rows[rows.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)];
					if (next == null && event.key === 'ArrowUp') {
						window.document.querySelector<HTMLInputElement>('[data-testid=parts-panel-find]')?.focus();
						return;
					}
					next?.focus();
					next?.click();
				}}
				onPointerDown={(event) => {
					pressRef.current = { x: event.clientX, y: event.clientY };
					shell.drag.begin(event, { type: 'list-part', partId: row.id }, row.definition);
				}}
				title={row.definition.brand != null ? `${row.definition.brand} ${row.name}` : row.name}
				type="button"
			>
				<PlacedGlyph kind={row.placedKind} />
				<span className="min-w-0 flex-1 truncate">{row.name}</span>
				<span className="mono-tabular text-micro text-ink-2 shrink-0">{countLabel(row)}</span>
			</button>
		</li>
	);
});

function countLabel(row: TPartRow): string {
	if (row.placedKind === 'list-only' || row.placedKind === 'material') {
		return row.quantity > 0 ? formatQuantity(row.quantity, row.unit) : '';
	}
	return `${formatNumber(row.placed)}/${formatNumber(row.quantity)}`;
}
