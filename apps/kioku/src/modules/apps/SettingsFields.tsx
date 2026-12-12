import React from 'react';
import {
	Button,
	DatePicker,
	HelpTip,
	Input,
	Popover,
	PopoverContent,
	PopoverControlRow,
	PopoverDrillItem,
	PopoverItem,
	PopoverSubContent,
	PopoverSubmenu,
	PopoverSubTrigger,
	PopoverTrigger,
	Select,
	SettingRow,
	Switch
} from '@/components';
import type { AppSetting, PropertyType } from '@/environment';
import { fullDay } from '@/lib';

/*
 * The one editor of an app's settings, a row per setting its manifest declares, whatever owns them: the app's shared
 * settings and a job's on its page in Settings › Apps, a block's in its block menu's Settings ›, a view's under View
 * settings › Layout. Each row is its name, with what it does behind a `?`, and its value: a switch, a field written as
 * it is left or with Enter, or a picker. In a menu (`look: 'menu'`) a row is a popover row, and a picker is a ⌄ choice
 * or a submenu, or with `onOpenPicker`, as in a block's Settings ›, a row with the value and › that opens the picker on
 * a page of its own with ← back; in a page (`look: 'form'`) a row is a Settings row. A change is written at once, so
 * each is one Undo step. Rust read the values, with each default, and says which required ones are missing; this only
 * draws them. See docs/apps.md.
 */

export const SettingsFields: React.FC<TSettingsFieldsProps> = (props) => {
	const { settings, look = 'menu', custom, ...rest } = props;
	return (
		<>
			{settings.map((setting) => {
				const own = custom?.(setting);
				if (own != null) {
					return <React.Fragment key={setting.key}>{own}</React.Fragment>;
				}
				return look === 'form' ? (
					<FormField key={setting.key} setting={setting} {...rest} />
				) : (
					<MenuField key={setting.key} setting={setting} {...rest} />
				);
			})}
		</>
	);
};

export interface TSettingsFieldsProps {
	settings: readonly AppSetting[];
	/** The values with their defaults, by setting key, as Rust worked them out */
	values: Record<string, unknown>;
	/** The properties of the connected database a property setting picks from, `null` while none is connected */
	databaseOf: (setting: AppSetting) => TPickable | null;
	/** Sets a setting's value; `null` takes it out, back to its default */
	onChange: (key: string, value: unknown) => void;
	isReadOnly: boolean;
	/** The required settings without a value */
	missing: readonly string[];
	/** Popover rows in a menu, or Settings rows on a page */
	look?: 'menu' | 'form';
	/** Opens a picker's page, for a menu whose pickers are pages of their own, see `SettingPicker` */
	onOpenPicker?: (key: string) => void;
	/** A row of the owner's own for a setting it draws itself, such as an app's database or secret */
	custom?: (setting: AppSetting) => React.ReactNode;
}

type TFieldProps = Omit<TSettingsFieldsProps, 'settings' | 'look' | 'custom'> & {
	setting: AppSetting;
};

/** What the setting is called, with what it does behind a `?` */
export const SettingName: React.FC<{ setting: AppSetting; isPassive?: boolean }> = (props) => {
	const { setting, isPassive = false } = props;
	return (
		<>
			<span className="min-w-0 truncate">{setting.label}</span>
			{setting.description != null ? (
				<HelpTip isPassive={isPassive}>{setting.description}</HelpTip>
			) : null}
		</>
	);
};

// MARK: - In a menu

const MenuField: React.FC<TFieldProps> = (props) => {
	const { setting, values, databaseOf, onChange, isReadOnly, missing, onOpenPicker } = props;
	const value = values[setting.key];
	const database = setting.type === 'property' ? databaseOf(setting) : null;
	const set = (next: unknown): void => onChange(setting.key, next);
	const marks = {
		'data-setting-row': setting.key,
		'data-missing': missing.includes(setting.key) ? '' : undefined
	};
	// A row that is a button carries its help as its description, its ? only a mark
	const described = { 'aria-description': setting.description ?? undefined };
	if (onOpenPicker != null && isPicker(setting)) {
		return (
			<PopoverDrillItem
				{...marks}
				role="menuitem"
				value={shownValue(setting, value, database)}
				isDisabled={isReadOnly || (setting.type === 'property' && database == null)}
				onClick={() => onOpenPicker(setting.key)}
				{...described}
			>
				<span className="flex min-w-0 flex-1 items-center gap-1.5">
					<SettingName setting={setting} isPassive />
				</span>
			</PopoverDrillItem>
		);
	}
	if (setting.type === 'property' && setting.multiple) {
		return (
			<div {...marks}>
				<PopoverSubmenu>
					<PopoverSubTrigger
						value={shownValue(setting, value, database)}
						isDisabled={isReadOnly || database == null}
						{...described}
					>
						<SettingName setting={setting} isPassive />
					</PopoverSubTrigger>
					<PopoverSubContent aria-label={setting.label}>
						<PickerRows setting={setting} value={value} database={database} onChange={set} />
					</PopoverSubContent>
				</PopoverSubmenu>
			</div>
		);
	}
	if (setting.type === 'date') {
		return (
			<div {...marks}>
				<PopoverSubmenu>
					<PopoverSubTrigger
						value={shownValue(setting, value, null)}
						isDisabled={isReadOnly}
						{...described}
					>
						<SettingName setting={setting} isPassive />
					</PopoverSubTrigger>
					<PopoverSubContent aria-label={setting.label}>
						<PickerRows setting={setting} value={value} database={null} onChange={set} />
					</PopoverSubContent>
				</PopoverSubmenu>
			</div>
		);
	}
	return (
		<PopoverControlRow
			{...marks}
			// A field's row is a plain box, so a press on its name doesn't move focus into the field
			render={setting.type === 'toggle' ? undefined : <div />}
			control={
				<Control
					setting={setting}
					value={value}
					database={database}
					onChange={set}
					isReadOnly={isReadOnly}
				/>
			}
			data-setting={setting.key}
		>
			<SettingName setting={setting} />
		</PopoverControlRow>
	);
};

