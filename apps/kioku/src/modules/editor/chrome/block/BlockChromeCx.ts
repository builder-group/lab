import { Plugin } from 'prosemirror-state';
import { isComposingKey } from '@/lib';
import {
	blockAt,
	blockRange,
	containsRange,
	type TBlock,
	type TBlockRange
} from '../../ops/blocks';
import type { BlockRegistry } from '../../spec/registry';
import { OPEN_MENU_EVENT, type TOpenMenu } from '../../view/block-view';
import type { MenuCatalog } from '../catalog';
import type { TBlockChromeEnv, TBlockChromeHost } from '../chrome-host';
import type { SlashMenuCx } from '../SlashMenuCx';
import type { TAttached } from './attached';
import { BlockActions } from './BlockActions';
import { BlockDragCx } from './BlockDragCx';
import { BlockGutterCx } from './BlockGutterCx';
import { BlockHistory } from './BlockHistory';
import { BlockKeys } from './BlockKeys';
import { BlockMenuCx } from './BlockMenuCx';
import {
	BLOCK_SELECTION,
	BlockSelection,
	blockSelectionAttributes,
	blockSelectionDecorations,
	blockSelectionState
} from './BlockSelection';
import type { TBlockContext } from './context';
import { PagePressCx } from './PagePressCx';

/**
 * Notion's block chrome for one editor, put together from its parts: the blue block selection (`selection`) and
 * its steps in the editor's history, the hover gutter (`gutter`), dragging blocks and files (`drag`), presses on
 * the page around the text with the selection rectangle (`press`), the block menu (`menu`), what can be done to
 * blocks (`actions`) and the keys. This class attaches them to the editor as one plugin and to its frame, and wires
 * the gutter's buttons to the parts they reach. `BlockGutter` and `BlockMenu` draw the parts' state.
 */
export class BlockChromeCx {
	readonly selection: BlockSelection;
	readonly gutter: BlockGutterCx;
	readonly drag: BlockDragCx;
	readonly press: PagePressCx;
	readonly menu: BlockMenuCx;
	readonly actions: BlockActions;
	private readonly attached: TAttached = { view: null, frame: null };
	/** The chrome's part of the editor's history, which takes a change Rust wrote in the page as one step (`take`) */
	readonly history: BlockHistory;
	private readonly keys: BlockKeys;

	constructor(
		slashMenu: SlashMenuCx,
		readonly host: TBlockChromeHost,
		registry: BlockRegistry,
		menus: MenuCatalog,
		env: TBlockChromeEnv
	) {
		this.selection = new BlockSelection(this.attached);
		this.history = new BlockHistory(this.attached, env);
		const context: TBlockContext = {
			attached: this.attached,
			registry,
			selection: this.selection,
			history: this.history,
			host,
			env
		};
		this.menu = new BlockMenuCx(context);
		this.drag = new BlockDragCx(context, () => env.acceptsFiles());
		this.gutter = new BlockGutterCx(
			context,
			() => this.drag.$drag.get() != null || this.menu.$menu.get() != null
		);
		this.press = new PagePressCx(context, slashMenu);
		this.actions = new BlockActions(context, menus, slashMenu);
		this.keys = new BlockKeys(context, this.actions, this.menu, this.gutter);
	}

	mount(frame: HTMLElement): () => void {
		this.attached.frame = frame;
		// A block's part asks for its menu, such as a toolbar's ⋯
		const onOpenMenu = (event: Event): void => {
			const { pos, anchor, panel } = (event as CustomEvent<TOpenMenu>).detail;
			const doc = this.attached.view?.state.doc;
			const block = doc != null ? blockAt(doc, pos) : null;
			if (block != null) {
				this.menu.open(blockRange(block), anchor, { panel });
			}
		};
		frame.addEventListener(OPEN_MENU_EVENT, onOpenMenu);
		return () => {
			frame.removeEventListener(OPEN_MENU_EVENT, onOpenMenu);
			if (this.attached.frame === frame) {
				this.attached.frame = null;
			}
		};
	}

