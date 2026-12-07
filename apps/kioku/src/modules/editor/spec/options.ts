import type { TBlockAttrs, TBlockOption } from './types';

/*
 * A block's options, `TBlockOption`, read and written the same for every block: from its attributes, or from its
 * fence's YAML as the format reads it. A value an option doesn't take reads as its default, as the body spec's
 * attribute registry says, and the default is written as nothing.
 */

export type TOptionValue = string | boolean;

/** The value `option` has on a block with attributes `data` and, for a fence, the settings its YAML holds */
export function optionValue(
	option: TBlockOption,
	data: TBlockAttrs,
	settings: Readonly<Record<string, string>> | null
): TOptionValue {
	if (option.type === 'boolean') {
		const value = data[option.key];
		return typeof value === 'boolean' ? value : option.default;
	}
	const value = option.stored === 'attribute' ? data[option.key] : settings?.[option.key];
	return option.choices.some((choice) => choice.value === value)
		? (value as string)
		: option.default;
}

/** A block's attributes with an attribute's option at `value`, the default as none */
export function withOption(
	data: TBlockAttrs,
	option: TBlockOption,
	value: TOptionValue
): TBlockAttrs {
	return { ...data, ...optionChange(option, value) };
}

/** The change of a block's attributes that sets an attribute's option to `value`, the default as none */
export function optionChange(option: TBlockOption, value: TOptionValue): TBlockAttrs {
	return { [option.key]: value === option.default ? undefined : value };
}

/** The change of a fence's YAML that sets a setting's option to `value`, the default removing its key */
export function settingChange(
	option: TBlockOption,
	value: TOptionValue
): Record<string, string | null> {
	return { [option.key]: value === option.default ? null : String(value) };
}
