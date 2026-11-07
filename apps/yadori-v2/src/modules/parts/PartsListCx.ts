import { createComputed, createState } from 'feature-state';
import type { TCore } from '@/environment/core';
import { parseMoneyInput, parseNumberInput } from '@/modules/inspector/format';
import { addFromCatalogCommands, type ProjectCx } from '@/modules/project';
import type { ShellCx } from '@/modules/shell';
import { buildPartRows, buildViewRows, EMPTY_FILTER, freeKey, STATUS_ORDER, typedPartDefinition, usualCurrency, type TGroupBy, type TPartColumn, type TPartFilter, type TPartRow, type TPartSort, type TViewRow } from './parts-model';

export const EDITABLE_COLUMNS: TPartColumn[] = ['name', 'status', 'quantity', 'each', 'total'];

export interface TCursor {
	key: string;
	column: TPartColumn;
}

export interface TEditing {
	partId: string;
	column: TPartColumn;
	/** What started the edit: the typed character replaces the value, and null keeps the value to change it */
	seed: string | null;
}

/** One key press, free of the DOM, so the whole keyboard can be tested */
export interface TKeyPress {
	key: string;
	code: string;
	shiftKey: boolean;
	metaKey: boolean;
	ctrlKey: boolean;
	altKey: boolean;
}

const PREFERENCES_KEY = 'yadori.parts-list';

interface TPreferences {
	group: TGroupBy;
	sort: TPartSort | null;
}

function readPreferences(): TPreferences {
	const fallback: TPreferences = { group: 'category', sort: null };
	try {
		const text = globalThis.localStorage?.getItem(PREFERENCES_KEY);
		return text != null ? { ...fallback, ...(JSON.parse(text) as Partial<TPreferences>) } : fallback;
	} catch {
		// Private windows can refuse storage, and a stale value isn't worth a failure. The default view is fine.
		return fallback;
	}
}

/**
 * Owns the parts list table: how it is grouped, sorted and filtered, where the cursor is, what is selected and what is
 * being edited. It outlives the view, so coming back from a canvas finds the table as it was left. Edits run as named
 * commands, one Undo step each.
 */
/** Letters typed closer together than this spell one search */
const TYPE_AHEAD_MS = 900;

export class PartsListCx {
	readonly $group: ReturnType<typeof createState<TGroupBy>>;
	readonly $sort: ReturnType<typeof createState<TPartSort | null>>;
	readonly $filter = createState<TPartFilter>(EMPTY_FILTER);
	readonly $collapsed = createState<ReadonlySet<string>>(new Set());
	readonly $addingIn = createState<string | null>(null);

	readonly $cursor = createState<TCursor | null>(null);
	readonly $selected = createState<ReadonlySet<string>>(new Set());
	readonly $editing = createState<TEditing | null>(null);
	/** A short line shown under the table after something needs saying, such as a quantity that can't go lower */
	readonly $hint = createState<string | null>(null);
	/** Set when the add field should take focus */
	readonly $wantsAddFocus = createState(0);
	/** Set when the filter field should take focus */
	readonly $wantsFilterFocus = createState(0);
	readonly $wantsGroupMenu = createState(0);
	readonly $wantsSortMenu = createState(0);
	/** What the table has to say for now. It stands beside Group, Filter and Sort, so it's never over a row. */
	readonly $line = createState<string | null>(null);

	readonly $rows;
	readonly $view;

	private anchorKey: string | null = null;
	private shouldFocusAddOnOpen = false;

	constructor(
		private readonly project: ProjectCx,
		private readonly shell: ShellCx
	) {
		const preferences = readPreferences();
		this.$group = createState<TGroupBy>(preferences.group);
		this.$sort = createState<TPartSort | null>(preferences.sort);
		this.$rows = createComputed([project.$document, project.$analysis], ([document, analysis]) => buildPartRows(document, analysis));
		this.$view = createComputed([this.$rows, project.$document, this.$group, this.$sort, this.$filter, this.$collapsed, this.$addingIn], ([rows, document, group, sort, filter, collapsed, addingIn]) =>
			buildViewRows(rows, document, { group, sort, filter, collapsed, addingIn })
		);
	}

