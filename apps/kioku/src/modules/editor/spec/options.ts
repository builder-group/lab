import type { TBlockAttrs, TBlockOption } from './types';

/*
 * A block's options, `TBlockOption`, read and written the same for every block, as its attributes. A value an option
 * doesn't take reads as its default, as the body spec's attribute registry says, and the default is written as nothing.
 */

export type TOptionValue = string | boolean;

/** The value `option` has on a block with attributes `data` */
export function optionValue(option: TBlockOption, data: TBlockAttrs): TOptionValue {
	const value = data[option.key];
	if (option.type === 'boolean') {
		return typeof value === 'boolean' ? value : option.default;
	}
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
