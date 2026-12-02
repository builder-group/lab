import { useCompute } from 'feature-react/state';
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
import {
	baseName,
	isTodayTemplate,
	templatePath,
	titleOf,
	useWorkspace,
	type TPeriod
} from '../../workspace';
import { newRowProperties, type TDatabaseSchema, type TProperty, type TView } from '../database';
import { describeRepeat } from '../templates/repeat';
import { RepeatDialog } from '../templates/RepeatDialog';
import {
	deleteTemplate,
	duplicateTemplate,
	newTemplate,
	rowTemplates
} from '../templates/template-actions';
import { withDefaultTemplate, withRepeat, type TRepeat } from '../templates/template-settings';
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
	const { folder, schema, properties, view, thisPath = null, isCompact = false, onCreated } = props;
	const workspace = useWorkspace();
	const templates = useCompute(workspace.$files, (files) => rowTemplates(files, folder), [folder]);
	// Its own read of database.yaml, so the menu shows a new default or repeat at once, also in an embedded view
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
		const thisTitle = thisPath == null ? null : baseName(thisPath);
		const picked = template === undefined ? defaultTemplate : template;
		const title =
			picked != null && isTodayTemplate(titleOf(templatePath(folder, picked))) ? null : '';
		// Such as a template whose frontmatter can't be read
		const isCreated = await tryOrTell("Couldn't add the page", () =>
			createRow(workspace, folder, full, title, newRowProperties(full, view, thisTitle), {
				template: picked,
				open: (path) => openRow(path)
			})
		);
		if (isCreated) {
			onCreated?.();
		}
	};

	const setDefault = async (name: string | null): Promise<void> => {
		const picked = { name };
		setPickedDefault(picked);
		await editSchema((text) => withDefaultTemplate(text, name));
		setPickedDefault((current) => (current === picked ? null : current));
	};

	const setRepeat = async (template: string, repeat: TRepeat | null): Promise<void> => {
		await editSchema((text) => withRepeat(text, template, repeat));
		await workspace.repeats.run();
	};

	// Picking a period opens the settings for it, starting from the template's own when it has that period
	const pickRepeat = (template: string, every: TPeriod): void => {
		const current = repeats.find((r) => r.template === template);
		showRepeat(current?.every === every ? current : { template, every });
	};

	// MARK: - UI

	// Notion's "+" in a narrow column: a page from the default template, the templates staying in the database
	if (isCompact) {
		return (
			<IconButton label={`New page in ${titleOf(folder)}`} onClick={() => void create()}>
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
				aria-label={`New page in ${titleOf(folder)}`}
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
						<MenuLabel>Templates for {titleOf(folder)}</MenuLabel>
						{templates.map((name) => {
							const repeat = repeats.find((r) => r.template === name) ?? null;
							return (
								<TemplateRow
									key={name}
									title={titleOf(templatePath(folder, name))}
									icon={<FileTextIcon />}
									isDefault={name === defaultTemplate}
									repeat={repeat}
									onPick={() => void create(name)}
								>
									<MenuItem onClick={() => void setDefault(name === defaultTemplate ? null : name)}>
										<StarIcon />
										{name === defaultTemplate ? 'Remove as default' : 'Set as default'}
									</MenuItem>
									<MenuItem onClick={() => workspace.tabs.open(templatePath(folder, name))}>
										<PencilIcon />
										Edit
									</MenuItem>
									<MenuItem onClick={() => void duplicateTemplate(workspace, folder, name)}>
										<CopyIcon />
										Duplicate
									</MenuItem>
									<MenuItem
										intent="error"
										onClick={() => void deleteTemplate(workspace, folder, name)}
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
	/** Notion's "+" for a narrow view, without the templates menu */
	isCompact?: boolean;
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
 * A template in the menu: picking it starts a page from it, and its ⋯ opens what can be done with it. The ⋯ shows
 * on hover and while its menu is open, like Notion's.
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
					className={cn(
						// Without the row's chevron, which a submenu's row has
						'absolute right-1 size-6 justify-center rounded p-0 opacity-0 [&>span]:hidden',
						'group-hover/template:opacity-100 data-highlighted:opacity-100 data-popup-open:opacity-100'
					)}
				>
					<EllipsisIcon className="mx-auto" />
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
