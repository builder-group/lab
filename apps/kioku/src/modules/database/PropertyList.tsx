import { TriangleAlert } from 'lucide-react';
import React from 'react';
import { baseName, parentPath } from '../workspace';
import { COMPUTED_TYPES, localDate, reverseProperties, type TDatabaseSchema } from './database';
import { PropertyField } from './PropertyField';
import { PropertyIcon } from './PropertyValue';
import { useDatabaseRows, useDatabaseSchemas } from './use-database';

/**
 * Notion-style property rows under a page title. Stored values come from the page's own frontmatter, so typing
 * shows at once; relations, reverse sides and computed values come from the index.
 */
export const PropertyList: React.FC<TPropertyListProps> = (props) => {
	const { path, schema, values, readOnly, isUnreadable = false, onChange } = props;
	const folder = parentPath(path);
	const schemas = useDatabaseSchemas();
	const [editing, setEditing] = React.useState<string | null>(null);
	const properties = React.useMemo(
		() => [...schema.properties, ...reverseProperties(folder, schemas)],
		[schema, folder, schemas]
	);
	const query = React.useMemo(
		() => ({
			folder,
			filters: [{ property: null, op: 'is' as const, value: baseName(path) }],
			sorts: [],
			groupBy: null,
			limit: 1,
			this: null,
			today: localDate(new Date())
		}),
		[folder, path]
	);
	const { page } = useDatabaseRows(query);
	const indexed = page?.rows[0]?.properties ?? {};

	return (
		<div className="mt-4 flex flex-col gap-0.5">
			{isUnreadable ? (
				<p
					className="text-muted-foreground-2 flex h-8 items-center gap-1.5 text-sm"
					title="Its YAML doesn't parse, so properties can't be edited here. Fix it in the file to edit them again."
				>
					<TriangleAlert className="text-attention size-3.5 shrink-0" />
					Frontmatter can't be read
				</p>
			) : null}
			{properties.map((property) => {
				const isComputed = COMPUTED_TYPES.has(property.type);
				// The index may still read what the editor can't, so those values show while editing is off
				const value =
					isComputed || isUnreadable
						? (indexed[property.name] ?? values[property.name])
						: values[property.name];
				return (
					<div key={property.name} className="flex min-h-8 items-start">
						<div className="text-muted-foreground-2 flex h-8 w-40 shrink-0 items-center gap-1.5 pr-2 text-sm">
							<PropertyIcon property={property} />
							<span className="truncate">{property.name}</span>
						</div>
						<PropertyField
							property={property}
							value={value}
							row={{ folder, path }}
							schemas={schemas}
							variant="property"
							readOnly={readOnly || isUnreadable}
							isEditing={editing === property.name}
							onEditingChange={(isEditing) => setEditing(isEditing ? property.name : null)}
							onChange={(next) => onChange(property.name, next)}
							className="hover:bg-secondary min-h-8 min-w-0 flex-1 flex-wrap gap-y-1 rounded-md px-2 py-1"
						/>
					</div>
				);
			})}
		</div>
	);
};

interface TPropertyListProps {
	/** The page, a row of the database in its folder */
	path: string;
	schema: TDatabaseSchema;
	/** The page's frontmatter */
	values: Record<string, unknown>;
	readOnly: boolean;
	/** The frontmatter doesn't parse: properties show read-only, so a write never drops its keys */
	isUnreadable?: boolean;
	onChange: (name: string, value: unknown) => void;
}