	// MARK: - View

	focusAddWhenTableOpens(): void {
		this.shouldFocusAddOnOpen = true;
	}

	/** For the table as it opens. Clears after the commit, as development runs a mount effect twice in one go. */
	takeFocusAddOnOpen(): boolean {
		const should = this.shouldFocusAddOnOpen;
		queueMicrotask(() => {
			this.shouldFocusAddOnOpen = false;
		});
		return should;
	}

	/** Puts the name field under a group, and sends the cursor there */
	addInGroup(key: string): void {
		this.$addingIn.set(key);
		this.$wantsAddFocus.set(this.$wantsAddFocus.value + 1);
	}

	setGroup(group: TGroupBy): void {
		this.$group.set(group);
		this.$addingIn.set(null);
		this.storePreferences();
	}

	setSort(sort: TPartSort | null): void {
		this.$sort.set(sort);
		this.storePreferences();
	}

	/** A click on a column head: ascending, descending, then back to name order */
	cycleSort(column: TPartColumn): void {
		const sort = this.$sort.value;
		if (sort?.column !== column) {
			this.setSort({ column, isDescending: false });
		} else if (!sort.isDescending) {
			this.setSort({ column, isDescending: true });
		} else {
			this.setSort(null);
		}
	}

	setFilter(patch: Partial<TPartFilter>): void {
		this.$filter.set({ ...this.$filter.value, ...patch });
	}

	clearFilter(): void {
		this.$filter.set(EMPTY_FILTER);
	}

	toggleCollapsed(key: string): void {
		const next = new Set(this.$collapsed.value);
		if (next.has(key)) {
			next.delete(key);
		} else {
			next.add(key);
		}
		this.$collapsed.set(next);
	}

	private storePreferences(): void {
		try {
			globalThis.localStorage?.setItem(PREFERENCES_KEY, JSON.stringify({ group: this.$group.value, sort: this.$sort.value }));
		} catch {
			// Storage is a convenience here. Without it, the table starts from the default view next time.
		}
	}

	// MARK: - Cursor and selection

	setCursor(cursor: TCursor | null): void {
		this.$cursor.set(cursor);
		this.$hint.set(null);
		const part = cursor != null ? this.partOfKey(cursor.key) : null;
		// An open peek follows the cursor, as in Linear
		if (part != null && this.shell.$rightPanel.value?.kind === 'peek') {
			this.shell.openRight({ kind: 'peek', partId: part });
		}
	}

	/** The cursor's row, or the first one when nothing has moved it or its row is gone */
	private cursorIndex(view: TViewRow[]): number {
		const key = this.$cursor.value?.key;
		const index = key != null ? view.findIndex((row) => row.key === key) : -1;
		return index;
	}

	private ensureCursor(view: TViewRow[]): TCursor | null {
		const cursor = this.$cursor.value;
		if (cursor != null && view.some((row) => row.key === cursor.key)) {
			return cursor;
		}
		const first = view.find((row) => row.type === 'part') ?? view[0];
		return first != null ? { key: first.key, column: cursor?.column ?? 'name' } : null;
	}

	/**
	 * Moves over what can be worked on. An open group's head holds no value and would only swallow what's typed, so the cursor passes
	 * it. A folded head stays a stop, as it's the one way into what's folded.
	 */
	private moveRow(delta: number, shouldExtend: boolean): void {
		const view = this.$view.value;
		const cursor = this.ensureCursor(view);
		if (cursor == null) {
			return;
		}
		const index = this.cursorIndex(view);
		const stops = view.flatMap((row, at) => (row.type !== 'group' || row.group.isCollapsed ? [at] : []));
		const at = stops.filter((stop) => stop <= index).length - 1;
		// From a head that isn't a stop, a step up is from the first one below it
		const from = delta < 0 && stops[at] !== index ? at + 1 : at;
		const next = view[stops[Math.max(0, Math.min(stops.length - 1, from + delta))] ?? -1];
		if (next == null) {
			return;
		}
		if (shouldExtend) {
			this.anchorKey ??= cursor.key;
			this.setCursor({ key: next.key, column: cursor.column });
			this.selectRange(this.anchorKey, next.key);
			return;
		}
		this.anchorKey = next.key;
		this.setCursor({ key: next.key, column: cursor.column });
	}

