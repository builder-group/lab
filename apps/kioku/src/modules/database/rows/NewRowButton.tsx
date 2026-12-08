import React from 'react';
import {
	Badge,
	Button,
	ChevronDownIcon,
	CopyIcon,
	EllipsisIcon,
	FileIcon,
	FileTextIcon,
	IconButton,
	Menu,
	MenuContent,
	MenuGroup,
	MenuItem,
	MenuLabel,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
	MenuSubContent,
	MenuSubmenu,
	MenuSubTrigger,
	MenuTrigger,
	PencilIcon,
	PlusIcon,
	RepeatIcon,
	StarIcon,
	Trash2Icon,
	tryOrTell
} from '@/components';
import { cn } from '@/lib';
import { useWorkspace, type TPeriod } from '../../workspace';
import type { TDatabaseSchema, TProperty, TView } from '../database';
import { describeRepeat } from '../templates/repeat';
import { RepeatDialog } from '../templates/RepeatDialog';
import {
	deleteTemplate,
	duplicateTemplate,
	newTemplate,
	useTemplates
} from '../templates/template-actions';
import type { TRepeat } from '../templates/template-settings';
import { useDatabaseSchema } from '../use-database';
import { createRow } from './rows';
import { useOpenRow } from './use-open-row';

/**
 * Notion's New button: a page from the database's default template that opens at once the way the view opens its
 * rows, in the side peek unless the view says otherwise, with the caret in its title. Beside it is the menu of the
 * database's templates. Each has a ⋯ menu to set it as the default, edit, duplicate, delete or repeat it, and
 * "New template" adds one.
 */
