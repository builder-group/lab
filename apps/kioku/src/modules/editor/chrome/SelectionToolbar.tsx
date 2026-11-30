import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { createPortal } from 'react-dom';
import {
	BoldIcon,
	CheckIcon,
	ChevronDownIcon,
	CodeIcon,
	IconButton,
	Input,
	ItalicIcon,
	LinkIcon,
	StrikethroughIcon
} from '@/components';
import { OVERLAY_LABEL, OVERLAY_ROW, OVERLAY_SURFACE } from '@/components/overlay';
import { cn, focusOnMount } from '@/lib';
import { COLOR_ROWS, COLOR_SECTIONS, ColorSwatch, isCurrentColor } from './ColorSwatch';
import type { SelectionToolbarCx, TSelectionToolbar, TToolbarMark } from './SelectionToolbarCx';

/**
 * Notion's toolbar over selected text, in Capy's popover look: Turn into, then bold, italic, strikethrough and
 * code, a link and Color with Notion's text colours and backgrounds. It sits above the selection, or below it when
 * there is no room above, inside the content area.
 */
export const SelectionToolbar: React.FC<TSelectionToolbarProps> = (props) => {
	const { toolbar } = props;
	const state = useFeatureState(toolbar.$toolbar);
	if (state == null) {
		return null;
	}
	return createPortal(
		<ToolbarPopup key={state.key} toolbar={toolbar} state={state} />,
		document.body
	);
};

interface TSelectionToolbarProps {
	toolbar: SelectionToolbarCx;
}

const ToolbarPopup: React.FC<{ toolbar: SelectionToolbarCx; state: TSelectionToolbar }> = (
	props
) => {
	const { toolbar, state } = props;
	const [open, setOpen] = React.useState<'turn' | 'color' | 'link' | null>(null);
	const ref = React.useRef<HTMLDivElement>(null);
	const [place, setPlace] = React.useState<{ top: number; left: number } | null>(null);

	// Above the selection, or below it without room above, kept inside the content area sideways
	React.useLayoutEffect(() => {
		const element = ref.current;
		if (element == null) {
			return;
		}
		const { line, bounds } = state;
		const height = element.offsetHeight;
		const width = element.offsetWidth;
		const above = line.top - GAP - height;
		setPlace({
			top: above >= bounds.top ? above : line.bottom + GAP,
			left: Math.max(bounds.left, Math.min(line.left, bounds.right - width))
		});
	}, [state]);

	const toggle = (next: 'turn' | 'color' | 'link'): void => setOpen(open === next ? null : next);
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
				'animate-popover-in fixed z-(--z-overlay-content) flex h-9 items-center gap-0.5 px-1'
			)}
		>
			{open === 'link' ? (
				<LinkField
					initial={state.link}
					onDone={(href) => {
						if (href != null) {
							toolbar.setLink(href);
						}
						setOpen(null);
					}}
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
						<ChevronDownIcon className="text-icon-muted size-(--icon-xs)" />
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
							className="text-foreground"
						>
							<button.icon />
						</IconButton>
					))}
					<IconButton
						label={state.link !== '' ? 'Edit link' : 'Link'}
						data-selected={state.link !== '' ? '' : undefined}
						onClick={() => toggle('link')}
						className="text-foreground"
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
						<ChevronDownIcon className="text-icon-muted size-(--icon-xs)" />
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

/** The link's address: Enter links, an empty address unlinks, Escape leaves it as it was */
const LinkField: React.FC<{ initial: string; onDone: (href: string | null) => void }> = (props) => {
	const { initial, onDone } = props;
	const [href, setHref] = React.useState(initial);
	return (
		<Input
			ref={focusOnMount}
			size="sm"
			value={href}
			placeholder="Paste a link…"
			aria-label="Link address"
			onChange={(event) => setHref(event.target.value)}
			onKeyDown={(event) => {
				if (event.key === 'Enter') {
					event.preventDefault();
					onDone(href);
				} else if (event.key === 'Escape') {
					event.preventDefault();
					onDone(null);
				}
			}}
			className="w-(--w-menu)"
		/>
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

const Divider: React.FC = () => <div aria-hidden className="bg-border-1 mx-0.5 h-5 w-px" />;

const GAP = 8;
const DEFAULT_ROW = COLOR_ROWS[0] ?? { key: 'color', color: 'default', label: 'Default text' };

const TEXT_BUTTON =
	'text-foreground hover:bg-secondary data-popup-open:bg-secondary flex h-7 items-center gap-1 rounded px-2 text-sm font-medium whitespace-nowrap';
const ROW_HOVER = 'hover:bg-popover-hover';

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
