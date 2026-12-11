import type { TBlockIcon } from './icons';
import { identityWritten } from './identity';
import type { BlockRegistry } from './registry';
import type { TBlockDefinition, TBlockMarkdown, TBlockOption } from './types';

/**
 * A block as data a reader without the window can learn it from, such as `kioku mcp`'s guide: its name, form,
 * description, examples and options, everything but its views and behavior
 */
export interface TBlockData {
	id: string;
	label: string;
	/** Its icon's name in the editor's set, `spec/icons.ts` */
	icon: TBlockIcon;
	group: string;
	markdown: TBlockMarkdown;
	/** How a directive or a fence names itself in a file, such as `kioku.view@1`, `toggle` or `acme.quiz@2` */
	identity: string | null;
	description: string;
	examples: readonly string[];
	options: TOptionData[];
}

export interface TOptionData {
	key: string;
	label: string;
	type: TBlockOption['type'];
	choices: { value: string; label: string }[];
	default: string | boolean;
	place: NonNullable<TBlockOption['place']>;
}

/** The registry's blocks as data, in its order */
export function registryData(registry: BlockRegistry): TBlockData[] {
	return registry.specs.map(blockData);
}

function blockData(spec: TBlockDefinition): TBlockData {
	return {
		id: spec.id,
		label: spec.label,
		icon: spec.icon,
		group: spec.group ?? 'Basic blocks',
		markdown: spec.markdown,
		identity: identityWritten(spec),
		description: spec.description,
		examples: spec.examples,
		options: (spec.options ?? []).map((option) => ({
			key: option.key,
			label: option.label,
			type: option.type,
			choices:
				option.type === 'choice'
					? option.choices.map((choice) => ({ value: choice.value, label: choice.label }))
					: [],
			default: option.default,
			place: option.place ?? 'menu'
		}))
	};
}