	/**
	 * Follows the pointer over the document, for the gutter and for presses that select blocks, while the page shows;
	 * a page in a tab kept hidden doesn't
	 */
	follow(): () => void {
		const unmountGutter = this.gutter.mount();
		const unmountPress = this.press.mount();
		return () => {
			unmountGutter();
			unmountPress();
		};
	}

	// MARK: - The gutter's buttons

	/** The gutter's `+`, Option-click for above */
	addBlock(isAbove: boolean): void {
		const block = this.gutter.block();
		if (block != null) {
			this.actions.addBlock(block, isAbove);
		}
	}

	/** A press on the handle drags the gutter's block, or the selected blocks holding it; a click opens their menu */
	pressHandle(event: PointerEvent, handle: HTMLElement): void {
		const block = this.gutter.block();
		if (block == null) {
			return;
		}
		const range = this.handleRange(block);
		this.drag.press(event, range, {
			start: () => this.gutter.hide(),
			click: () => this.menu.open(range, handle)
		});
	}

	/** A right-click on the handle */
	openMenuFromHandle(handle: HTMLElement): void {
		const block = this.gutter.block();
		if (block != null) {
			this.menu.open(this.handleRange(block), handle);
		}
	}

	// MARK: - The plugin

	/**
	 * The chrome's plugin: the block selection as its state, the steps of the editor's history it follows, and the
	 * keys, file drags, copies and right-clicks it takes
	 */
	plugin(): Plugin {
		return new Plugin<TBlockRange[] | null>({
			key: BLOCK_SELECTION,
			state: blockSelectionState,
			appendTransaction: (trs, previous, next) => this.history.follow(trs, previous, next),
			view: (view) => {
				this.attached.view = view;
				return {
					update: (next, previous) => {
						if (next.state.doc !== previous.doc) {
							this.gutter.follow();
						}
					},
					destroy: () => {
						if (this.attached.view === view) {
							this.attached.view = null;
							this.gutter.hide();
							this.menu.$menu.set(null);
							this.drag.endFiles();
							this.drag.stop();
							// Their steps go with the editor's history
							this.history.detach();
						}
					}
				};
			},
			props: {
				decorations: (state) => blockSelectionDecorations(state),
				attributes: (state) => blockSelectionAttributes(state),
				handleDOMEvents: {
					keydown: (view, event) => {
						// ProseMirror keeps a composition's keys from keymaps, but not from a DOM handler
						if (isComposingKey(event, view)) {
							return false;
						}
						const isHandled = this.history.holdKey(event) || this.keys.keyDown(view, event);
						if (isHandled) {
							event.preventDefault();
						}
						return isHandled;
					},
					// The editor's own drop handler puts the files where this line shows
					dragover: (view, event) => {
						this.drag.followFiles(view, event);
						return false;
					},
					dragleave: (view, event) => {
						this.drag.leaveFiles(view, event);
						return false;
					},
					drop: () => {
						this.drag.endFiles();
						return false;
					},
					copy: (_view, event) => this.actions.copySelected(event, false),
					cut: (_view, event) => this.actions.copySelected(event, true),
					// A right-click on selected blocks opens their block menu, as Notion's, keeping them selected
					contextmenu: (view, event) => {
						const selected = this.selection.selected();
						const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
						if (selected == null || at == null || at.pos < selected.from || at.pos > selected.to) {
							return false;
						}
						event.preventDefault();
						this.menu.open(selected, this.gutter.anchorOf(selected));
						return true;
					}
				}
			}
		});
	}

	// The handle's blocks: the selected run holding the block, else the block alone
	private handleRange(block: TBlock): TBlockRange {
		const own = blockRange(block);
		const selected = this.selection.selected();
		return selected != null && containsRange(selected, own) ? selected : own;
	}
}
