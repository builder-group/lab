import React from 'react';
import {
	Button,
	CARRIED,
	ChevronDownIcon,
	ChevronUpIcon,
	DROP_LINE,
	PlusIcon,
	TriangleAlertIcon
} from '@/components';
import type { PropertyLink } from '@/environment';
import { cn, counted, isoDay } from '@/lib';
import { parentPath, useWorkspace } from '../../workspace';
import { isComputedType, pageProperties, type TDatabaseSchema } from '../database';
import { lastRowValues, useDatabaseRows, useDatabaseSchemas } from '../use-database';
import { useHeld } from '../use-held';
import { usePointerDrag } from '../use-pointer-drag';
import { hasValue } from './format';
import { PropertyField } from './PropertyField';
import { AddPropertyButton, PropertyName, type TSchemaControls } from './PropertyMenu';
import { useFrontmatterLinks } from './use-frontmatter-links';

/**
 * Notion-style property rows under a page title: the property's icon and muted name, then its value, in 34px rows
 * at the content's property size, then "Add a property" and a hairline rule before the page's text. Their order and
 * the hidden ones are the database's, for every page of it; a line counts the hidden ones and shows them in their
 * place. Stored values come from the page's own frontmatter, so typing shows at once; relations, reverse sides and
 * computed values come from the index.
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
	const [pageOrder, holdOrder] = useHeld(schema.page);
	const listed = React.useMemo(() => {
		const all = pageProperties({ ...schema, page: pageOrder });
		return templateOf != null
			? all.filter(({ property: p }) => p.type === 'relation' || !isComputedType(p.type))
			: all;
	}, [schema, pageOrder, templateOf]);
	const query = React.useMemo(
		() =>
			templateOf != null
				? null
				: {
						folder,
						// By its file, since a slugged file's name isn't its title and titles can repeat
						path,
						filters: [],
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
		listed.flatMap(({ property: { name, type } }) => {
			const link = links[name];
			return type === 'relation' && indexed[name] == null && link != null ? [[name, link]] : [];
		})
	);
	const linked = useFrontmatterLinks(path, unread);

	const rows = listed.map(({ property, visibility }) => {
		const { name } = property;
		// The index may still read what the editor can't, so those values show while editing is off
		const value =
			isComputedType(property.type) || isUnreadable
				? (indexed[name] ?? linked[name] ?? values[name])
				: values[name];
		// A template shows every property, and one being edited stays until it is done, also once emptied
		const isHidden =
			templateOf == null &&
			editing !== name &&
			(visibility === 'hide' || (visibility === 'hide_when_empty' && !hasValue(property, value)));
		return { property, visibility, value, isHidden };
	});
	const hiddenCount = rows.filter((row) => row.isHidden).length;
	const [isUnfolded, setIsUnfolded] = React.useState(false);
	const shown = isUnfolded ? rows : rows.filter((row) => !row.isHidden);

	const listRef = React.useRef<HTMLDivElement>(null);
	// Where a dragged property would go, as a place between the rows shown, 0 before the first
	const [dropAt, setDropAt] = React.useState<number | null>(null);
	const placeAt = (y: number): number =>
		[...(listRef.current?.querySelectorAll('[data-property-row]') ?? [])].filter((row) => {
			const box = row.getBoundingClientRect();
			return box.top + box.height / 2 < y;
		}).length;
	const drag = usePointerDrag<number>({
		isStartedOnItself: true,
		onMove: (_from, _x, y) => setDropAt(placeAt(y)),
		onDrop: (from, _x, y) => {
			setDropAt(null);
			const place = placeAt(y);
			const name = shown[from]?.property.name;
			const dragged = pageOrder.find((p) => p.name === name);
			if (dragged == null || !isMove(from, place)) {
				return;
			}
			// Before the row below it, so hidden properties keep their places among the others
			const next = pageOrder.filter((p) => p !== dragged);
			const below = next.findIndex((p) => p.name === shown[place]?.property.name);
			next.splice(below < 0 ? next.length : below, 0, dragged);
			holdOrder(next);
			void controls?.editSchema({ kind: 'setPageOrder', order: next.map((p) => p.name) });
		},
		onCancel: () => setDropAt(null)
	});
	const from = drag.dragging?.item ?? null;
	const line = from != null && dropAt != null && isMove(from, dropAt) ? dropAt : null;

	return (
		<div ref={listRef} className="kioku-properties mt-4 flex flex-col">
			{isUnreadable ? (
				<p
					className="text-subtle flex h-(--content-property-row) items-center gap-1.5"
					title="Its YAML doesn't parse, so properties can't be edited here. Fix it in the file to edit them again."
				>
					<TriangleAlertIcon className="text-accent size-icon-sm shrink-0" />
					Frontmatter can't be read
				</p>
			) : null}
			{shown.map(({ property, visibility, value }, i) => (
				<div
					key={property.name}
					data-property-row=""
					className={cn(
						'relative flex min-h-(--content-property-row) items-start',
						from === i && CARRIED
					)}
				>
					{line === i || (line === shown.length && i === line - 1) ? (
						<div
							aria-hidden
							data-drop-line=""
							className={cn(
								DROP_LINE,
								'absolute inset-x-0 -ml-1.5',
								line === i ? 'top-0 -translate-y-1/2' : 'bottom-0 translate-y-1/2'
							)}
						/>
					) : null}
					<PropertyName
						folder={folder}
						property={property}
						properties={schema.properties}
						schemas={schemas}
						controls={canEditSchema ? controls : null}
						{...(templateOf == null ? { visibility } : {})}
						drag={{
							start: (event) => drag.start(i, event),
							wasDropped: drag.wasDropped,
							carried: from === i ? drag.dragging : null
						}}
						className="mr-2 -ml-1.5 flex h-(--content-property-row) w-(--content-property-name) shrink-0 items-center gap-1.5 px-1.5 text-(--content-property-label)"
					/>
					<PropertyField
						property={property}
						value={value}
						row={{ folder, path }}
						variant="property"
						readOnly={readOnly || isUnreadable}
						isEditing={editing === property.name}
						onEditingChange={(isEditing) => setEditing(isEditing ? property.name : null)}
						onChange={(next) => onChange(property.name, next)}
						className="hover:bg-fill-hover min-h-(--content-property-row) min-w-0 flex-1 flex-wrap gap-y-1 rounded px-2 py-1"
					/>
				</div>
			))}
			{canEditSchema && controls != null && (isUnfolded || hiddenCount === 0) ? (
				<AddPropertyButton
					folder={folder}
					properties={schema.properties}
					schemas={schemas}
					editSchema={controls.editSchema}
					trigger={
						<Button variant="ghost" size="auto" className={FOOT_LINE}>
							<PlusIcon className="size-icon-sm" />
							Add a property
						</Button>
					}
				/>
			) : null}
			{hiddenCount > 0 ? (
				<Button
					variant="ghost"
					size="auto"
					aria-expanded={isUnfolded}
					onClick={() => setIsUnfolded(!isUnfolded)}
					className={FOOT_LINE}
				>
					{isUnfolded ? (
						<ChevronUpIcon className="size-icon-sm" />
					) : (
						<ChevronDownIcon className="size-icon-sm" />
					)}
					{isUnfolded
						? `Hide ${counted(hiddenCount, 'property', 'properties')}`
						: `${hiddenCount} more ${hiddenCount === 1 ? 'property' : 'properties'}`}
				</Button>
			) : null}
			{/* Notion's rule between the properties and the page's text, with 16px either side */}
			<div role="separator" className="border-separator my-4 border-t-[0.5px]" />
		</div>
	);
};

// Notion's quiet lines under the properties
const FOOT_LINE = 'text-subtle -mx-1.5 flex h-(--content-property-row) px-1.5';

/** Whether a row dropped at `place`, a place between the rows, moves from `from` */
function isMove(from: number, place: number): boolean {
	return place !== from && place !== from + 1;
}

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
