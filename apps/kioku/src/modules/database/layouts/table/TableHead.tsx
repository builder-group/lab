import React from 'react';
import { TITLE, type TDatabaseSchema, type TProperty } from '../../database';
import {
	AddPropertyButton,
	ColumnHeader,
	type TDatabaseControls
} from '../../properties/PropertyMenu';
import { usePointerDrag } from '../../use-pointer-drag';
import { COLUMN_MIN } from './column-widths';
import { PINNED } from './table-classes';

/**
 * The column headers, apart from the rows so scrolling renders only rows: each opens its property's menu, is dragged
 * sideways to reorder the view's columns and resized from its right edge, and Add a property ends the row
 */
export const TableHead: React.FC<TTableHeadProps> = React.memo((props) => {
	const {
		folder,
		columns,
		properties,
		schemas,
		controls,
		widths,
		minWidths,
		onResize,
		onMove,
		onDropLine
	} = props;
	const rowRef = React.useRef<HTMLTableRowElement>(null);
	// Where a dragged column would go, as a place between the columns, 0 before the first
	const [dropAt, setDropAt] = React.useState<number | null>(null);
	const headers = (): HTMLElement[] => [
		...(rowRef.current?.querySelectorAll<HTMLElement>('th[data-column]') ?? [])
	];
	const placeAt = (x: number): number =>
		headers().filter((th) => {
			const box = th.getBoundingClientRect();
			return box.left + box.width / 2 < x;
		}).length;
	// A column's header dragged sideways reorders the view's columns, as Notion's does, writing `columns:` as the
	// Properties list does; Escape puts it back
	const drag = usePointerDrag<number>({
		isStartedOnItself: true,
		onMove: (_from, x) => setDropAt(placeAt(x)),
		onDrop: (from, x) => {
			setDropAt(null);
			const place = placeAt(x);
			const to = place > from ? place - 1 : place;
			const next = [...columns];
			const [moved] = next.splice(from, 1);
			if (controls == null || moved == null || to === from) {
				return;
			}
			next.splice(to, 0, moved);
			onMove(next);
			controls.views.updateView((v) => ({ ...v, columns: next.map((p) => p.name) }));
		},
		onCancel: () => setDropAt(null)
	});
	const from = drag.dragging?.item ?? null;
	// The line shows only where the column would move to
	const line =
		from != null && dropAt != null && dropAt !== from && dropAt !== from + 1 ? dropAt : null;
	// The table draws the line down from the header through its last row, at the edge of the place: a column's left
	// edge, or the last one's right edge after it
	React.useLayoutEffect(() => {
		const all = headers();
		const at = line == null ? null : all[line];
		const last = all[all.length - 1];
		onDropLine(
			line == null
				? null
				: at != null
					? at.getBoundingClientRect().left
					: (last?.getBoundingClientRect().right ?? null)
		);
	}, [line, onDropLine]);
	// The right edge of each column, dragged to resize it like Notion's
	const edge = (name: string, at: number): React.ReactNode =>
		onResize == null ? null : (
			<ColumnResizer
				label={`Resize ${name}`}
				width={widths[at] ?? 0}
				min={minWidths[at] ?? COLUMN_MIN}
				onResize={(width, isDone) => onResize(name, width, isDone)}
			/>
		);
	return (
		<thead>
			<tr ref={rowRef} className={HEADER_ROW}>
				<ColumnHeader
					folder={folder}
					property={null}
					properties={properties}
					schemas={schemas}
					controls={controls}
					className={PINNED}
					edge={edge(TITLE, 0)}
				/>
				{columns.map((property, i) => (
					<ColumnHeader
						key={property.name}
						folder={folder}
						property={property}
						properties={properties}
						schemas={schemas}
						controls={controls}
						edge={edge(property.name, i + 1)}
						drag={
							controls == null
								? undefined
								: {
										start: (event) => drag.start(i, event),
										wasDropped: drag.wasDropped,
										carried: from === i ? drag.dragging : null
									}
						}
					/>
				))}
				<th className="p-0 text-left">
					{controls != null ? (
						<AddPropertyButton
							folder={folder}
							properties={properties}
							schemas={schemas}
							editSchema={controls.editSchema}
							views={controls.views}
						/>
					) : null}
				</th>
			</tr>
		</thead>
	);
});

interface TTableHeadProps {
	folder: string;
	columns: TProperty[];
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	controls: TDatabaseControls | null;
	/** Each column's width in px, the title first */
	widths: readonly number[];
	/** The narrowest each column can be dragged to, the title first */
	minWidths: readonly number[];
	/** Follows a column's edge being dragged and its release; `null` where the widths can't be kept */
	onResize: ((name: string, width: number, isDone: boolean) => void) | null;
	/** Shows the columns in the order a header was dropped in, until the view shows it */
	onMove: (columns: TProperty[]) => void;
	/** Where a dragged column would land, as the x of that edge in the window, `null` while it would land nowhere new */
	onDropLine: (x: number | null) => void;
}

// The header is the table's top band, uncolored as Notion's is, without column lines and with one hairline under it
// A header's control that Tab reaches scrolls clear of the pinned Name column, as `NAME_CLEAR` says
const HEADER_ROW =
	'text-(--content-property-label) text-left [&>th]:bg-(--table-fill) [&>th]:border-base-content/9 [&>th]:border-b [&>th~th_button]:scroll-ml-(--name-width)';

const COLUMN_MAX = 1200;

/**
 * A column's right edge, a 5px band that resizes it when dragged, as Notion's: the resize cursor on it, and a
 * line in the accent color along the header while it is hovered or dragged. `onResize` follows the drag and is
 * called once more with `isDone` when the pointer is let go.
 */
const ColumnResizer: React.FC<{
	label: string;
	width: number;
	min: number;
	onResize: (width: number, isDone: boolean) => void;
}> = (props) => {
	const { label, width, min, onResize } = props;
	const [isDragging, setIsDragging] = React.useState(false);
	const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
		e.preventDefault();
		e.stopPropagation();
		const start = e.clientX;
		const target = e.currentTarget;
		target.setPointerCapture(e.pointerId);
		setIsDragging(true);
		document.body.style.cursor = 'col-resize';
		document.body.style.userSelect = 'none';
		let last = width;
		const onMove = (move: PointerEvent): void => {
			last = Math.round(Math.min(COLUMN_MAX, Math.max(min, width + move.clientX - start)));
			onResize(last, false);
		};
		const onUp = (): void => {
			target.removeEventListener('pointermove', onMove);
			target.removeEventListener('pointerup', onUp);
			target.removeEventListener('pointercancel', onUp);
			document.body.style.cursor = '';
			document.body.style.userSelect = '';
			setIsDragging(false);
			onResize(last, true);
		};
		target.addEventListener('pointermove', onMove);
		target.addEventListener('pointerup', onUp);
		target.addEventListener('pointercancel', onUp);
	};
	return (
		<div
			role="separator"
			aria-label={label}
			aria-orientation="vertical"
			aria-valuenow={width}
			data-dragging={isDragging ? '' : undefined}
			onPointerDown={onPointerDown}
			// The click that ends a drag stays off the header's menu
			onClick={(e) => e.stopPropagation()}
			// eslint-disable-next-line design/no-raw-px -- a 5px band to grab, centered on the column edge
			className="after:bg-primary absolute inset-y-0 -right-[3px] z-[3] w-[5px] cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-px after:w-(--w-indicator) after:opacity-0 after:transition-opacity after:duration-100 after:content-[''] hover:after:opacity-100 data-dragging:after:opacity-100"
		/>
	);
};
