import { useCompute } from 'feature-react/state';
import { ChevronDown, FileText, Plus } from 'lucide-react';
import React from 'react';
import {
	Button,
	Menu,
	MenuContent,
	MenuGroup,
	MenuItem,
	MenuLabel,
	MenuSeparator,
	MenuTrailing,
	MenuTrigger
} from '@/components';
import { baseName, tryOrTell, useWorkspace } from '../workspace';
import { newRowProperties, type TDatabaseSchema, type TProperty, type TView } from './database';
import { createRow, rowTemplates } from './rows';

/**
 * Notion's New button: a page from the database's default template that opens at once, and a menu of the
 * database's templates beside it
 */
export const NewRowButton: React.FC<TNewRowButtonProps> = (props) => {
	const { folder, schema, properties, view, thisPath = null, onCreated } = props;
	const workspace = useWorkspace();
	const templates = useCompute(workspace.$files, (files) => rowTemplates(files, folder), [folder]);

	const create = async (template?: string | null): Promise<void> => {
		const full = { ...schema, properties };
		const thisTitle = thisPath == null ? null : baseName(thisPath);
		// Such as a template whose frontmatter can't be read
		const isCreated = await tryOrTell("Couldn't add the page", () =>
			createRow(workspace, folder, full, 'Untitled', newRowProperties(full, view, thisTitle), {
				template,
				shouldOpen: true
			})
		);
		if (isCreated) {
			onCreated?.();
		}
		await workspace.versions.refresh();
	};

	return (
		<div className="flex items-center">
			<Button
				variant="solid"
				intent="accent"
				className="rounded-r-none pr-2"
				onClick={() => void create()}
				aria-label={`New page in ${baseName(folder)}`}
			>
				New
			</Button>
			<Menu>
				<MenuTrigger
					render={
						<Button
							variant="solid"
							intent="accent"
							className="ml-px rounded-l-none px-1"
							aria-label="Choose a template"
						/>
					}
				>
					<ChevronDown />
				</MenuTrigger>
				<MenuContent align="end">
					<MenuGroup>
						<MenuLabel>Templates for {baseName(folder)}</MenuLabel>
						{templates.map((name) => (
							<MenuItem key={name} onClick={() => void create(name)}>
								<FileText />
								{name}
								{name === schema.defaultTemplate ? <MenuTrailing>Default</MenuTrailing> : null}
							</MenuItem>
						))}
					</MenuGroup>
					{templates.length > 0 ? <MenuSeparator /> : null}
					<MenuItem onClick={() => void create(null)}>
						<Plus />
						Empty page
					</MenuItem>
				</MenuContent>
			</Menu>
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
	/** The page showing the view, which `contains: this` means */
	thisPath?: string | null;
	onCreated?: () => void;
}
