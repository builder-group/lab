import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	BoldIcon,
	CodeIcon,
	ItalicIcon,
	LinkIcon,
	MenuShortcut,
	PopoverItem,
	PopoverLabel,
	PopupSurface,
	RemoveFormattingIcon,
	StrikethroughIcon,
	Toolbar,
	ToolbarButton,
	ToolbarMenuButton,
	ToolbarSeparator,
	TooltipSide,
	UnderlineIcon
} from '@/components';
import { cn, keysLabel, wholeRowsHeight } from '@/lib';
import { LAST_COLOR_KEYS, MARK_KEYS } from '../ops/marks';
import type { TLinkPickerProps } from './chrome-host';
import {
	COLOR_ROWS,
	COLOR_SECTIONS,
	ColorSwatch,
	isCurrentColor,
	useLastColorRow,
	type TColorRow
} from './ColorSwatch';
import { POPOVER_EDGE } from './placement';
import {
	LINK_KEYS,
	type SelectionToolbarCx,
	type TSelectionToolbar,
	type TToolbarMark
} from './SelectionToolbarCx';

/**
 * Notion's toolbar over selected text, the library's `Toolbar` at the regular size a block's toolbar has, since it is
 * a toolbar in content like theirs and every control in a page is AppKit's regular: Turn into, then bold, italic, underline,
 * strikethrough and code, a link, clear formatting, and Color with the color picked last and Notion's text colors and
 * backgrounds. It sits above the selection, over the page's top bar near it as a Mac's popover may, or below it when
 * the window has no room above. The link button and ⌘K show the link field in its place, which links a web address or
 * a page.
 */
export const SelectionToolbar: React.FC<TSelectionToolbarProps> = (props) => {
	const { toolbar, LinkPicker } = props;
	const state = useFeatureState(toolbar.$toolbar);
	const isLinkOpen = useFeatureState(toolbar.$isLinkOpen);
	if (state == null) {
		return null;
	}
	return (
		<ToolbarPopup
			key={state.key}
			toolbar={toolbar}
			state={state}
			isLinkOpen={isLinkOpen}
			LinkPicker={LinkPicker}
		/>
	);
};

interface TSelectionToolbarProps {
	toolbar: SelectionToolbarCx;
	LinkPicker: React.FC<TLinkPickerProps>;
}

