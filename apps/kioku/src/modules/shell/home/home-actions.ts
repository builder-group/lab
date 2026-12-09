import { CompassIcon, FileInputIcon, FolderOpenIcon, PlusIcon, type TIcon } from '@/components';
import type { THomeActions } from './Home';

/** The ways to start a workspace, one list for Home's rows and ⌘K on Home */
export const HOME_ACTIONS: THomeAction[] = [
	{
		id: 'new-workspace',
		icon: PlusIcon,
		title: 'New workspace…',
		detail: 'Start in an empty folder',
		run: (home) => home.onNewWorkspace()
	},
	{
		id: 'open-folder',
		icon: FolderOpenIcon,
		title: 'Open folder…',
		detail: 'Use a folder of Markdown files',
		run: (home) => home.onOpenFolder()
	},
	{
		id: 'import',
		icon: FileInputIcon,
		title: 'Import from Notion…',
		detail: 'Bring your pages and databases over',
		run: (home) => home.onImport()
	},
	{
		id: 'tour',
		icon: CompassIcon,
		title: 'Take the tour',
		detail: 'Try Kioku in a sample workspace',
		run: (home) => home.onTour()
	}
];

export interface THomeAction {
	id: string;
	icon: TIcon;
	/** Verb first */
	title: string;
	/** What it does, in a few words */
	detail: string;
	run: (home: THomeActions) => void;
}