	private moveColumn(delta: number, columns: TPartColumn[], shouldWrap: boolean): void {
		const view = this.$view.value;
		const cursor = this.ensureCursor(view);
		if (cursor == null) {
			return;
		}
		const available = columns.filter((column) => EDITABLE_COLUMNS.includes(column));
		const index = available.indexOf(cursor.column);
		const nextIndex = index + delta;
		if (nextIndex >= 0 && nextIndex < available.length) {
			const column = available[nextIndex];
			if (column != null) {
				this.setCursor({ key: cursor.key, column });
			}
			return;
		}
		if (!shouldWrap) {
			return;
		}
		const rowIndex = this.cursorIndex(view);
		const parts = view.slice(delta > 0 ? rowIndex + 1 : 0, delta > 0 ? undefined : Math.max(rowIndex, 0)).filter((row) => row.type === 'part');
		const row = delta > 0 ? parts[0] : parts[parts.length - 1];
		const column = delta > 0 ? available[0] : available[available.length - 1];
		if (row != null && column != null) {
			this.setCursor({ key: row.key, column });
		}
	}

	private selectRange(fromKey: string, toKey: string): void {
		const view = this.$view.value;
		const from = view.findIndex((row) => row.key === fromKey);
		const to = view.findIndex((row) => row.key === toKey);
		if (from < 0 || to < 0) {
			return;
		}
		const [start, end] = from <= to ? [from, to] : [to, from];
		const selected = new Set<string>();
		for (const row of view.slice(start, end + 1)) {
			if (row.type === 'part') {
				selected.add(row.row.id);
			}
		}
		this.$selected.set(selected);
	}

	/** A click on a row with Cmd or Shift, or a plain one */
	clickRow(key: string, column: TPartColumn, modifiers: { shiftKey: boolean; metaKey: boolean }): void {
		const part = this.partOfKey(key);
		if (modifiers.shiftKey) {
			this.anchorKey ??= this.$cursor.value?.key ?? key;
			this.selectRange(this.anchorKey, key);
			this.setCursor({ key, column });
			return;
		}
		this.anchorKey = key;
		if (modifiers.metaKey) {
			if (part != null) {
				this.toggleSelected(part);
			}
			this.setCursor({ key, column });
			return;
		}
		this.$selected.set(new Set());
		this.setCursor({ key, column });
	}

	toggleSelected(partId: string): void {
		const next = new Set(this.$selected.value);
		if (next.has(partId)) {
			next.delete(partId);
		} else {
			next.add(partId);
		}
		this.$selected.set(next);
	}

	clearSelection(): void {
		this.$selected.set(new Set());
	}

	/** What an action applies to: the selection when the cursor's row is in it or there's a selection, or the cursor's row */
	targets(): string[] {
		const selected = this.$selected.value;
		if (selected.size > 0) {
			return [...selected];
		}
		const part = this.$cursor.value != null ? this.partOfKey(this.$cursor.value.key) : null;
		return part != null ? [part] : [];
	}

	private partOfKey(key: string): string | null {
		return key.startsWith('part:') ? key.slice('part:'.length) : null;
	}

	private cursorRow(): TPartRow | null {
		const cursor = this.$cursor.value;
		if (cursor == null) {
			return null;
		}
		const row = this.$view.value.find((candidate) => candidate.key === cursor.key);
		return row?.type === 'part' ? row.row : null;
	}

	// MARK: - Keyboard

