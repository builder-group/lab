import React from 'react';
import {
	Badge,
	CopyIcon,
	EllipsisIcon,
	FileIcon,
	FileTextIcon,
	IconButton,
	MenuGroup,
	MenuItem,
	MenuLabel,
	MenuSeparator,
	MenuSubContent,
	MenuSubmenu,
	MenuSubTrigger,
	PencilIcon,
	PlusIcon,
	RepeatIcon,
	SplitButton,
	StarIcon,
	Trash2Icon
} from '@/components';
import { useWorkspace } from '../../workspace';
import type { TDatabaseSchema } from '../database';
import { describeRepeat } from '../templates/repeat';
import { PERIOD_LABELS, RepeatRows, useRepeats } from '../templates/RepeatChoice';
import {
	deleteTemplate,
	duplicateTemplate,
	editTemplate,
	newTemplate,
	useTemplates
} from '../templates/template-actions';
import type { TRepeat } from '../templates/template-settings';
import { useDatabaseSchema } from '../use-database';

/**
 * Notion's New button: a page from the database's default template that opens at once the way the view opens its
 * rows, in the side peek unless the view says otherwise, with the caret in its title. Beside it is the menu of the
 * database's templates. Each has a ⋯ menu to set it as the default, edit, duplicate, delete or repeat it, and
 * "New template" adds one.
 */
export const NewRowButton: React.FC<TNewRowButtonProps> = (props) => {
	const { folder, schema, variant = 'split', onNew } = props;
	const workspace = useWorkspace();
	const templates = useTemplates(folder);
	// The database as the store has it, so the menu shows a new default or repeat at once, also in a view block
	const database = useDatabaseSchema(folder);
	const { schema: own, editSchema } = database;
	// A default just picked counts at once, also for New, until database.yaml is written and read again
	const [pickedDefault, setPickedDefault] = React.useState<{ name: string | null } | null>(null);
	// Until its own read answers, the view's schema says which is the default
	const defaultTemplate =
		pickedDefault != null ? pickedDefault.name : ((own ?? schema).defaultTemplate ?? null);
	const [isMenuOpen, setIsMenuOpen] = React.useState(false);
	const repeats = useRepeats(database, () => setIsMenuOpen(false));

	// MARK: - Actions

	const setDefault = async (name: string | null): Promise<void> => {
		const picked = { name };
		setPickedDefault(picked);
		await editSchema({ kind: 'setDefaultTemplate', template: name });
		setPickedDefault((current) => (current === picked ? null : current));
	};

	// MARK: - UI

	// Notion's "+" in a narrow column
	if (variant === 'icon') {
		return (
			<IconButton
				label={`New page in ${workspace.tree.titleOf(folder)}`}
				onClick={() => onNew(defaultTemplate)}
			>
				<PlusIcon />
			</IconButton>
		);
	}

	return (
		<>
			<SplitButton
				onClick={() => onNew(defaultTemplate)}
				aria-label={`New page in ${workspace.tree.titleOf(folder)}`}
				menuLabel="Choose a template"
				menuClassName="min-w-(--w-menu)"
				isMenuOpen={isMenuOpen}
				onMenuOpenChange={setIsMenuOpen}
				menu={
					<>
						<MenuGroup>
							<MenuLabel>Templates for {workspace.tree.titleOf(folder)}</MenuLabel>
							{templates.map((template) => {
								const { name } = template;
								const repeat = repeats.repeatOf(name);
								return (
									<TemplateRow
										key={name}
										title={template.title}
										icon={<FileTextIcon />}
										isDefault={name === defaultTemplate}
										repeat={repeat}
										onPick={() => onNew(name)}
									>
										<MenuItem
											onClick={() => void setDefault(name === defaultTemplate ? null : name)}
										>
											<StarIcon />
											{name === defaultTemplate ? 'Remove as default' : 'Set as default'}
										</MenuItem>
										<MenuItem onClick={() => editTemplate(workspace, template.path)}>
											<PencilIcon />
											Edit
										</MenuItem>
										<MenuItem onClick={() => void duplicateTemplate(workspace, template)}>
											<CopyIcon />
											Duplicate
										</MenuItem>
										<MenuItem
											intent="error"
											onClick={() => void deleteTemplate(workspace, folder, template)}
										>
											<Trash2Icon />
											Delete
										</MenuItem>
										<MenuSeparator />
										<MenuSubmenu>
											<MenuSubTrigger value={repeat == null ? 'Off' : PERIOD_LABELS[repeat.every]}>
												<RepeatIcon />
												Duplicate every…
											</MenuSubTrigger>
											<MenuSubContent>
												<RepeatRows template={name} repeats={repeats} />
											</MenuSubContent>
										</MenuSubmenu>
									</TemplateRow>
								);
							})}
							<TemplateRow
								title="Empty page"
								icon={<FileIcon />}
								isDefault={defaultTemplate == null}
								repeat={null}
								onPick={() => onNew(null)}
							>
								<MenuItem
									isDisabled={defaultTemplate == null}
									onClick={() => void setDefault(null)}
								>
									<StarIcon />
									Set as default
								</MenuItem>
							</TemplateRow>
						</MenuGroup>
						<MenuSeparator />
						<MenuItem onClick={() => void newTemplate(workspace, folder)}>
							<PlusIcon />
							New template
						</MenuItem>
					</>
				}
			>
				New
			</SplitButton>
			{repeats.dialog}
		</>
	);
};

