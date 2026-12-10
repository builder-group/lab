import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Avatar,
	copyText,
	FolderOpenIcon,
	GitBranchIcon,
	ListTodoIcon,
	Menu,
	MenuContent,
	MenuFoot,
	MenuFootLink,
	MenuItem,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
	MenuSubContent,
	MenuSubmenu,
	MenuSubTrigger,
	MenuTrigger,
	Row,
	toasts,
	Tooltip,
	Trash2Icon,
	tryOrTell
} from '@/components';
import { appConfig, commands, openLink } from '@/environment';
import { BUILD, folderName } from '@/lib';
import { useWorkspace } from '../../workspace';
import { BranchChip } from '../backup/BackupBadge';
import type { ShellCx } from '../ShellCx';

/**
 * The workspace's menu at the bottom of the sidebar, Notion's workspace switcher: the workspace's icon and name, the
 * other workspaces opened lately to switch to, the list Home shows as cards, and the few actions on the whole workspace
 * that have no place of their own, Trash and a branch, then the app's version and commit at its foot, copied on a
 * click. Everything set once, the backup, agents, an import and the folder, is in Settings, making a sample is Home's,
 * and closing the workspace, which is rare, the File menu's and ⌘K's. It names the branch only off the main one.
 */
export const WorkspaceMenu: React.FC<TWorkspaceMenuProps> = (props) => {
	const { shell, recent, onOpen, onSwitch } = props;
	const workspace = useWorkspace();
	const sync = useFeatureState(workspace.versions.$sync);
	// Named only off the main branch, so the usual case shows nothing about git
	const branch = sync.isDefaultBranch ? null : sync.branch;
	const name = useFeatureState(workspace.tree.$name);
	const [branches, setBranches] = React.useState<string[]>([]);
	// The workspace menu brings the setup row back while it is put away with steps left
	const hasSetupLeft = useCompute(shell.setup.$state, (state) => state.open.length > 0);
	const isSetupRestorable = useFeatureState(shell.setup.$isDismissed) && hasSetupLeft;
	return (
		<Menu
			onOpenChange={(isOpen) => {
				if (isOpen) {
					void commands.branches(workspace.root).then(setBranches, () => setBranches([]));
				}
			}}
		>
			{/* The workspace's mark alone, so the bar keeps room for the modes; its name shows on hover and heads the menu */}
			<Tooltip content={name} side="top">
				<MenuTrigger
					aria-label={name}
					className="hover:bg-fill-hover data-popup-open:bg-fill-pressed focus-visible:outline-ring-inset flex size-(--control-h) shrink-0 items-center justify-center rounded transition-colors duration-100 outline-none select-none"
				>
					<Avatar name={name} size="regular" />
				</MenuTrigger>
			</Tooltip>
			{branch != null ? <BranchChip branch={branch} /> : null}
			<MenuContent side="top" align="start" className="w-(--w-menu)">
				{/*
				 * The workspaces as Notion's switcher lists them, one row each at the menu's height: the open one first,
				 * checked and not a row to choose, then the others opened lately on this device
				 */}
				<Row isChecked className="font-semibold">
					<Avatar name={name} size="mini" />
					<span className="truncate">{name}</span>
				</Row>
				{recent.map((path) => {
					const folder = folderName(path);
					return (
						<MenuItem key={path} title={path} onClick={() => onOpen(path)}>
							<Avatar name={folder} size="mini" />
							<span className="truncate">{folder}</span>
						</MenuItem>
					);
				})}
				<MenuSeparator />
				<MenuItem onClick={onSwitch}>
					<FolderOpenIcon />
					Open another workspace…
				</MenuItem>
				{branches.length > 1 ? <BranchMenu branches={branches} /> : null}
				{isSetupRestorable ? (
					<MenuItem
						onClick={() => {
							shell.setup.restore();
							shell.showMode('pages');
						}}
					>
						<ListTodoIcon />
						Finish setting up
					</MenuItem>
				) : null}
				{/* A rare action, as Notion keeps Trash at its sidebar's foot */}
				<MenuItem onClick={() => shell.openTrash()}>
					<Trash2Icon />
					Trash
				</MenuItem>
				<MenuSeparator />
				{/*
				 * Which Kioku this is, its version and the commit it was built from, copied on a click for a report, and the
				 * license it comes under; Settings › About has the rest
				 */}
				<MenuFoot>
					<MenuFootLink
						title="Copy the version"
						onClick={() => void copyText(BUILD, 'the version')}
					>
						v{BUILD}
					</MenuFootLink>
					<span aria-hidden>·</span>
					<MenuFootLink onClick={() => openLink('url', appConfig.links.license)}>
						License
					</MenuFootLink>
				</MenuFoot>
			</MenuContent>
		</Menu>
	);
};

/**
 * Switching branch, shown only once the workspace has more than one. Only versions move between branches, so edits
 * not in a version yet are saved as one first, when the person says so.
 */
const BranchMenu: React.FC<{ branches: string[] }> = (props) => {
	const { branches } = props;
	const { versions } = useWorkspace();
	const current = useFeatureState(versions.$sync).branch;

	const switchTo = (branch: string): void => {
		if (branch === current) {
			return;
		}
		if (!versions.$changes.get().length) {
			void tryOrTell(`Couldn't switch to ${branch}`, () => versions.switchBranch(branch));
			return;
		}
		toasts.add({
			title: `Switch to ${branch}?`,
			description: "Your edits aren't in a version yet.",
			actionProps: {
				children: 'Save a version and switch',
				onClick: () =>
					void tryOrTell(`Couldn't switch to ${branch}`, () => versions.switchBranch(branch, true))
			}
		});
	};

	return (
		<MenuSubmenu>
			<MenuSubTrigger>
				<GitBranchIcon />
				Branch
			</MenuSubTrigger>
			<MenuSubContent>
				<MenuRadioGroup value={current} onValueChange={(branch: string) => switchTo(branch)}>
					{branches.map((branch) => (
						<MenuRadioItem key={branch} value={branch} closeOnClick>
							<span className="truncate">{branch}</span>
						</MenuRadioItem>
					))}
				</MenuRadioGroup>
			</MenuSubContent>
		</MenuSubmenu>
	);
};

interface TWorkspaceMenuProps {
	shell: ShellCx;
	/** The other workspaces opened lately on this device, newest first */
	recent: string[];
	onOpen: (path: string) => void;
	/** Chooses another folder to open */
	onSwitch: () => void;
}
