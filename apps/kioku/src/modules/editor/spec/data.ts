import type { TBlockIcon } from './icons';
import { KIOKU_OWNER, specIdentity } from './identity';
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
	/** How a directive or a fence names itself in a file, such as `kioku-view@1`, `toggle` or `acme-quiz@1` */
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
	stored: TBlockOption['stored'];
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
		identity: writtenIdentity(spec),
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
			stored: option.stored,
			place: option.place ?? 'menu'
		}))
	};
}

function writtenIdentity(spec: TBlockDefinition): string | null {
	const identity = specIdentity(spec);
	if (identity == null) {
		return null;
	}
	const version = identity.version != null ? `@${String(identity.version)}` : '';
	if (identity.owner !== KIOKU_OWNER) {
		return `${identity.owner}-${identity.name}${version}`;
	}
	return 'fence' in spec.markdown ? `kioku-${identity.name}${version}` : identity.name;
}