	/** Returns true when the key did something, so the table can stop it going further */
	key(press: TKeyPress, columns: TPartColumn[]): boolean {
		const view = this.$view.value;
		const hasCommand = press.metaKey || press.ctrlKey;

		if (hasCommand && press.key.toLowerCase() === 'z') {
			if (press.shiftKey) {
				this.project.redo();
			} else {
				this.project.undo();
			}
			return true;
		}
		if (hasCommand && press.key.toLowerCase() === 'a') {
			this.$selected.set(new Set(view.flatMap((row) => (row.type === 'part' ? [row.row.id] : []))));
			return true;
		}
		if (hasCommand && press.key.toLowerCase() === 'f') {
			this.$wantsFilterFocus.set(this.$wantsFilterFocus.value + 1);
			return true;
		}
		if (press.key === '/' && !hasCommand) {
			this.$wantsFilterFocus.set(this.$wantsFilterFocus.value + 1);
			return true;
		}
		if (press.altKey && !hasCommand && press.code === 'KeyG') {
			this.$wantsGroupMenu.set(this.$wantsGroupMenu.value + 1);
			return true;
		}
		if (press.altKey && !hasCommand && press.code === 'KeyS') {
			this.$wantsSortMenu.set(this.$wantsSortMenu.value + 1);
			return true;
		}
		// The shortcuts are the window's to show
		if (press.key === '?' && !hasCommand) {
			return false;
		}

		// A status from any cell, with the selection if there is one
		if (press.altKey && !hasCommand) {
			const statusIndex = ['Digit1', 'Digit2', 'Digit3'].indexOf(press.code);
			const status = STATUS_ORDER[statusIndex];
			if (status != null) {
				this.setStatus(status);
				return true;
			}
		}

		switch (press.key) {
			case 'ArrowDown':
				this.moveRow(hasCommand ? view.length : 1, press.shiftKey);
				return true;
			case 'ArrowUp':
				this.moveRow(hasCommand ? -view.length : -1, press.shiftKey);
				return true;
			case 'ArrowLeft':
				return this.arrowSideways(-1, columns);
			case 'ArrowRight':
				return this.arrowSideways(1, columns);
			case 'Home':
				this.moveRow(-view.length, press.shiftKey);
				return true;
			case 'End':
				this.moveRow(view.length, press.shiftKey);
				return true;
			case 'PageDown':
				this.moveRow(12, press.shiftKey);
				return true;
			case 'PageUp':
				this.moveRow(-12, press.shiftKey);
				return true;
			case 'Tab':
				this.moveColumn(press.shiftKey ? -1 : 1, columns, true);
				return true;
			case 'Enter':
				return this.enter();
			case 'Escape':
				return this.escape();
			case 'F2':
				return this.startEdit(null);
			case ' ':
				return this.space();
			case 'Backspace':
			case 'Delete':
				return this.removeTargets();
			case '+':
				this.$wantsAddFocus.set(this.$wantsAddFocus.value + 1);
				return true;
			default:
		}

		// Typing edits the cell under the cursor
		if (!hasCommand && !press.altKey && press.key.length === 1) {
			return this.type(press.key);
		}
		return false;
	}

	private arrowSideways(delta: number, columns: TPartColumn[]): boolean {
		const view = this.$view.value;
		const cursor = this.ensureCursor(view);
		const row = view.find((candidate) => candidate.key === cursor?.key);
		// On a group head, left and right fold it, as in a Finder list
		if (row?.type === 'group') {
			if (delta < 0 !== row.group.isCollapsed) {
				this.toggleCollapsed(row.group.key);
			}
			return true;
		}
		// Past the first cell it folds the group it's in, and the cursor waits on the head
		if (delta < 0 && cursor?.column === 'name') {
			const head = view.slice(0, view.findIndex((candidate) => candidate.key === cursor.key)).filter((candidate) => candidate.type === 'group').at(-1);
			if (head?.type === 'group') {
				this.toggleCollapsed(head.group.key);
				this.setCursor({ key: head.key, column: 'name' });
			}
			return true;
		}
		this.moveColumn(delta, columns, false);
		return true;
	}

