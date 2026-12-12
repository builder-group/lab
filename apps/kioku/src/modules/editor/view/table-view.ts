import type { Node } from 'prosemirror-model';
import type { EditorView, NodeView } from 'prosemirror-view';
import {
	addColumn,
	addRow,
	alignColumn,
	cellAt,
	clearColumn,
	clearRow,
	duplicateColumn,
	duplicateRow,
	removeColumn,
	removeRow
} from '../ops/table';
import type { BlockPortals, TPortalHandle } from './BlockPortals';
import { isOutsideMark } from './outside-marks';
import { TableHandles, type TTableCommand, type TTableHandlesProps } from './TableHandles';

/**
 * A table's element: the scrolling table, whose body holds the rows, and its hover handles beside it, a React part
 * (`TableHandles`). Each column's alignment shows on its cells.
 */
export class TableView implements NodeView {
	readonly dom: HTMLElement;
	readonly contentDOM: HTMLElement;
	private readonly handlesDom: HTMLElement | null = null;
	private readonly handles: TPortalHandle<TOwnProps> | null = null;
	private readonly table: HTMLTableElement;
	private readonly alignStyle: HTMLStyleElement;

	constructor(
		private node: Node,
		private readonly view: EditorView,
		private readonly getPos: () => number | undefined,
		portals: BlockPortals | null
	) {
		this.dom = document.createElement('div');
		this.dom.className = 'kk-table-frame';
		const scroller = document.createElement('div');
		scroller.className = 'kioku-table';
		this.table = document.createElement('table');
		this.table.dataset['table'] = String((lastTable += 1));
		this.alignStyle = document.createElement('style');
		this.contentDOM = document.createElement('tbody');
		this.table.append(this.contentDOM);
		scroller.append(this.table);
		this.dom.append(scroller, this.alignStyle);
		if (portals != null) {
			this.handlesDom = document.createElement('div');
			this.handlesDom.className = 'kk-table-handles';
			this.handlesDom.contentEditable = 'false';
			this.dom.append(this.handlesDom);
			this.handles = portals.mount<TTableHandlesProps>(this.handlesDom, TableHandles, {
				frame: this.dom,
				align: this.align(),
				act: (command) => this.act(command)
			});
		}
		this.paintAlign();
	}

	update(node: Node): boolean {
		if (node.type !== this.node.type) {
			return false;
		}
		const isAlignChanged = node.attrs['align'] !== this.node.attrs['align'];
		this.node = node;
		if (isAlignChanged) {
			this.handles?.update({ align: this.align() });
		}
		if (isAlignChanged) {
			this.paintAlign();
		}
		return true;
	}

	destroy(): void {
		this.handles?.unmount();
	}

	stopEvent(event: Event): boolean {
		return this.isHandles(event.target) && !PASSED_EVENTS.has(event.type);
	}

	ignoreMutation(
		mutation: MutationRecord | { type: 'selection'; target: globalThis.Node }
	): boolean {
		// Only the rows are the document's; the frame, the style and the handles are the view's own
		return (
			!this.contentDOM.contains(mutation.target) ||
			isOutsideMark(mutation) ||
			this.isHandles(mutation.target)
		);
	}

	private isHandles(target: EventTarget | null): boolean {
		return (
			this.handlesDom != null &&
			target instanceof globalThis.Node &&
			this.handlesDom.contains(target)
		);
	}

	private align(): string[] {
		return this.node.attrs['align'] as string[];
	}

	/**
	 * Each column's alignment on its cells, as a style rule for the table: setting it on the cells would change the
	 * document's DOM, which the editor reads back as an edit
	 */
	private paintAlign(): void {
		const id = this.table.dataset['table'] ?? '';
		this.alignStyle.textContent = this.align()
			.map((value, index) =>
				value === 'left' || value === 'center' || value === 'right'
					? `table[data-table="${id}"] td:nth-child(${String(index + 1)}) { text-align: ${value}; }`
					: ''
			)
			.join('\n');
	}

	/** Runs a handle's command on the table, keeping the caret's row or column where it can */
	private act(command: TTableCommand): void {
		const pos = this.getPos();
		if (pos == null || !this.view.editable) {
			return;
		}
		const { state } = this.view;
		const caret = cellAt(state);
		const isHere = caret?.tablePos === pos;
		const rows = this.node.childCount;
		const columns = this.node.firstChild?.childCount ?? 0;
		const tr = state.tr;
		switch (command.type) {
			case 'addRow':
				addRow(tr, pos, Math.min(command.at, rows), isHere ? caret.column : 0);
				break;
			case 'addColumn':
				// The caret goes to the new column's header, where it is named
				addColumn(tr, pos, Math.min(command.at, columns), 0);
				break;
			case 'duplicateRow':
				duplicateRow(tr, pos, command.at, isHere ? caret.column : 0);
				break;
			case 'clearRow':
				clearRow(tr, pos, command.at, isHere ? caret.column : 0);
				break;
			case 'duplicateColumn':
				duplicateColumn(tr, pos, command.at, isHere ? caret.row : 0);
				break;
			case 'clearColumn':
				clearColumn(tr, pos, command.at, isHere ? caret.row : 0);
				break;
			case 'removeRow':
				removeRow(tr, pos, command.at);
				break;
			case 'removeColumn':
				removeColumn(tr, pos, command.at);
				break;
			case 'align':
				alignColumn(tr, pos, command.column, command.value);
				break;
		}
		this.view.dispatch(tr);
		this.view.focus();
	}
}

let lastTable = 0;

type TOwnProps = Omit<TTableHandlesProps, 'host' | 'pagePath' | 'readOnly'>;

// Hover still reaches the editor through the handles, so the block handle shows
const PASSED_EVENTS = new Set(['mousemove', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave']);