/**
 * A picker's page, for a menu whose pickers open in place (`onOpenPicker`): a choice's options or a database's
 * properties, each checked when picked, or a calendar. Picking one of one closes the page with `onDone`.
 */
export const SettingPicker: React.FC<{
	setting: AppSetting;
	value: unknown;
	database: TPickable | null;
	onChange: (value: unknown) => void;
	onDone: () => void;
}> = (props) => {
	const { setting, value, database, onChange, onDone } = props;
	const isMany = setting.type === 'property' && setting.multiple;
	return (
		<div role="menu" aria-label={setting.label} className="flex flex-col">
			<PickerRows
				setting={setting}
				value={value}
				database={database}
				onChange={(next) => {
					onChange(next);
					if (!isMany) {
						onDone();
					}
				}}
			/>
		</div>
	);
};

/** The choices of a picker setting, or its calendar */
const PickerRows: React.FC<{
	setting: AppSetting;
	value: unknown;
	database: TPickable | null;
	onChange: (value: unknown) => void;
}> = (props) => {
	const { setting, value, database, onChange } = props;
	if (setting.type === 'date') {
		const day = dayOf(value);
		return (
			<DatePicker
				value={day != null ? { start: day, end: null } : null}
				onChange={(next) => onChange(next?.start ?? null)}
			/>
		);
	}
	if (setting.type === 'property' && setting.multiple) {
		const choices = propertiesFor(setting, database);
		const picked = pickedOf(value, choices);
		return choices.map((name) => {
			const isPicked = picked.includes(name);
			return (
				<PopoverItem
					key={name}
					role="menuitemcheckbox"
					isChecked={isPicked}
					aria-checked={isPicked}
					onClick={() => {
						// In the database's order, whatever order they were checked in
						const next = choices.filter((choice) =>
							choice === name ? !isPicked : picked.includes(choice)
						);
						onChange(next.length > 0 ? next : null);
					}}
				>
					{name}
				</PopoverItem>
			);
		});
	}
	const options =
		setting.type === 'select'
			? setting.options.map((o) => ({ value: o.value, label: o.label }))
			: propertiesFor(setting, database).map((name) => ({ value: name, label: name }));
	return options.map((option) => (
		<PopoverItem
			key={option.value}
			role="menuitemradio"
			isChecked={value === option.value}
			aria-checked={value === option.value}
			onClick={() => onChange(option.value)}
		>
			{option.label}
		</PopoverItem>
	));
};

// MARK: - On a page

const FormField: React.FC<TFieldProps> = (props) => {
	const { setting, values, databaseOf, onChange, isReadOnly, missing } = props;
	const value = values[setting.key];
	const database = setting.type === 'property' ? databaseOf(setting) : null;
	const set = (next: unknown): void => onChange(setting.key, next);
	return (
		<SettingRow
			data-setting-row={setting.key}
			data-missing={missing.includes(setting.key) ? '' : undefined}
			label={setting.label}
			help={setting.description ?? undefined}
		>
			{setting.type === 'date' || (setting.type === 'property' && setting.multiple) ? (
				<Popover>
					<PopoverTrigger
						render={
							<Button
								variant="default"
								isDisabled={isReadOnly || (setting.type === 'property' && database == null)}
							/>
						}
					>
						{shownValue(setting, value, database)}
					</PopoverTrigger>
					<PopoverContent align="end" aria-label={setting.label} className="p-(--menu-inset)">
						<PickerRows setting={setting} value={value} database={database} onChange={set} />
					</PopoverContent>
				</Popover>
			) : (
				<Control
					setting={setting}
					value={value}
					database={database}
					onChange={set}
					isReadOnly={isReadOnly}
					isForm
				/>
			)}
		</SettingRow>
	);
};

// MARK: - Controls

