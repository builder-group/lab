import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { createPortal } from 'react-dom';
import {
	BoldIcon,
	CheckIcon,
	ChevronDownIcon,
	CodeIcon,
	IconButton,
	ItalicIcon,
	LinkIcon,
	RemoveFormattingIcon,
	StrikethroughIcon,
	UnderlineIcon
} from '@/components';
import {
	OVERLAY_LABEL,
	OVERLAY_ROW,
	OVERLAY_SURFACE,
	OVERLAY_TRAILING
} from '@/components/overlay';
import { cn, keysLabel } from '@/lib';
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
import {
	LINK_KEYS,
	type SelectionToolbarCx,
	type TSelectionToolbar,
	type TToolbarMark
} from './SelectionToolbarCx';

/**
 * Notion's toolbar over selected text, on the overlay surface: Turn into, then bold, italic, underline,
 * strikethrough and code, a link, clear formatting, and Color with the color picked last and Notion's text colors and
 * backgrounds. It sits above the selection, or below it when
 * there is no room above, inside the content area. The link button and ⌘K show the link field in its place, which
 * links a web address or a page.
 */
export const SelectionToolbar: React.FC<TSelectionToolbarProps> = (props) => {
	const { toolbar, LinkPicker } = props;
	const state = useFeatureState(toolbar.$toolbar);
	const isLinkOpen = useFeatureState(toolbar.$isLinkOpen);
	if (state == null) {
		return null;
	}
	return createPortal(
		<ToolbarPopup
			key={state.key}
			toolbar={toolbar}
			state={state}
			isLinkOpen={isLinkOpen}
			LinkPicker={LinkPicker}
		/>,
		document.body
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

	// Above the selection, or below it without room above, kept inside the content area sideways. The link field goes
	// below, as Notion's does, and above only without room below. Below means under the selected line of text, past
	// its last wrapped line, so it never covers the text being formatted; under the selection itself only when that
	// leaves the window.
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
		const isBelow = isLinkOpen
			? below + height <= window.innerHeight || above < bounds.top
			: above < bounds.top;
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

	return (
		<div
			ref={ref}
			role="toolbar"
			aria-label="Format text"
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
			className={cn(
				OVERLAY_SURFACE,
				'animate-popover-in fixed z-(--z-overlay-content)',
				isLinkOpen ? 'flex max-h-80 w-(--w-menu-xl) flex-col' : 'flex h-9 items-center gap-0.5 px-1'
			)}
		>
			{isLinkOpen ? (
				<LinkPicker
					current={state.link}
					onPickUrl={(url) => toolbar.setLink(url)}
					onPickPage={(value) => toolbar.linkPage(value)}
					onRemove={state.link !== '' ? () => toolbar.removeLink() : null}
					onClose={() => toolbar.closeLink()}
				/>
			) : (
				<>
					<button
						type="button"
						aria-label="Turn into"
						aria-expanded={open === 'turn'}
						data-popup-open={open === 'turn' ? '' : undefined}
						onClick={() => toggle('turn')}
						className={TEXT_BUTTON}
					>
						{state.block?.label ?? 'Text'}
						<ChevronDownIcon className="text-faint size-(--icon-xs)" />
					</button>
					<Divider />
					{MARK_BUTTONS.map((button) => (
						<IconButton
							key={button.mark}
							label={button.label}
							shortcut={button.shortcut}
							aria-pressed={state.marks[button.mark]}
							data-selected={state.marks[button.mark] ? '' : undefined}
							onClick={() => toolbar.toggleMark(button.mark)}
							className="text-base-content"
						>
							<button.icon />
						</IconButton>
					))}
					<IconButton
						label={state.link !== '' ? 'Edit link' : 'Link'}
						shortcut={keysLabel(LINK_KEYS)}
						data-selected={state.link !== '' ? '' : undefined}
						onClick={() => toolbar.openLink()}
						className="text-base-content"
					>
						<LinkIcon />
					</IconButton>
					<IconButton
						label="Clear formatting"
						onClick={() => toolbar.clearFormatting()}
						className="text-base-content"
					>
						<RemoveFormattingIcon />
					</IconButton>
					<Divider />
					<button
						type="button"
						aria-label="Color"
						aria-expanded={open === 'color'}
						data-popup-open={open === 'color' ? '' : undefined}
						onClick={() => toggle('color')}
						className={TEXT_BUTTON}
					>
						{colorRow != null ? <ColorSwatch row={colorRow} /> : <ColorSwatch row={DEFAULT_ROW} />}
						<ChevronDownIcon className="text-faint size-(--icon-xs)" />
					</button>
				</>
			)}
			{open === 'turn' ? (
				<Dropdown label="Turn into">
					{state.targets.map((spec) => (
						<button
							key={spec.id}
							type="button"
							role="option"
							aria-selected={spec.id === state.block?.id}
							aria-label={spec.label}
							onClick={() => toolbar.turnInto(spec)}
							className={cn(OVERLAY_ROW, ROW_HOVER, 'pr-7')}
						>
							<spec.icon />
							<span className="min-w-0 flex-1 truncate">{spec.label}</span>
							{spec.id === state.block?.id ? <CheckIcon className="absolute right-2" /> : null}
						</button>
					))}
				</Dropdown>
			) : null}
			{open === 'color' ? (
				<Dropdown label="Color" isEnd>
					{lastColor != null ? (
						<>
							<div className={OVERLAY_LABEL}>Last used</div>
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
								<div className={OVERLAY_LABEL}>{COLOR_SECTIONS[row.key]}</div>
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
		</div>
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
		<button
			type="button"
			role="option"
			aria-selected={isCurrent}
			aria-label={name ?? row.label}
			onClick={() => onPick(row)}
			className={cn(OVERLAY_ROW, ROW_HOVER, 'pr-7')}
		>
			<ColorSwatch row={row} />
			<span className="min-w-0 flex-1 truncate">{row.label}</span>
			{shortcut != null ? <span className={OVERLAY_TRAILING}>{shortcut}</span> : null}
			{isCurrent ? <CheckIcon className="absolute right-2" /> : null}
		</button>
	);
};

/** A list under the toolbar, such as Turn into's blocks */
const Dropdown: React.FC<{ label: string; isEnd?: boolean; children: React.ReactNode }> = (
	props
) => {
	const { label, isEnd = false, children } = props;
	return (
		<div
			role="listbox"
			aria-label={label}
			className={cn(
				OVERLAY_SURFACE,
				'absolute top-full mt-1 max-h-[min(400px,60dvh)] w-(--w-menu-sm) overflow-y-auto p-1',
				isEnd ? 'right-0' : 'left-0'
			)}
		>
			{children}
		</div>
	);
};

const Divider: React.FC = () => <div aria-hidden className="bg-base-content/8 mx-0.5 h-5 w-px" />;

const GAP = 8;
const DEFAULT_ROW = COLOR_ROWS[0] ?? { key: 'color', color: 'default', label: 'Default text' };

const TEXT_BUTTON =
	'text-base-content hover:bg-base-content/5 data-popup-open:bg-base-content/5 flex h-(--h-row) items-center gap-1 rounded px-2 text-sm font-medium whitespace-nowrap';
const ROW_HOVER = 'hover:bg-base-content/4';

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
