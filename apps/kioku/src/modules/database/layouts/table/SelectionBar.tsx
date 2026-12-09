import React from 'react';
import {
	BAR_PRIORITY,
	Button,
	FloatingBar,
	FloatingBarLead,
	ListIcon,
	Popover,
	PopoverContent,
	PopoverTrigger,
	Trash2Icon
} from '@/components';
import type { Row } from '@/environment';
import type { TProperty } from '../../database';
import { PropertyPicker } from '../../filters/FilterBar';
import { isEditable, PropertyField } from '../../properties/PropertyField';

/**
 * The floating bar while rows are selected, Kioku's bar for a selection with its bulk actions: how many, Set
 * property to give them all one value, Move to Trash, and × or Escape to clear the selection. A value set here is
 * written to every row as one step for ⌘Z.
 */
export const SelectionBar: React.FC<TSelectionBarProps> = (props) => {
	const { folder, rows, count, properties, onSet, onTrash, onClear } = props;
	const [setting, setSetting] = React.useState<TProperty | null>(null);
	const [isPicking, setIsPicking] = React.useState(false);
	// Relations link rows one by one, so they aren't set for several here
	const settable = properties.filter((p) => isEditable(p) && p.type !== 'relation');
	const [first] = rows;
	const shared = setting == null || first == null ? null : sharedValue(rows, setting.name);
	return (
		<FloatingBar
			label="Selected pages"
			priority={BAR_PRIORITY.selection}
			onClose={onClear}
			closeLabel="Clear selection"
		>
			<FloatingBarLead>
				<span className="text-base-content font-medium whitespace-nowrap tabular-nums">
					{count} selected
				</span>
			</FloatingBarLead>
			{setting != null && first != null ? (
				<div className="flex min-w-(--w-menu-sm) items-center gap-1 px-1">
					<span className="text-muted whitespace-nowrap">{setting.name}</span>
					<PropertyField
						property={setting}
						value={shared}
						row={{ folder, path: first.path }}
						variant="property"
						isEditing
						onEditingChange={(isEditing) => !isEditing && setSetting(null)}
						onChange={(value) => onSet(rows, setting.name, value)}
						// size: a value's editor in the floating bar, as tall as the bar's own buttons
						className="h-(--h-control-large) min-w-24 flex-1"
					/>
				</div>
			) : (
				// One line per property, its name ending in an ellipsis, and a search over them, as Notion's
				<Popover open={isPicking} onOpenChange={setIsPicking}>
					<PopoverTrigger
						render={
							<Button variant="ghost" className="shrink-0">
								<ListIcon />
								Set property
							</Button>
						}
					/>
					<PopoverContent side="top" className="flex w-(--w-menu) flex-col p-0">
						<PropertyPicker
							properties={settable}
							view={null}
							placeholder="Search…"
							onPick={(name) => {
								setIsPicking(false);
								setSetting(settable.find((p) => p.name === name) ?? null);
							}}
						/>
					</PopoverContent>
				</Popover>
			)}
			<Button variant="ghost" className="shrink-0" onClick={onTrash}>
				<Trash2Icon />
				Move to Trash
			</Button>
		</FloatingBar>
	);
};

interface TSelectionBarProps {
	folder: string;
	/** The selected rows fetched, which a value is written to */
	rows: Row[];
	/** How many rows are selected, also those not fetched */
	count: number;
	properties: TProperty[];
	onSet: (rows: Row[], name: string, value: unknown) => void;
	onTrash: () => void;
	onClear: () => void;
}

// The value the rows have in common, which the editor starts from, else none
function sharedValue(rows: Row[], name: string): unknown {
	const [first, ...rest] = rows.map((row) => JSON.stringify(row.properties[name] ?? null));
	return first != null && rest.every((value) => value === first)
		? (rows[0]?.properties[name] ?? null)
		: null;
}