export const NewRowButton: React.FC<TNewRowButtonProps> = (props) => {
	const { folder, schema, properties, view, thisPath = null, variant = 'split', onCreated } = props;
	const workspace = useWorkspace();
	const templates = useTemplates(folder);
	// Its own read of database.yaml, so the menu shows a new default or repeat at once, also in a view block
	const { schema: own, editSchema } = useDatabaseSchema(folder);
	// A default just picked counts at once, also for New, until database.yaml is written and read again
	const [pickedDefault, setPickedDefault] = React.useState<{ name: string | null } | null>(null);
	const defaultTemplate =
		pickedDefault != null ? pickedDefault.name : (own?.defaultTemplate ?? null);
	const repeats = own?.repeats ?? [];
	// The repeat whose dialog shows, which takes the place of the menus it was opened from
	const [shownRepeat, setShownRepeat] = React.useState<TRepeat | null>(null);
	const [isMenuOpen, setIsMenuOpen] = React.useState(false);
	// A new row isn't among the view's rows yet, so its peek has none to move between
	const openRow = useOpenRow(view, () => []);
	const showRepeat = (next: TRepeat | null): void => {
		if (next != null) {
			setIsMenuOpen(false);
		}
		setShownRepeat(next);
	};

	// MARK: - Actions

	// The default template when `template` is left out, an empty page for `null`. Like Notion's, a template titled
	// @Today names and dates its page by the day; another one starts it untitled, for the title to be typed.
	const create = async (template?: string | null): Promise<void> => {
		const full = { ...schema, properties };
		const picked = template === undefined ? defaultTemplate : template;
		const title = templates.find((t) => t.name === picked)?.isToday === true ? null : '';
		// Such as a template whose frontmatter can't be read
		const isCreated = await tryOrTell("Couldn't add the page", () =>
			createRow(
				workspace,
				folder,
				full,
				title,
				{ view, thisPath },
				{
					template: picked,
					open: (path) => openRow(path)
				}
			)
		);
		if (isCreated) {
			onCreated?.();
		}
	};

	const setDefault = async (name: string | null): Promise<void> => {
		const picked = { name };
		setPickedDefault(picked);
		await editSchema({ kind: 'setDefaultTemplate', template: name });
		setPickedDefault((current) => (current === picked ? null : current));
	};

	const setRepeat = async (template: string, repeat: TRepeat | null): Promise<void> => {
		await editSchema({ kind: 'setRepeat', template, repeat });
		await workspace.repeats.run();
	};

	// Picking a period opens the settings for it, starting from the template's own when it has that period
	const pickRepeat = (template: string, every: TPeriod): void => {
		const current = repeats.find((r) => r.template === template);
		showRepeat(current?.every === every ? current : { template, every });
	};

	// MARK: - UI

	// Notion's "+" in a narrow column, and its "+ New" under a view whose filters hide every row: a page from the
	// default template, the templates staying in the database
	if (variant === 'outline') {
		return (
			<Button
				variant="outline"
				onClick={() => void create()}
				className="text-subtle text-(length:--content-table)"
			>
				<PlusIcon />
				New
			</Button>
		);
	}
	if (variant === 'icon') {
		return (
			<IconButton
				label={`New page in ${workspace.tree.titleOf(folder)}`}
				onClick={() => void create()}
			>
				<PlusIcon />
			</IconButton>
		);
	}

	return (
		<div className="flex items-center">
			<Button
				variant="solid"
				intent="primary"
				className="rounded-r-none pr-2"
				onClick={() => void create()}
				aria-label={`New page in ${workspace.tree.titleOf(folder)}`}
			>
				New
			</Button>
			<Menu open={isMenuOpen} onOpenChange={setIsMenuOpen}>
				<MenuTrigger
					render={
						<Button
							variant="solid"
							intent="primary"
							className="ml-px rounded-l-none px-1"
							aria-label="Choose a template"
						/>
					}
				>
					<ChevronDownIcon />
				</MenuTrigger>
				<MenuContent align="end" className="min-w-(--w-menu)">
					<MenuGroup>
						<MenuLabel>Templates for {workspace.tree.titleOf(folder)}</MenuLabel>
						{templates.map((template) => {
							const { name } = template;
							const repeat = repeats.find((r) => r.template === name) ?? null;
							return (
								<TemplateRow
									key={name}
									title={template.title}
									icon={<FileTextIcon />}
									isDefault={name === defaultTemplate}
									repeat={repeat}
									onPick={() => void create(name)}
								>
									<MenuItem onClick={() => void setDefault(name === defaultTemplate ? null : name)}>
										<StarIcon />
										{name === defaultTemplate ? 'Remove as default' : 'Set as default'}
									</MenuItem>
									<MenuItem onClick={() => workspace.tabs.open(template.path)}>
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
											Repeat
										</MenuSubTrigger>
										<MenuSubContent>
											<MenuRadioGroup
												value={repeat?.every ?? 'off'}
												onValueChange={(value: TPeriod | 'off') =>
													value === 'off' ? void setRepeat(name, null) : pickRepeat(name, value)
												}
											>
												<MenuRadioItem value="off">Off</MenuRadioItem>
												{PERIODS.map((every) => (
													<MenuRadioItem key={every} value={every}>
														{PERIOD_LABELS[every]}
													</MenuRadioItem>
												))}
											</MenuRadioGroup>
											{repeat != null ? (
												<>
													<MenuSeparator />
													<MenuItem onClick={() => showRepeat(repeat)}>
														{describeRepeat(repeat)}…
													</MenuItem>
												</>
											) : null}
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
							onPick={() => void create(null)}
						>
							<MenuItem disabled={defaultTemplate == null} onClick={() => void setDefault(null)}>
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
				</MenuContent>
			</Menu>
			<RepeatDialog
				template={shownRepeat?.template ?? null}
				initial={shownRepeat}
				onSave={(repeat) => {
					showRepeat(null);
					void setRepeat(repeat.template, repeat);
				}}
				onClose={() => showRepeat(null)}
			/>
		</div>
	);
};

interface TNewRowButtonProps {
	folder: string;
	schema: TDatabaseSchema;
	/** The database's properties and the reverse sides other databases add */
	properties: TProperty[];
	/** The shown view, whose filters the new page gets values for */
	view: TView;
	/** The page showing the view, which `contains: $this` means */
	thisPath?: string | null;
	/**
	 * `split`: New with the templates menu beside it, in a view's toolbar. `icon`: Notion's "+" for a narrow view,
	 * without the menu. `outline`: Notion's outlined "+ New" where a view's filters hide every row.
	 */
	variant?: 'split' | 'icon' | 'outline';
	onCreated?: () => void;
}

const PERIODS: TPeriod[] = ['day', 'week', 'month', 'quarter', 'year'];

const PERIOD_LABELS: Record<TPeriod, string> = {
	day: 'Daily',
	week: 'Weekly',
	month: 'Monthly',
	quarter: 'Quarterly',
	year: 'Yearly'
};

/**
 * A template in the menu: picking it starts a page from it, and its ⋯ opens what can be done with it, beside the
 * row as every submenu sits, so it never covers the template it is about. The ⋯ shows on hover and while its menu is
 * open, like Notion's. Its submenu's trigger lies over the whole row and takes the pointer only at the ⋯, so the
 * submenu is placed from the row and the row stays highlighted while its menu is open, as a Mac's menu keeps the
 * row of an open submenu.
 */
const TemplateRow: React.FC<TTemplateRowProps> = (props) => {
	const { title, icon, isDefault, repeat, onPick, children } = props;
	return (
		<div className="group/template relative flex items-center">
			<MenuItem onClick={onPick} className="min-w-0 flex-1 pr-9">
				{icon}
				<span className="truncate">{title}</span>
				{repeat != null ? (
					<span role="img" aria-label={describeRepeat(repeat)} title={describeRepeat(repeat)}>
						<RepeatIcon className="text-subtle size-(--icon-sm)" />
					</span>
				) : null}
				{isDefault ? (
					<Badge size="xs" variant="tint" className="ml-auto">
						Default
					</Badge>
				) : null}
			</MenuItem>
			<MenuSubmenu>
				<MenuSubTrigger
					openOnHover={false}
					aria-label={`More for ${title}`}
					// Over the row, without the `›` a submenu's row has; only its ⋯ takes the pointer
					className="group/more pointer-events-none absolute inset-0 justify-end pr-1 [&>[data-slot=row-trailing]]:hidden"
				>
					<span
						aria-hidden
						className={cn(
							'hover:bg-fill-hover pointer-events-auto flex size-6 items-center justify-center rounded-(--radius-inline) opacity-0 transition-colors duration-100',
							'group-hover/template:opacity-100 group-data-highlighted/more:opacity-100 group-data-popup-open/more:opacity-100'
						)}
					>
						<EllipsisIcon />
					</span>
				</MenuSubTrigger>
				<MenuSubContent className="min-w-(--w-menu-sm)">{children}</MenuSubContent>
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
