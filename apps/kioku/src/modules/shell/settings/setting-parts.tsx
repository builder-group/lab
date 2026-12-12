import React from 'react';
import {
	Input,
	NavButton,
	SettingRow,
	SidebarRow,
	SidebarSection,
	WindowHeader,
	type TSettingRowProps
} from '@/components';
import { cn } from '@/lib';
import type { TSettingFocus } from '../window/WindowCx';
import { settingsEntry } from './settings-entries';
import type { TSectionInfo } from './settings-sections';

/*
 * What Kioku settings and a workspace's settings share, so the two scopes look and behave as one: the page of a
 * section, its sidebar's rows, a setting's row by its entry, which ⌘K lands on, and a text field that saves.
 */

/**
 * A section's page: its title in the pane's bar, as System Settings' toolbar shows it, after a ← on a page inside the
 * section, and its groups in a column of
 * settings' width, or a page's for Components, which shows its examples side by side in both themes
 */
export const SettingsPage: React.FC<TSettingsPageProps> = (props) => {
	const { label, isWide = false, focus, back, children } = props;
	return (
		<SettingsFocusContext value={focus}>
			<div className="flex min-h-0 min-w-0 flex-1 flex-col">
				<WindowHeader className="gap-1 pl-4">
					{back != null ? <NavButton label={`Back to ${back.label}`} onClick={back.open} /> : null}
					<h1 className="text-base-content truncate px-1 text-base font-semibold">{label}</h1>
				</WindowHeader>
				<div className="min-h-0 flex-1 overflow-y-auto">
					<main
						aria-label={`Settings: ${label}`}
						className={cn(
							'mx-auto flex w-full flex-col pb-12',
							isWide
								? 'max-w-(--w-page-wide) gap-10 px-10 pt-8'
								: // A group's card 56px below the one above, its heading between, as System Settings'
									'max-w-(--w-settings-column) gap-(--gap-settings-group) px-5 pt-5'
						)}
					>
						{children}
					</main>
				</div>
			</div>
		</SettingsFocusContext>
	);
};

interface TSettingsPageProps {
	label: string;
	isWide?: boolean;
	/** The setting a link landed on, and how to end the landing */
	focus: TSettingsFocus;
	/** Where the bar's ← leads, on a page inside a section, such as an app's in Apps */
	back?: { label: string; open: () => void };
	children: React.ReactNode;
}

/** The setting a link landed on in a settings place, and how that place forgets it once its highlight fades */
export interface TSettingsFocus {
	at: TSettingFocus | null;
	clear: () => void;
}

/** A settings sidebar's group: its heading where it has one, then its sections, the one shown selected */
export const SettingsNavGroup: React.FC<TSettingsNavGroupProps> = (props) => {
	const { label, sections, current, isWithin = false, onOpen, children } = props;
	return (
		<>
			{label != null ? (
				<SidebarSection label={label} className="not-first:mt-(--sidebar-section-gap)" />
			) : null}
			{sections.map((item) => (
				<SidebarRow
					key={item.id}
					type="button"
					isCurrent={item.id === current && !isWithin}
					isCurrentWithin={item.id === current && isWithin}
					aria-current={item.id === current ? 'page' : undefined}
					onClick={() => onOpen(item.id)}
				>
					<item.icon />
					<span className="label-fade flex-1">{item.label}</span>
				</SidebarRow>
			))}
			{children}
		</>
	);
};

interface TSettingsNavGroupProps {
	/** The heading, such as the workspace's name; Kioku settings' own sections have none */
	label?: string;
	sections: TSectionInfo[];
	current: string | null;
	/**
	 * Whether a part of the current section shows below it, such as a category of Components, which is then the one
	 * selected
	 */
	isWithin?: boolean;
	onOpen: (id: TSectionInfo['id']) => void;
	/** Rows after the sections, such as Components' categories */
	children?: React.ReactNode;
}

/**
 * A setting's row, `SettingRow`, by its entry in `SETTINGS_ENTRIES`, which ⌘K finds: the row ⌘K lands on scrolls into
 * view and is highlighted for a moment. The line under its label is its entry's, which ⌘K's preview shows too, unless
 * the row gives one of its own, such as the folder's path.
 */
