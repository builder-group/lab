import React from 'react';
import { Button, FileIcon, FileTextIcon, NavButton, PlusIcon } from '@/components';
import { useWhileShown } from '@/hooks';
import { cn } from '@/lib';
import { useWorkspace } from '../../workspace';
import { newTemplate, useTemplates } from './template-actions';

/**
 * Notion's banner on a template's page: what it is a template of, and Back to the database. The template's
 * properties under it are the presets of the rows made from it.
 */
export const TemplateBanner: React.FC<{ database: string }> = (props) => {
	const { database } = props;
	const workspace = useWorkspace();
	return (
		<div
			role="status"
			// size: a banner with a button at its end, the button's height and the banner's padding
			className="mt-3 flex min-h-10 items-center gap-3 rounded-(--radius-card) bg-[color:color-mix(in_oklab,var(--warning)_18%,transparent)] py-1.5 pr-1.5 pl-3 text-sm"
		>
			<p className="text-base-content min-w-0 flex-1">
				You're editing a template in{' '}
				<span className="font-medium">{workspace.tree.titleOf(database)}</span>
			</p>
			<NavButton
				title="Back"
				label={`Back to ${workspace.tree.titleOf(database)}`}
				onClick={() => workspace.tabs.open(database)}
			/>
		</div>
	);
};

/**
 * Notion's choice on an empty row page: continue with an empty page, or start it from one of the database's
 * templates. Shows only while the database has templates; the page puts it aside once the person goes into its text.
 */
export const TemplatePicker: React.FC<TTemplatePickerProps> = (props) => {
	const { folder, onPick, onEmpty } = props;
	const workspace = useWorkspace();
	const templates = useTemplates(folder);
	const hasTemplates = templates.length > 0;

	// Enter continues with an empty page, unless something took it, such as the title, whose Enter goes into the text;
	// not in a tab kept hidden
	useWhileShown(() => {
		if (!hasTemplates) {
			return undefined;
		}
		const onKey = (event: KeyboardEvent): void => {
			const target = event.target instanceof Element ? event.target : null;
			const isElsewhere = target?.closest('button, [role="dialog"], [role="menu"]') != null;
			if (event.key === 'Enter' && !event.defaultPrevented && !isElsewhere) {
				onEmpty();
			}
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [hasTemplates, onEmpty]);

	if (!hasTemplates) {
		return null;
	}
	return (
		<section aria-label="Start from a template" className="mb-2 flex flex-col gap-px">
			<p className="text-subtle mb-1 text-sm">
				Press Enter to continue with an empty page, or pick a template
			</p>
			<PickerRow icon={<FileIcon />} label="Empty page" onClick={onEmpty} />
			{templates.map((template) => (
				<PickerRow
					key={template.name}
					icon={<FileTextIcon />}
					label={template.title}
					onClick={() => onPick(template.name)}
				/>
			))}
			<PickerRow
				icon={<PlusIcon />}
				label="New template"
				isMuted
				onClick={() => void newTemplate(workspace, folder)}
			/>
		</section>
	);
};

interface TTemplatePickerProps {
	/** The database the page is a row of */
	folder: string;
	onPick: (template: string) => void;
	onEmpty: () => void;
}

const PickerRow: React.FC<{
	icon: React.ReactNode;
	label: string;
	isMuted?: boolean;
	onClick: () => void;
}> = (props) => {
	const { icon, label, isMuted = false, onClick } = props;
	return (
		<Button
			variant="bare"
			size="auto"
			onClick={onClick}
			className={cn(
				// size: a template's line at the page's row, 32, `--row-h`, a button that bleeds into the list's inset
				'hover:bg-fill-hover focus-visible:outline-ring-inset -mx-1.5 flex h-(--h-row-lg) min-w-60 justify-start gap-2 px-1.5 text-left [&>svg]:size-(--icon-row)',
				isMuted ? 'text-subtle hover:text-subtle' : 'text-base-content [&>svg]:text-faint'
			)}
		>
			{icon}
			<span className="truncate">{label}</span>
		</Button>
	);
};