/** A switch, a ⌄ choice or a field, at a row's end */
const Control: React.FC<{
	setting: AppSetting;
	value: unknown;
	database: TPickable | null;
	onChange: (value: unknown) => void;
	isReadOnly: boolean;
	isForm?: boolean;
}> = (props) => {
	const { setting, value, database, onChange, isReadOnly, isForm = false } = props;
	const label = setting.label;
	switch (setting.type) {
		case 'toggle':
			return (
				<Switch
					checked={value === true}
					aria-label={isForm ? label : undefined}
					onCheckedChange={(checked) => onChange(checked)}
					isDisabled={isReadOnly}
				/>
			);
		case 'select':
		case 'property': {
			const options =
				setting.type === 'select'
					? setting.options.map((o) => ({ value: o.value, label: o.label }))
					: propertiesFor(setting, database).map((name) => ({ value: name, label: name }));
			const isUnconnected = setting.type === 'property' && database == null;
			return (
				<Select
					kind={isForm ? 'popup' : 'dropdown'}
					variant="ghost"
					label={label}
					value={typeof value === 'string' && options.some((o) => o.value === value) ? value : null}
					placeholder={isUnconnected ? 'Connect a database' : 'Choose'}
					options={options}
					onValueChange={(next) => onChange(next)}
					isDisabled={isReadOnly || isUnconnected}
				/>
			);
		}
		case 'number':
		case 'text':
			return (
				<TextField
					key={String(value ?? '')}
					label={label}
					value={value}
					isNumber={setting.type === 'number'}
					onChange={onChange}
					isReadOnly={isReadOnly}
				/>
			);
		default:
			return null;
	}
};

/** A text or number setting's field at its row's end, written as it is left, with Enter, or as its menu closes */
const TextField: React.FC<{
	label: string;
	value: unknown;
	isNumber: boolean;
	onChange: (value: unknown) => void;
	isReadOnly: boolean;
}> = (props) => {
	const { label, value, isNumber, onChange, isReadOnly } = props;
	const shown = value == null ? '' : String(value);
	const draftRef = React.useRef<string | null>(null);
	const commitRef = React.useRef<(text: string) => void>(() => {});
	const commit = (text: string): void => {
		draftRef.current = null;
		const trimmed = text.trim();
		if (trimmed === shown) {
			return;
		}
		if (trimmed === '') {
			onChange(null);
			return;
		}
		if (isNumber) {
			const number = Number(trimmed.replace(',', '.'));
			if (Number.isFinite(number)) {
				onChange(number);
			}
			return;
		}
		onChange(trimmed);
	};
	React.useEffect(() => {
		commitRef.current = commit;
	});
	// A menu that closes takes the field away without a blur
	React.useEffect(
		() => () => {
			if (draftRef.current != null) {
				commitRef.current(draftRef.current);
			}
		},
		[]
	);
	return (
		<Input
			defaultValue={shown}
			aria-label={label}
			inputMode={isNumber ? 'decimal' : undefined}
			font={isNumber ? 'numeric' : undefined}
			placeholder="Empty"
			isDisabled={isReadOnly}
			className="w-36"
			onChange={(event) => {
				draftRef.current = event.currentTarget.value;
			}}
			onBlur={(event) => commit(event.currentTarget.value)}
			onKeyDown={(event) => {
				if (event.key === 'Enter') {
					event.preventDefault();
					commit(event.currentTarget.value);
				}
			}}
		/>
	);
};

/** A database a property setting picks from: its properties, by name and type */
export interface TPickable {
	properties: readonly { name: string; type: PropertyType }[];
}

/** Whether the setting picks from a list or a calendar, which a menu of pages opens on a page of its own */
function isPicker(setting: AppSetting): boolean {
	return setting.type === 'select' || setting.type === 'property' || setting.type === 'date';
}

/** What a picker row shows as its value */
export function shownValue(
	setting: AppSetting,
	value: unknown,
	database: TPickable | null
): string {
	switch (setting.type) {
		case 'date': {
			const day = dayOf(value);
			return day != null ? fullDay(day) : 'Empty';
		}
		case 'select':
			return setting.options.find((o) => o.value === value)?.label ?? 'Choose';
		case 'property': {
			if (database == null) {
				return 'Connect a database';
			}
			const choices = propertiesFor(setting, database);
			if (!setting.multiple) {
				return typeof value === 'string' && choices.includes(value) ? value : 'Choose';
			}
			const picked = pickedOf(value, choices);
			return picked.length === 0
				? 'None'
				: picked.length <= 2
					? picked.join(', ')
					: `${String(picked.length)} properties`;
		}
		default:
			return value == null ? '' : String(value);
	}
}

/** The names of the properties a property setting may pick, of its types, in the database's order */
export function propertiesFor(setting: AppSetting, database: TPickable | null): string[] {
	return (database?.properties ?? [])
		.filter((p) => setting.types.length === 0 || setting.types.includes(p.type))
		.map((p) => p.name);
}

function pickedOf(value: unknown, choices: readonly string[]): string[] {
	return Array.isArray(value)
		? value.filter((name): name is string => typeof name === 'string' && choices.includes(name))
		: [];
}

function dayOf(value: unknown): string | null {
	return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}