export const Setting: React.FC<TSettingProps> = (props) => {
	const { id, description = settingsEntry(id)?.description, ...rest } = props;
	return (
		<SettingRow
			data-setting={id}
			isHighlighted={useSettingFocus(id)}
			description={description}
			{...rest}
		/>
	);
};

interface TSettingProps extends Omit<TSettingRowProps, 'isHighlighted' | 'isAligned'> {
	/** Its entry in `SETTINGS_ENTRIES`, which ⌘K finds and lands on */
	id: string;
}

/**
 * A setting that isn't one row, which ⌘K lands on as on a row: Backup's form, a row of its card with a row's padding,
 * or the whole list of Shortcuts, placed by `className`
 */
export const SettingTarget: React.FC<{
	id: string;
	className?: string;
	children: React.ReactNode;
}> = (props) => {
	const { id, className = 'px-2.5 py-1.75', children } = props;
	const isHighlighted = useSettingFocus(id);
	return (
		<div
			data-setting={id}
			data-highlighted={isHighlighted ? '' : undefined}
			className={cn('data-highlighted:bg-surface-hover transition-colors duration-300', className)}
		>
			{children}
		</div>
	);
};

/**
 * A text field saved when it loses focus or on Return, like Notion's workspace name. Escape puts back what is saved;
 * a failed save puts it back too. Keyed by its value where it is used, so a value changed elsewhere starts it again.
 * It sits at the row's end as a grouped form's field does on macOS 27, 200px wide with its text right-aligned in line
 * with the controls above and below, its well showing under the pointer and while it is edited.
 */
export const TextSetting: React.FC<TTextSettingProps> = (props) => {
	const { label, value, placeholder, onCommit } = props;
	const [draft, setDraft] = React.useState(value);
	const commit = async (): Promise<void> => {
		if (draft.trim() === value.trim()) {
			return;
		}
		const ok = await onCommit(draft);
		if (!ok) {
			setDraft(value);
		}
	};
	return (
		<Input
			aria-label={label}
			value={draft}
			placeholder={placeholder}
			variant="ghost"
			className="-mr-2 [field-sizing:fixed] w-50 text-right font-normal"
			onChange={(e) => setDraft(e.target.value)}
			onBlur={() => void commit()}
			onKeyDown={(e) => {
				if (e.key === 'Enter') {
					e.currentTarget.blur();
				} else if (e.key === 'Escape' && draft !== value) {
					// Escape only undoes the typing
					e.stopPropagation();
					setDraft(value);
				}
			}}
		/>
	);
};

interface TTextSettingProps {
	label: string;
	value: string;
	placeholder?: string;
	/** Saves the text, resolving to whether it worked */
	onCommit: (value: string) => Promise<boolean>;
}

const SettingsFocusContext = React.createContext<TSettingsFocus>({ at: null, clear: () => {} });

/**
 * Brings the setting `id` into view and highlights it for a moment when ⌘K lands on it, and gives its control the
 * keys, so the setting found can be changed at once. The landing ends as the highlight fades, so the row shows plain
 * when its section shows again.
 */
function useSettingFocus(id: string): boolean {
	const focus = React.use(SettingsFocusContext);
	const at = focus.at?.id === id ? focus.at.at : null;
	const clearRef = React.useRef(focus.clear);
	React.useEffect(() => {
		clearRef.current = focus.clear;
	}, [focus.clear]);
	React.useEffect(() => {
		if (at == null) {
			return;
		}
		const row = document.querySelector<HTMLElement>(`[data-setting="${id}"]`);
		row?.scrollIntoView({ block: 'center' });
		// After the palette has closed and given focus back
		const frame = window.requestAnimationFrame(() =>
			row?.querySelector<HTMLElement>(SETTING_CONTROL)?.focus({ preventScroll: true })
		);
		const timer = window.setTimeout(() => clearRef.current(), HIGHLIGHT_MS);
		return () => {
			window.cancelAnimationFrame(frame);
			window.clearTimeout(timer);
		};
	}, [at, id]);
	return at != null;
}

/** The first control of a setting that takes the keys: a switch, a select, a field, a slider's knob or a button */
const SETTING_CONTROL =
	'button:not(:disabled,[tabindex="-1"]), input:not(:disabled,[type="hidden"],[tabindex="-1"]), [role="switch"]:not([tabindex="-1"])';

const HIGHLIGHT_MS = 1600;