const ToolbarPopup: React.FC<{
	toolbar: SelectionToolbarCx;
	state: TSelectionToolbar;
	isLinkOpen: boolean;
	LinkPicker: React.FC<TLinkPickerProps>;
}> = (props) => {
	const { toolbar, state, isLinkOpen, LinkPicker } = props;
	const [open, setOpen] = React.useState<'turn' | 'color' | null>(null);
	const ref = React.useRef<HTMLDivElement>(null);
	const [place, setPlace] = React.useState<{ top: number; left: number } | null>(null);
	// Below the text, its tooltips open under it; above, over it, so none covers the selected text
	const [isBelow, setIsBelow] = React.useState(false);

	// Above the selection, or below it without room above in the window or once its line is scrolled out of the content
	// area, which sideways holds it. The link field goes below, as Notion's does, and above only without room below.
	// Below means under the selected line of text, past its last wrapped line, so it never covers the text being
	// formatted; under the selection itself only when that leaves the window.
	React.useLayoutEffect(() => {
		const element = ref.current;
		if (element == null) {
			return;
		}
		const { line, bounds } = state;
		const height = element.offsetHeight;
		const width = element.offsetWidth;
		const above = line.top - GAP - height;
		const underText = state.textBottom + GAP;
		const below = underText + height <= bounds.bottom ? underText : line.bottom + GAP;
		const isCutAbove = above < POPOVER_EDGE || line.bottom <= bounds.top;
		const isBelow = isLinkOpen ? below + height <= window.innerHeight || isCutAbove : isCutAbove;
		setIsBelow(isBelow);
		setPlace({
			top: isBelow ? below : above,
			left: Math.max(bounds.left, Math.min(line.left, bounds.right - width))
		});
	}, [state, isLinkOpen]);

	const toggle = (next: 'turn' | 'color'): void => setOpen(open === next ? null : next);
	const lastColor = useLastColorRow();
	const pickColor = (row: TColorRow): void => {
		toolbar.setColor(row.key, row.color);
		setOpen(null);
	};
	const colorRow = COLOR_ROWS.find(
		(row) => row.color !== 'default' && isCurrentColor(row, state.color)
	);

	// The link field takes the toolbar's place as a popup of its own, a field over a list of pages, as Notion's
	const Surface = isLinkOpen ? PopupSurface : Toolbar;
	return (
		<Surface
			ref={ref}
			placement="fixed"
			layer="overlay"
			role={isLinkOpen ? 'dialog' : 'toolbar'}
			aria-label={isLinkOpen ? 'Link' : 'Format text'}
			data-selection-toolbar=""
			data-block-chrome=""
			// Unseen until placed, which happens before the first paint. Not `visibility: hidden`, which nothing inside
			// can take focus under: ⌘K before the toolbar showed mounts it with the link field, which focuses as it mounts.
			style={place ?? { top: state.line.top, left: state.line.left, opacity: 0 }}
			// Keeps the editor's focus and selection; only the link field takes focus
			onMouseDown={(event) => {
				if (!(event.target instanceof HTMLInputElement)) {
					event.preventDefault();
				}
			}}
			// Its icons in the text's ink at rest, as Notion's and Pages' format bars draw them, so none reads as disabled
			// beside Turn into's label
			className={
				isLinkOpen
					? 'flex max-h-80 w-(--w-menu-xl) flex-col'
					: '[--intent-text:var(--base-content)]'
			}
		>
			{isLinkOpen ? (
				<LinkPicker
					current={state.link}
					title={state.link !== '' ? state.text : null}
					onPickUrl={(url, title) => toolbar.setLink(url, title)}
					onPickPage={(value, title) => toolbar.linkPage(value, title)}
					onRemove={state.link !== '' ? () => toolbar.removeLink() : null}
					onClose={() => toolbar.closeLink()}
				/>
			) : (
				<TooltipSide side={isBelow ? 'bottom' : 'top'}>
					<ToolbarMenuButton
						aria-label="Turn into"
						aria-expanded={open === 'turn'}
						data-popup-open={open === 'turn' ? '' : undefined}
						onClick={() => toggle('turn')}
					>
						{state.block?.label ?? 'Text'}
					</ToolbarMenuButton>
					<ToolbarSeparator />
					{MARK_BUTTONS.map((button) => (
						<ToolbarButton
							key={button.mark}
							label={button.label}
							shortcut={button.shortcut}
							aria-pressed={state.marks[button.mark]}
							isCurrent={state.marks[button.mark]}
							onClick={() => toolbar.toggleMark(button.mark)}
						>
							<button.icon />
						</ToolbarButton>
					))}
					<ToolbarButton
						label={state.link !== '' ? 'Edit link' : 'Link'}
						shortcut={keysLabel(LINK_KEYS)}
						isCurrent={state.link !== ''}
						onClick={() => toolbar.openLink()}
					>
						<LinkIcon />
					</ToolbarButton>
					<ToolbarButton label="Clear formatting" onClick={() => toolbar.clearFormatting()}>
						<RemoveFormattingIcon />
					</ToolbarButton>
					<ToolbarSeparator />
					<ToolbarMenuButton
						aria-label="Color"
						aria-expanded={open === 'color'}
						data-popup-open={open === 'color' ? '' : undefined}
						onClick={() => toggle('color')}
					>
						{colorRow != null ? <ColorSwatch row={colorRow} /> : <ColorSwatch row={DEFAULT_ROW} />}
					</ToolbarMenuButton>
				</TooltipSide>
			)}
			{open === 'turn' ? (
				<Dropdown label="Turn into">
					{state.targets.map((spec) => (
						<PopoverItem
							key={spec.id}
							role="option"
							aria-selected={spec.id === state.block?.id}
							aria-label={spec.label}
							onClick={() => toolbar.turnInto(spec)}
							isChecked={spec.id === state.block?.id}
							className="pr-7"
						>
							<spec.icon />
							<span className="min-w-0 flex-1 truncate">{spec.label}</span>
						</PopoverItem>
					))}
				</Dropdown>
			) : null}
			{open === 'color' ? (
				<Dropdown label="Color" isEnd>
					{lastColor != null ? (
						<>
							<PopoverLabel>Last used</PopoverLabel>
							<ColorOption
								row={lastColor}
								name={`Last used: ${lastColor.label}`}
								shortcut={keysLabel(LAST_COLOR_KEYS)}
								isCurrent={false}
								onPick={pickColor}
							/>
						</>
					) : null}
					{COLOR_ROWS.map((row, index) => (
						<React.Fragment key={`${row.key}-${row.color}`}>
							{COLOR_ROWS[index - 1]?.key !== row.key ? (
								<PopoverLabel>{COLOR_SECTIONS[row.key]}</PopoverLabel>
							) : null}
							<ColorOption
								row={row}
								isCurrent={isCurrentColor(row, state.color)}
								onPick={pickColor}
							/>
						</React.Fragment>
					))}
				</Dropdown>
			) : null}
		</Surface>
	);
};

