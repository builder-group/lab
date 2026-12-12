import React from 'react';
import {
	DatePicker,
	Input,
	PopoverControlRow,
	PopoverItem,
	PopoverSubContent,
	PopoverSubmenu,
	PopoverSubTrigger,
	Select,
	Switch
} from '@/components';
import type { AppSetting, PropertyType } from '@/environment';
import { fullDay } from '@/lib';

/*
 * The fields of an app's block or view Settings, one row per setting its manifest declares, built from the library's
 * popover rows as View settings' are: a switch, a ⌄ choice, a field, or a submenu of choices. A change is written at
 * once, a field's as it is left or with Enter, so each is one Undo step. Rust read the values, with each default, and
 * says which required ones are missing; the window only draws them. See docs/apps.md.
 */

export const SettingsFields: React.FC<TSettingsFieldsProps> = (props) => {
	const { settings, values, databaseOf, onChange, isReadOnly, missing } = props;
	return (
		<>
			{settings.map((setting) => (
				<SettingField
					key={setting.key}
					setting={setting}
					value={values[setting.key]}
					database={setting.type === 'property' ? databaseOf(setting) : null}
					onChange={(value) => onChange(setting.key, value)}
					isReadOnly={isReadOnly}
					isMissing={missing.includes(setting.key)}
				/>
			))}
		</>
	);
};

interface TSettingsFieldsProps {
	settings: readonly AppSetting[];
	/** The values with their defaults, by setting key, as Rust worked them out */
	values: Record<string, unknown>;
	/** The properties of the connected database a property setting picks from, `null` while none is connected */
	databaseOf: (setting: AppSetting) => TPickable | null;
	/** Sets a setting's value; `null` takes it out of the data, back to its default */
	onChange: (key: string, value: unknown) => void;
	isReadOnly: boolean;
	/** The required settings without a value */
	missing: readonly string[];
}

const SettingField: React.FC<TSettingFieldProps> = (props) => {
	const { setting, value, database, onChange, isReadOnly, isMissing } = props;
	const label = setting.label;
	const control = ((): React.ReactNode => {
		switch (setting.type) {
			case 'toggle':
				return (
					<Switch
						checked={value === true}
						onCheckedChange={(checked) => onChange(checked)}
						isDisabled={isReadOnly}
					/>
				);
			case 'select':
				return (
					<Select
						kind="dropdown"
						variant="ghost"
						label={label}
						value={typeof value === 'string' ? value : null}
						placeholder="Choose"
						options={setting.options.map((o) => ({ value: o.value, label: o.label }))}
						onValueChange={(next) => onChange(next)}
						isDisabled={isReadOnly}
					/>
				);
			case 'property': {
				if (setting.multiple) {
					return null;
				}
				const choices = propertiesFor(setting, database);
				return (
					<Select
						kind="dropdown"
						variant="ghost"
						label={label}
						value={typeof value === 'string' && choices.includes(value) ? value : null}
						placeholder={database == null ? 'Connect a database' : 'Choose'}
						options={choices.map((name) => ({ value: name, label: name }))}
						onValueChange={(next) => onChange(next)}
						isDisabled={isReadOnly || database == null}
					/>
				);
			}
			case 'date':
				return null;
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
		}
	})();
	const row =
		setting.type === 'property' && setting.multiple ? (
			<PropertiesSubmenu
				setting={setting}
				value={value}
				database={database}
				onChange={onChange}
				isReadOnly={isReadOnly}
			/>
		) : setting.type === 'date' ? (
			<DateSubmenu setting={setting} value={value} onChange={onChange} isReadOnly={isReadOnly} />
		) : (
			<PopoverControlRow
				// A field's row is a plain box, so a press on its name doesn't move focus into the field
				render={setting.type === 'toggle' ? undefined : <div />}
				control={control}
				data-setting={setting.key}
			>
				{label}
			</PopoverControlRow>
		);
	return (
		<div data-setting-row={setting.key} data-missing={isMissing ? '' : undefined}>
			{row}
			{setting.description != null ? (
				<p className="text-muted -mt-0.5 px-2 pb-1 text-xs">{setting.description}</p>
			) : null}
		</div>
	);
};

interface TSettingFieldProps {
	setting: AppSetting;
	value: unknown;
	database: TPickable | null;
	onChange: (value: unknown) => void;
	isReadOnly: boolean;
	isMissing: boolean;
}

/** A text or number setting's field at its row's end, written as it is left or with Enter */
const TextField: React.FC<{
	label: string;
	value: unknown;
	isNumber: boolean;
	onChange: (value: unknown) => void;
	isReadOnly: boolean;
}> = (props) => {
	const { label, value, isNumber, onChange, isReadOnly } = props;
	const shown = value == null ? '' : String(value);
	const commit = (text: string): void => {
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
	return (
		<Input
			defaultValue={shown}
			aria-label={label}
			inputMode={isNumber ? 'decimal' : undefined}
			font={isNumber ? 'numeric' : undefined}
			placeholder="Empty"
			isDisabled={isReadOnly}
			className="w-36"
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

/** A property setting of several properties: a row whose submenu checks each, as View settings' Properties do */
const PropertiesSubmenu: React.FC<{
	setting: AppSetting;
	value: unknown;
	database: TPickable | null;
	onChange: (value: unknown) => void;
	isReadOnly: boolean;
}> = (props) => {
	const { setting, value, database, onChange, isReadOnly } = props;
	const choices = propertiesFor(setting, database);
	const picked = Array.isArray(value)
		? value.filter((name): name is string => typeof name === 'string' && choices.includes(name))
		: [];
	const shown =
		database == null
			? 'Connect a database'
			: picked.length === 0
				? 'None'
				: picked.length <= 2
					? picked.join(', ')
					: `${String(picked.length)} properties`;
	return (
		<PopoverSubmenu>
			<PopoverSubTrigger value={shown} isDisabled={isReadOnly || database == null}>
				{setting.label}
			</PopoverSubTrigger>
			<PopoverSubContent aria-label={setting.label}>
				{choices.map((name) => {
					const isPicked = picked.includes(name);
					return (
						<PopoverItem
							key={name}
							isChecked={isPicked}
							aria-pressed={isPicked}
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
				})}
			</PopoverSubContent>
		</PopoverSubmenu>
	);
};

/** A date setting: a row whose submenu is the calendar, as a date property's cell opens one */
const DateSubmenu: React.FC<{
	setting: AppSetting;
	value: unknown;
	onChange: (value: unknown) => void;
	isReadOnly: boolean;
}> = (props) => {
	const { setting, value, onChange, isReadOnly } = props;
	const day = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
	return (
		<PopoverSubmenu>
			<PopoverSubTrigger value={day != null ? fullDay(day) : 'Empty'} isDisabled={isReadOnly}>
				{setting.label}
			</PopoverSubTrigger>
			<PopoverSubContent aria-label={setting.label}>
				<DatePicker
					value={day != null ? { start: day, end: null } : null}
					onChange={(next) => onChange(next?.start ?? null)}
				/>
			</PopoverSubContent>
		</PopoverSubmenu>
	);
};

/** A database a property setting picks from: its properties, by name and type */
export interface TPickable {
	properties: readonly { name: string; type: PropertyType }[];
}

/** The names of the properties a property setting may pick, of its types, in the database's order */
function propertiesFor(setting: AppSetting, database: TPickable | null): string[] {
	return (database?.properties ?? [])
		.filter((p) => setting.types.length === 0 || setting.types.includes(p.type))
		.map((p) => p.name);
}