	private enter(): boolean {
		const view = this.$view.value;
		const cursor = this.ensureCursor(view);
		if (cursor == null) {
			return false;
		}
		if (this.$cursor.value == null) {
			this.setCursor(cursor);
		}
		const row = view.find((candidate) => candidate.key === cursor.key);
		if (row == null) {
			return false;
		}
		switch (row.type) {
			case 'group':
				this.toggleCollapsed(row.group.key);
				return true;
			case 'part':
				this.shell.openRight({ kind: 'peek', partId: row.row.id });
				return true;
			case 'add':
				this.$wantsAddFocus.set(this.$wantsAddFocus.value + 1);
				return true;
		}
	}

	private escape(): boolean {
		if (this.$selected.value.size > 0) {
			this.clearSelection();
			return true;
		}
		if (this.shell.$rightPanel.value?.kind === 'peek') {
			this.shell.closeRight();
			return true;
		}
		if (this.$cursor.value != null) {
			this.setCursor(null);
			return true;
		}
		return false;
	}

	private space(): boolean {
		const view = this.$view.value;
		const cursor = this.ensureCursor(view);
		const row = view.find((candidate) => candidate.key === cursor?.key);
		if (row?.type === 'group') {
			this.toggleCollapsed(row.group.key);
			return true;
		}
		if (row?.type !== 'part' || cursor == null) {
			return false;
		}
		this.setCursor(cursor);
		if (cursor.column === 'status') {
			this.$editing.set({ partId: row.row.id, column: 'status', seed: null });
			return true;
		}
		this.toggleSelected(row.row.id);
		return true;
	}

	private typeAhead = { text: '', at: 0 };

	private type(character: string): boolean {
		const view = this.$view.value;
		const cursor = this.ensureCursor(view);
		const row = view.find((candidate) => candidate.key === cursor?.key);
		if (row?.type === 'add') {
			this.$wantsAddFocus.set(this.$wantsAddFocus.value + 1);
			return false;
		}
		if (row?.type === 'group' && cursor != null) {
			if (/\p{L}/u.test(character)) {
				return this.typeOnName(character, cursor.key);
			}
			this.$hint.set('This group is folded. Right opens it.');
			return true;
		}
		if (row?.type !== 'part' || cursor == null) {
			return false;
		}
		this.setCursor(cursor);
		if (cursor.column === 'status') {
			const statusByKey: Record<string, TCore.PurchaseStatus> = { '1': 'needed', '2': 'ordered', '3': 'bought', n: 'needed', o: 'ordered', b: 'bought' };
			const status = statusByKey[character.toLowerCase()];
			if (status != null) {
				this.setStatus(status);
				return true;
			}
			this.$hint.set('1 Needed, 2 Ordered, 3 Bought');
			return true;
		}
		// A value is a number, so a letter on one finds a part, as it does on a name, and the cursor keeps to its column
		if (cursor.column === 'name' || /\p{L}/u.test(character) || this.isFinding()) {
			return this.typeOnName(character, cursor.key);
		}
		return this.startEdit(character);
	}

	private isFinding(): boolean {
		return Date.now() - this.typeAhead.at < TYPE_AHEAD_MS && this.typeAhead.text !== '';
	}

	/**
	 * A part's name is never replaced by a key landing on it. Letters jump to the part that starts with them, and
	 * a digit is most likely a quantity, so it goes there. F2 or a double click renames.
	 */
	private typeOnName(character: string, rowKey: string): boolean {
		const now = Date.now();
		const isContinuing = this.isFinding();
		if (!isContinuing && /\d/.test(character)) {
			this.setCursor({ key: rowKey, column: 'quantity' });
			return this.startEdit(character);
		}
		const text = `${isContinuing ? this.typeAhead.text : ''}${character.toLowerCase()}`;
		this.typeAhead = { text, at: now };
		const match = this.$view.value.find((row) => row.type === 'part' && row.row.name.toLowerCase().startsWith(text));
		if (match != null) {
			const column = this.$cursor.value?.column;
			this.setCursor({ key: match.key, column: column != null && this.partOfKey(rowKey) != null ? column : 'name' });
		}
		this.$hint.set(match != null ? null : `No part starts with “${text}”. F2 or a double click renames.`);
		return true;
	}