/** A row of the toolbar's Color list */
const ColorOption: React.FC<{
	row: TColorRow;
	/** Its accessible name when it differs from the label, as Last used's */
	name?: string;
	shortcut?: string;
	isCurrent: boolean;
	onPick: (row: TColorRow) => void;
}> = (props) => {
	const { row, name, shortcut, isCurrent, onPick } = props;
	return (
		<PopoverItem
			role="option"
			aria-selected={isCurrent}
			aria-label={name ?? row.label}
			onClick={() => onPick(row)}
			isChecked={isCurrent}
			className="pr-7"
		>
			<ColorSwatch row={row} />
			<span className="min-w-0 flex-1 truncate">{row.label}</span>
			{shortcut != null ? <MenuShortcut>{shortcut}</MenuShortcut> : null}
		</PopoverItem>
	);
};

/**
 * A list under the toolbar, such as Turn into's blocks, or over it where the window has no room below for the whole
 * list and more room above, as a menu flips. It shows whole where the window has room for it; where it hasn't, it
 * ends after its last whole row and scrolls, so no row shows cut in half.
 */
const Dropdown: React.FC<{ label: string; isEnd?: boolean; children: React.ReactNode }> = (
	props
) => {
	const { label, isEnd = false, children } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const [place, setPlace] = React.useState<{ isAbove: boolean; maxHeight?: number }>({
		isAbove: false
	});
	React.useLayoutEffect(() => {
		const toolbar = ref.current?.parentElement?.getBoundingClientRect();
		const list = ref.current;
		if (toolbar == null || list == null) {
			return;
		}
		const below = window.innerHeight - toolbar.bottom - GAP_LIST - EDGE;
		const above = toolbar.top - GAP_LIST - EDGE;
		const isAbove = list.scrollHeight > below && above > below;
		setPlace({ isAbove, maxHeight: wholeRowsHeight(list, isAbove ? above : below) });
	}, []);
	return (
		<PopupSurface
			ref={ref}
			role="listbox"
			aria-label={label}
			origin={place.isAbove ? 'bottom' : 'top'}
			style={{ maxHeight: place.maxHeight }}
			className={cn(
				'absolute w-(--w-menu-sm) overflow-y-auto p-(--menu-inset)',
				place.isAbove ? 'bottom-full mb-1' : 'top-full mt-1',
				isEnd ? 'right-0' : 'left-0'
			)}
		>
			{children}
		</PopupSurface>
	);
};

const GAP = 8;
// How far a dropdown keeps from the window's edges, and from the toolbar
const EDGE = 8;
const GAP_LIST = 4;
const DEFAULT_ROW = COLOR_ROWS[0] ?? { key: 'color', color: 'default', label: 'Default text' };

const MARK_ICONS: Record<TToolbarMark, typeof BoldIcon> = {
	strong: BoldIcon,
	em: ItalicIcon,
	underline: UnderlineIcon,
	strike: StrikethroughIcon,
	code: CodeIcon
};

// The marks' buttons in the order and with the keys their keymap has
const MARK_BUTTONS = MARK_KEYS.map(({ mark, label, keys }) => ({
	mark,
	label,
	shortcut: keysLabel(keys),
	icon: MARK_ICONS[mark]
}));
