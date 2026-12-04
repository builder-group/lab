import React from 'react';
import { PlusIcon, TriangleAlertIcon } from '@/components';
import type { PropertyLink } from '@/environment';
import { isoDay } from '@/lib';
import { baseName, parentPath, useWorkspace } from '../../workspace';
import { allProperties, isComputedType, type TDatabaseSchema } from '../database';
import { lastRowValues, useDatabaseRows, useDatabaseSchemas } from '../use-database';
import { PropertyField } from './PropertyField';
import { AddPropertyButton, PropertyName, type TSchemaControls } from './PropertyMenu';
import { PropertyIcon } from './PropertyValue';
import { useFrontmatterLinks } from './use-frontmatter-links';

/**
 * Notion-style property rows under a page title: the property's icon and muted name, then its value, in 34px rows
 * at the content's property size, then "Add a property" and a hairline rule before the page's text. Stored values
 * come from the page's own frontmatter, so typing shows at once; relations, reverse sides and computed values come
 * from the index.
 */
export const PropertyList: React.FC<TPropertyListProps> = (props) => {
	const {
		path,
		schema,
		values,
		links,
		readOnly,
		isUnreadable = false,
		onChange,
		controls = null,
		templateOf = null
	} = props;
	const folder = templateOf ?? parentPath(path);
	const workspace = useWorkspace();
	const schemas = useDatabaseSchemas();
	const [editing, setEditing] = React.useState<string | null>(null);
	const canEditSchema = controls != null && !readOnly && !isUnreadable;
	// A template presets what rows store, its relations' links from either side included, as Notion's do, which a
	// template holds itself; computed values belong to each row
	const properties = React.useMemo(
		() =>
			templateOf != null
				? allProperties(schema).filter((p) => p.type === 'relation' || !isComputedType(p.type))
				: allProperties(schema),
		[schema, templateOf]
	);
	const query = React.useMemo(
		() =>
			templateOf != null
				? null
				: {
						folder,
						filters: [{ property: null, op: 'is' as const, value: baseName(path) }],
						sorts: [],
						groupBy: null,
						limit: 1,
						this: null,
						today: isoDay(new Date())
					},
		[folder, path, templateOf]
	);
	const { page, isStale } = useDatabaseRows(query);
	// Until this row's own query answers, the values a view last fetched for it, so the peek moving to the next row
	// shows its formulas with it rather than "Empty" or the row before's
	const indexed =
		(isStale ? null : page?.rows[0]?.properties) ?? lastRowValues(workspace, path) ?? {};
	// Relations the index hasn't read yet, from the page's own links, read again only when they change
	const unread = Object.fromEntries(
		properties
			.filter((p) => p.type === 'relation' && indexed[p.name] == null && links[p.name] != null)
			.map((p) => [p.name, links[p.name] ?? []])
	);
	const linked = useFrontmatterLinks(path, unread);

	return (
		<div className="kioku-properties mt-4 flex flex-col">
			{isUnreadable ? (
				<p
					className="text-subtle flex h-(--content-property-row) items-center gap-1.5"
					title="Its YAML doesn't parse, so properties can't be edited here. Fix it in the file to edit them again."
				>
					<TriangleAlertIcon className="text-accent size-(--icon-sm) shrink-0" />
					Frontmatter can't be read
				</p>
			) : null}
			{properties.map((property) => {
				const isComputed = isComputedType(property.type);
				// The index may still read what the editor can't, so those values show while editing is off
				const stored = values[property.name];
				const value =
					isComputed || isUnreadable
						? (indexed[property.name] ?? linked[property.name] ?? stored)
						: stored;
				return (
					<div key={property.name} className="flex min-h-(--content-property-row) items-start">
						<PropertyName
							folder={folder}
							property={property}
							properties={schema.properties}
							schemas={schemas}
							controls={canEditSchema ? controls : null}
							className="mr-2 -ml-1.5 flex h-(--content-property-row) w-(--content-property-name) shrink-0 items-center gap-1.5 px-1.5 text-(--content-property-label)"
						>
							<PropertyIcon property={property} />
							<span className="truncate">{property.name}</span>
						</PropertyName>
						<PropertyField
							property={property}
							value={value}
							row={{ folder, path }}
							variant="property"
							readOnly={readOnly || isUnreadable}
							isEditing={editing === property.name}
							onEditingChange={(isEditing) => setEditing(isEditing ? property.name : null)}
							onChange={(next) => onChange(property.name, next)}
							className="hover:bg-base-content/5 mt-px min-h-(--h-row-lg) min-w-0 flex-1 flex-wrap gap-y-1 rounded px-2 py-1"
						/>
					</div>
				);
			})}
			{canEditSchema && controls != null ? (
				<AddPropertyButton
					folder={folder}
					properties={schema.properties}
					schemas={schemas}
					editSchema={controls.editSchema}
					trigger={
						<button
							type="button"
							className="text-subtle hover:bg-base-content/5 data-popup-open:bg-base-content/5 -mx-1.5 flex h-(--content-property-row) w-fit items-center gap-1.5 rounded px-1.5"
						>
							<PlusIcon className="size-(--icon-sm)" />
							Add a property
						</button>
					}
				/>
			) : null}
			{/* Notion's rule between the properties and the page's text, with 16px either side */}
			<div role="separator" className="border-base-content/11 my-4 border-t-[0.5px]" />
		</div>
	);
};

interface TPropertyListProps {
	/** The page, a row of the database in its folder */
	path: string;
	schema: TDatabaseSchema;
	/** The page's frontmatter */
	values: Record<string, unknown>;
	/** The page links in its frontmatter's values, `PageFile.links` */
	links: Record<string, PropertyLink[]>;
	readOnly: boolean;
	/** The frontmatter doesn't parse: properties show read-only, so a write never drops its keys */
	isUnreadable?: boolean;
	onChange: (name: string, value: unknown) => void;
	/** For a template: the database whose rows it presets, so only stored values show, as presets */
	templateOf?: string | null;
	/** Changes the database's `database.yaml`, for Add a property and a property's menu; leave out to offer neither */
	controls?: TSchemaControls | null;
}
