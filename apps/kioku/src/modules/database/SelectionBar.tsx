import React from 'react';
import {
	Button,
	IconButton,
	ListIcon,
	Menu,
	MenuContent,
	MenuItem,
	MenuTrigger,
	Trash2Icon,
	XIcon
} from '@/components';
import type { Row } from '@/environment';
import type { TProperty } from './database';
import { isEditable, PropertyField } from './PropertyField';
import { PropertyIcon } from './PropertyValue';

/**
 * Notion's bar over the table while rows are selected: how many, Set property to give them all one value, Move to
 * Trash, and clearing the selection. A value set here is written to every row as one step for ⌘Z.
 */
export const SelectionBar: React.FC<TSelectionBarProps> = (props) => {
	const { folder, rows, count, properties, onSet, onTrash, onClear } = props;
	const [setting, setSetting] = React.useState<TProperty | null>(null);
	// Relations link rows one by one, so they aren't set for several here
	const settable = properties.filter((p) => isEditable(p) && p.type !== 'relation');
	const [first] = rows;
	const shared = setting == null || first == null ? null : sharedValue(rows, setting.name);
	return (
		<div
			role="toolbar"
			aria-label="Selected pages"
			className="bg-card shadow-card absolute bottom-full left-0 z-[3] mb-1 flex h-8 items-center gap-0.5 rounded-(--radius-card) border-[0.5px] border-(--card-hairline) px-1 text-sm"
		>
			<span className="text-primary px-1.5 font-medium whitespace-nowrap">{count} selected</span>
			{setting != null && first != null ? (
				<div className="flex min-w-(--w-menu-sm) items-center gap-1 px-1">
					<span className="text-muted-foreground-1 whitespace-nowrap">{setting.name}</span>
					<PropertyField
						property={setting}
						value={shared}
						row={{ folder, path: first.path }}
						variant="property"
						isEditing
						onEditingChange={(isEditing) => !isEditing && setSetting(null)}
						onChange={(value) => onSet(rows, setting.name, value)}
						className="h-7 min-w-24 flex-1"
					/>
				</div>
			) : (
				<Menu>
					<MenuTrigger
						render={
							<Button variant="ghost" size="xs">
								<ListIcon />
								Set property
							</Button>
						}
					/>
					<MenuContent className="w-(--w-menu-sm)">
						{settable.map((property) => (
							<MenuItem key={property.name} onClick={() => setSetting(property)}>
								<PropertyIcon property={property} />
								{property.name}
							</MenuItem>
						))}
					</MenuContent>
				</Menu>
			)}
			<IconButton label="Move to Trash" size="xs" onClick={onTrash}>
				<Trash2Icon />
			</IconButton>
			<IconButton label="Clear selection" size="xs" onClick={onClear}>
				<XIcon />
			</IconButton>
		</div>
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