	/** Opens the cell under the cursor for editing */
	startEdit(seed: string | null): boolean {
		const view = this.$view.value;
		const cursor = this.ensureCursor(view);
		const row = view.find((candidate) => candidate.key === cursor?.key);
		if (row?.type !== 'part' || cursor == null) {
			return false;
		}
		if (cursor.column === 'total' && row.row.status !== 'bought' && row.row.pricePaid == null) {
			this.$hint.set('The total comes from quantity and price. Once it is bought, you can type what you paid here.');
			return true;
		}
		if (cursor.column === 'placed') {
			return false;
		}
		this.setCursor(cursor);
		this.$editing.set({ partId: row.row.id, column: cursor.column, seed });
		return true;
	}

	cancelEdit(): void {
		this.$editing.set(null);
	}

	/**
	 * Commits what was typed and moves: Tab goes sideways, Enter goes down, as in a spreadsheet. A value that can't be read
	 * keeps the cell open and says why.
	 */
	commitEdit(text: string, move: 'tab' | 'shift-tab' | 'enter' | 'none', columns: TPartColumn[]): boolean {
		const editing = this.$editing.value;
		if (editing == null) {
			return true;
		}
		const isOk = this.applyEdit(editing.partId, editing.column, text);
		if (!isOk) {
			return false;
		}
		this.$editing.set(null);
		if (move === 'tab' || move === 'shift-tab') {
			this.moveColumn(move === 'tab' ? 1 : -1, columns, true);
		} else if (move === 'enter') {
			this.moveToNextPart();
		}
		return true;
	}

	private moveToNextPart(): void {
		const view = this.$view.value;
		const index = this.cursorIndex(view);
		const next = view.slice(index + 1).find((row) => row.type === 'part');
		if (next != null && this.$cursor.value != null) {
			this.anchorKey = next.key;
			this.setCursor({ key: next.key, column: this.$cursor.value.column });
		}
	}

	/** Applies typed text to one value of a line. False when it can't be read, and `$hint` says why. */
	applyEdit(partId: string, column: TPartColumn, text: string): boolean {
		const row = this.$rows.value.find((candidate) => candidate.id === partId);
		if (row == null) {
			return true;
		}
		switch (column) {
			case 'name':
				return this.rename(row, text);
			case 'quantity':
				return this.setQuantity(row, text);
			case 'each':
				return this.setEach(row, text);
			case 'total':
				return this.setPaid(row, text);
			case 'status':
			case 'placed':
				return true;
		}
	}

	// MARK: - Edits

	/** Sets the status of what's selected, or of the cursor's row. Many rows make one Undo step. */
	setStatus(status: TCore.PurchaseStatus): void {
		const commands = this.targets().map((id) => ({ name: 'part.setPurchaseStatus', input: { id, status } }));
		if (commands.length > 0) {
			this.project.runAll(commands);
		}
		this.$editing.set(null);
	}

	private rename(row: TPartRow, text: string): boolean {
		const name = text.trim();
		if (name === '') {
			this.$hint.set('A part needs a name.');
			return false;
		}
		if (name !== row.name) {
			this.project.run('part.edit', { id: row.id, name });
		}
		return true;
	}

	private setQuantity(row: TPartRow, text: string): boolean {
		const quantity = parseNumberInput(text);
		if (quantity == null) {
			this.$hint.set('Type a number, such as 4.');
			return false;
		}
		if (row.unit === 'piece' && !Number.isInteger(quantity)) {
			this.$hint.set('This part is counted in whole pieces.');
			return false;
		}
		const extraQuantity = Math.max(0, quantity - row.baseQuantity);
		if (quantity < row.baseQuantity) {
			this.$hint.set(`${String(row.baseQuantity)} are in use on the canvas, so the quantity stays at ${String(row.baseQuantity)}.`);
		}
		if (extraQuantity !== row.part.extraQuantity) {
			this.project.run('part.setExtraQuantity', { id: row.id, extraQuantity });
		}
		return true;
	}