interface TNewRowButtonProps {
	folder: string;
	schema: TDatabaseSchema;
	/**
	 * `split`: New with the templates menu beside it, in a view's toolbar. `icon`: Notion's "+" for a narrow view,
	 * without the menu.
	 */
	variant?: 'split' | 'icon';
	/** Makes a page from a template, by name, `null` for an empty page */
	onNew: (template: string | null) => void;
}

/**
 * A template in the menu: picking it starts a page from it, and its ⋯ opens what can be done with it, beside the
 * row as every submenu sits, so it never covers the template it is about. The ⋯ shows on hover and while its menu is
 * open, like Notion's, and the row stays highlighted while the ⋯ is highlighted or its menu is open, as a Mac's menu
 * keeps the row of an open submenu.
 */
const TemplateRow: React.FC<TTemplateRowProps> = (props) => {
	const { title, icon, isDefault, repeat, onPick, children } = props;
	const rowRef = React.useRef<HTMLDivElement>(null);
	return (
		<div ref={rowRef} className="group/template relative flex items-center">
			<MenuItem
				onClick={onPick}
				className="group-has-[[data-highlighted]]/template:bg-fill-hover group-has-[[data-popup-open]]/template:bg-fill-hover min-w-0 flex-1 pr-9"
			>
				{icon}
				<span className="truncate">{title}</span>
				{repeat != null ? (
					<span role="img" aria-label={describeRepeat(repeat)} title={describeRepeat(repeat)}>
						<RepeatIcon className="text-subtle size-icon-sm" />
					</span>
				) : null}
				{isDefault ? (
					<Badge size="mini" variant="tint" className="ml-auto">
						Default
					</Badge>
				) : null}
			</MenuItem>
			<MenuSubmenu>
				<MenuSubTrigger
					openOnHover={false}
					aria-label={`More for ${title}`}
					// The ⋯ at the row's end, without the `›` a submenu's row has
					className="absolute inset-y-0 right-1 my-auto size-(--row-h) justify-center px-0 opacity-0 group-hover/template:opacity-100 data-highlighted:opacity-100 data-popup-open:opacity-100 [&>[data-slot=row-trailing]]:hidden"
				>
					<EllipsisIcon />
				</MenuSubTrigger>
				<MenuSubContent anchor={rowRef} className="min-w-(--w-menu-sm)">
					{children}
				</MenuSubContent>
			</MenuSubmenu>
		</div>
	);
};

interface TTemplateRowProps {
	/** The template's title, which the menu shows */
	title: string;
	icon: React.ReactNode;
	isDefault: boolean;
	repeat: TRepeat | null;
	onPick: () => void;
	/** The ⋯ menu's rows */
	children: React.ReactNode;
}
