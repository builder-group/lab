import React from 'react';
import {
	Input,
	Popover,
	PopoverContent,
	PopoverItem,
	PopoverLabel,
	PopoverTrigger
} from '@/components';
import { cn, isComposingKey } from '@/lib';
import { useWorkspace } from '../../workspace';
import { freeName, type TPropertyType } from '../database';
import { PROPERTY_TYPES, PropertyIcon } from './PropertyValue';
import { RelatedTo } from './RelatedTo';

/**
 * Notion's "Add a property": a name field over the types. Picking a type with a name typed adds the property at once;
 * without one, the property takes the type's name, "Number" or "Number 2", in the field selected for typing over,
 * and is added on Enter or as the popover closes, as Notion keeps it. A relation asks which database it links to
 * first, whose title it takes as its name. A database page and a page outside a database use the same popover, each
 * with the types it can hold.
 */
export const AddPropertyPopover: React.FC<TAddPropertyPopoverProps> = (props) => {
	const { types, taken, existing = [], trigger, align = 'start', related, onAdd } = props;
	const workspace = useWorkspace();
	const [isOpen, setIsOpen] = React.useState(false);
	const [name, setName] = React.useState('');
	const [picked, setPicked] = React.useState<TPropertyType | null>(null);
	// A relation's database, `null` until it is picked
	const [relatedTo, setRelatedTo] = React.useState<string | null>(null);
	const isRelating = picked === 'relation' && relatedTo == null;
	const inputRef = React.useRef<HTMLInputElement>(null);
	const offered = PROPERTY_TYPES.filter((t) => types.includes(t.type));
	const needle = name.trim().toLowerCase();
	const pointed =
		needle === '' || picked != null
			? null
			: (offered.find((t) => t.label.toLowerCase().startsWith(needle)) ?? null);
	const matches =
		picked == null
			? existing.filter((e) => needle === '' || e.name.toLowerCase().includes(needle))
			: [];

	const reset = (): void => {
		setIsOpen(false);
		setName('');
		setPicked(null);
		setRelatedTo(null);
	};
	const add = (finalName: string, type: TPropertyType, database = relatedTo): void => {
		reset();
		void onAdd(freeName(taken, finalName), type, database);
	};
	const proposeName = (proposed: string): void => {
		setName(freeName(taken, proposed));
		requestAnimationFrame(() => inputRef.current?.select());
	};
	const pick = (type: TPropertyType): void => {
		if (type === 'relation') {
			setPicked(type);
			return;
		}
		if (name.trim() !== '') {
			add(name.trim(), type);
			return;
		}
		setPicked(type);
		proposeName(offered.find((t) => t.type === type)?.label ?? 'Property');
	};
	const relate = (database: string): void => {
		if (name.trim() !== '') {
			add(name.trim(), 'relation', database);
			return;
		}
		setRelatedTo(database);
		proposeName(workspace.tree.titleOf(database));
	};
	const finish = (): void => {
		if (picked != null && !isRelating) {
			add(name.trim() || (offered.find((t) => t.type === picked)?.label ?? 'Property'), picked);
		} else {
			reset();
		}
	};

	return (
		<Popover
			open={isOpen}
			opener="trigger"
			onOpenChange={(open) => {
				if (open) {
					setIsOpen(true);
				} else {
					finish();
				}
			}}
		>
			<PopoverTrigger render={trigger} />
			<PopoverContent align={align} className="w-(--w-popover) p-(--menu-inset)">
				{isRelating && related != null ? <RelatedTo {...related} onPick={relate} /> : null}
				<div className={cn('flex items-center gap-1.5 p-1', isRelating && 'hidden')}>
					{picked != null ? (
						<PropertyIcon property={{ name, type: picked }} className="ml-1" />
					) : null}
					<Input
						ref={inputRef}
						autoFocus
						value={name}
						placeholder="Property name"
						aria-label={picked != null ? 'Name the new property' : 'New property name'}
						onChange={(e) => setName(e.target.value)}
						onKeyDown={(e) => {
							if (e.key !== 'Enter' || isComposingKey(e)) {
								return;
							}
							e.preventDefault();
							if (picked != null) {
								finish();
							} else {
								pick(pointed?.type ?? 'text');
							}
						}}
					/>
				</div>
				{picked == null ? (
					<>
						{matches.length > 0 ? (
							<>
								<PopoverLabel>Use an existing property</PopoverLabel>
								<div className="grid grid-cols-2 gap-x-1">
									{matches.slice(0, 6).map((e) => (
										<PopoverItem key={e.name} onClick={() => add(e.name, e.type)}>
											<PropertyIcon property={e} />
											<span className="truncate">{e.name}</span>
										</PopoverItem>
									))}
								</div>
							</>
						) : null}
						<PopoverLabel>Select type</PopoverLabel>
						<div className="grid grid-cols-2 gap-x-1">
							{offered.map((t) => (
								<PopoverItem
									key={t.type}
									data-highlighted={pointed?.type === t.type ? '' : undefined}
									onClick={() => pick(t.type)}
								>
									<PropertyIcon property={{ name: t.label, type: t.type }} />
									{t.label}
								</PopoverItem>
							))}
						</div>
					</>
				) : null}
			</PopoverContent>
		</Popover>
	);
};

interface TAddPropertyPopoverProps {
	/** The types to offer, in Notion's order */
	types: readonly TPropertyType[];
	/** Names in use, which a new property's name steps around with " 2" */
	taken: readonly string[];
	/** Properties of the workspace to add as they are, shown as the name is typed */
	existing?: readonly { name: string; type: TPropertyType }[];
	trigger: React.ReactElement;
	align?: 'start' | 'end';
	/** The databases a relation can link to, left out where `types` has none */
	related?: { folder: string; folders: readonly string[] };
	/** `database` is a relation's */
	onAdd: (name: string, type: TPropertyType, database: string | null) => void | Promise<void>;
}
