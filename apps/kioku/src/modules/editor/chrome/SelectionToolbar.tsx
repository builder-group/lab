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
	StrikethroughIcon
} from '@/components';
import { OVERLAY_LABEL, OVERLAY_ROW, OVERLAY_SURFACE } from '@/components/overlay';
import { cn } from '@/lib';
import type { TLinkPickerProps } from './chrome-host';
import { COLOR_ROWS, COLOR_SECTIONS, ColorSwatch, isCurrentColor } from './ColorSwatch';
import type { SelectionToolbarCx, TSelectionToolbar, TToolbarMark } from './SelectionToolbarCx';

/**
 * Notion's toolbar over selected text, on the overlay surface: Turn into, then bold, italic, strikethrough and
 * code, a link and Color with Notion's text colours and backgrounds. It sits above the selection, or below it when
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
	// below, as Notion's does, and above only without room below.
	React.useLayoutEffect(() => {
		const element = ref.current;
		if (element == null) {
			return;
		}
		const { line, bounds } = state;
		const height = element.offsetHeight;
		const width = element.offsetWidth;
		const above = line.top - GAP - height;
		const below = line.bottom + GAP;
		const isBelow = isLinkOpen
			? below + height <= window.innerHeight || above < bounds.top
			: above < bounds.top;
		setPlace({
			top: isBelow ? below : above,
			left: Math.max(bounds.left, Math.min(line.left, bounds.right - width))
		});
	}, [state, isLinkOpen]);

	const toggle = (next: 'turn' | 'color'): void => setOpen(open === next ? null : next);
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
			style={place ?? { top: state.line.top, left: state.line.left, visibility: 'hidden' }}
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
						shortcut="⌘K"
						data-selected={state.link !== '' ? '' : undefined}
						onClick={() => toolbar.openLink()}
						className="text-base-content"
					>
						<LinkIcon />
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
					{COLOR_ROWS.map((row, index) => (
						<React.Fragment key={`${row.key}-${row.color}`}>
							{COLOR_ROWS[index - 1]?.key !== row.key ? (
								<div className={OVERLAY_LABEL}>{COLOR_SECTIONS[row.key]}</div>
							) : null}
							<button
								type="button"
								role="option"
								aria-selected={isCurrentColor(row, state.color)}
								aria-label={row.label}
								onClick={() => {
									toolbar.setColor(row.key, row.color);
									setOpen(null);
								}}
								className={cn(OVERLAY_ROW, ROW_HOVER, 'pr-7')}
							>
								<ColorSwatch row={row} />
								<span className="min-w-0 flex-1 truncate">{row.label}</span>
								{isCurrentColor(row, state.color) ? (
									<CheckIcon className="absolute right-2" />
								) : null}
							</button>
						</React.Fragment>
					))}
				</Dropdown>
			) : null}
		</div>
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

const Divider: React.FC = () => <div aria-hidden className="bg-base-content/9 mx-0.5 h-5 w-px" />;

const GAP = 8;
const DEFAULT_ROW = COLOR_ROWS[0] ?? { key: 'color', color: 'default', label: 'Default text' };

const TEXT_BUTTON =
	'text-base-content hover:bg-base-content/7 data-popup-open:bg-base-content/7 flex h-7 items-center gap-1 rounded px-2 text-sm font-medium whitespace-nowrap';
const ROW_HOVER = 'hover:bg-base-content/6';

const MARK_BUTTONS: {
	mark: TToolbarMark;
	label: string;
	shortcut: string;
	icon: typeof BoldIcon;
}[] = [
	{ mark: 'strong', label: 'Bold', shortcut: '⌘B', icon: BoldIcon },
	{ mark: 'em', label: 'Italic', shortcut: '⌘I', icon: ItalicIcon },
	{ mark: 'strike', label: 'Strikethrough', shortcut: '⌘⌥X', icon: StrikethroughIcon },
	{ mark: 'code', label: 'Code', shortcut: '⌘E', icon: CodeIcon }
];