	private setEach(row: TPartRow, text: string): boolean {
		const trimmed = text.trim();
		const current = row.definition.price;
		if (trimmed === '') {
			if (current != null) {
				this.project.run('part.edit', { id: row.id, price: null });
			}
			return true;
		}
		const parsed = parseMoneyInput(trimmed);
		if (parsed == null) {
			this.$hint.set('Type a price, such as 12.50 or $12.50.');
			return false;
		}
		const currency = parsed.currency ?? current?.currency ?? usualCurrency(this.$rows.value);
		if (current?.amount !== parsed.amount || current.currency !== currency) {
			this.project.run('part.edit', { id: row.id, price: { amount: parsed.amount, currency, date: current?.date ?? null, link: current?.link ?? null } });
		}
		return true;
	}

	private setPaid(row: TPartRow, text: string): boolean {
		const trimmed = text.trim();
		if (trimmed === '') {
			if (row.pricePaid != null) {
				this.project.run('part.setPricePaid', { id: row.id, pricePaid: null });
			}
			return true;
		}
		const parsed = parseMoneyInput(trimmed);
		if (parsed == null) {
			this.$hint.set('Type what you paid in all for this line, such as 120.');
			return false;
		}
		const currency = parsed.currency ?? row.pricePaid?.currency ?? row.unitPrice?.currency ?? usualCurrency(this.$rows.value);
		this.project.run('part.setPricePaid', { id: row.id, pricePaid: { amount: parsed.amount, currency } });
		return true;
	}

	/** Adds a typed name to the list, not placed. The group gives its status and category. */
	addTyped(name: string, status: TCore.PurchaseStatus, category: string | null): string | null {
		const trimmed = name.trim();
		if (trimmed === '') {
			return null;
		}
		const id = freeKey(this.project.$document.value.parts, trimmed);
		const commands = [{ name: 'part.add', input: { id, definition: typedPartDefinition(id, trimmed, category), extraQuantity: 1 } }, ...(status !== 'needed' ? [{ name: 'part.setPurchaseStatus', input: { id, status } }] : [])];
		const [isAddOk] = this.project.runAll(commands);
		if (!isAddOk) {
			return null;
		}
		this.setCursor({ key: `part:${id}`, column: this.$cursor.value?.column ?? 'name' });
		return id;
	}

	/** Adds a catalog part to the list, not placed. On the list already, it asks for one more. */
	addCatalogPart(pack: TCore.Pack, definition: TCore.PartDefinition): string | null {
		const { partId, commands } = addFromCatalogCommands(this.project.$document.value, pack, definition);
		const [isAddOk] = this.project.runAll(commands);
		if (!isAddOk) {
			return null;
		}
		this.setCursor({ key: `part:${partId}`, column: this.$cursor.value?.column ?? 'name' });
		return partId;
	}

	/** Removes what's selected, or the cursor's row. What's still on a canvas stays, and the hint says why. */
	removeTargets(): boolean {
		const targets = this.targets();
		if (!targets.length) {
			return false;
		}
		const rows = this.$rows.value;
		const removable = targets.filter((id) => {
			const row = rows.find((candidate) => candidate.id === id);
			return row != null && row.placed === 0 && row.runCount === 0;
		});
		if (!removable.length) {
			this.$hint.set(targets.length === 1 ? 'This part is on a canvas. Delete it there first.' : 'These parts are on a canvas. Delete them there first.');
			return true;
		}
		// Keep the cursor near where it was, on the row after the last one removed
		const view = this.$view.value;
		const lastIndex = Math.max(...removable.map((id) => view.findIndex((row) => row.key === `part:${id}`)));
		const next = view.slice(lastIndex + 1).find((row) => row.type === 'part');
		this.project.runAll(removable.map((id) => ({ name: 'part.remove', input: { id } })));
		this.clearSelection();
		if (next != null) {
			this.setCursor({ key: next.key, column: this.$cursor.value?.column ?? 'name' });
		}
		if (removable.length < targets.length) {
			this.$hint.set(`Removed ${String(removable.length)}. ${String(targets.length - removable.length)} stayed, because they're on a canvas.`);
		}
		return true;
	}
}
