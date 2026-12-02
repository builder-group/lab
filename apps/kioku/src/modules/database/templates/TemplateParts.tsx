import { useCompute } from 'feature-react/state';
import React from 'react';
import { ArrowLeftIcon, Button, FileIcon, FileTextIcon, PlusIcon } from '@/components';
import { cn } from '@/lib';
import { templatePath, useWorkspace } from '../../workspace';
import { newTemplate, rowTemplates } from './template-actions';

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
			className="mt-3 flex min-h-10 items-center gap-3 rounded-lg bg-[color:color-mix(in_oklch,var(--warning)_18%,transparent)] py-1.5 pr-1.5 pl-3 text-sm"
		>
			<p className="text-base-content min-w-0 flex-1">
				You're editing a template in{' '}
				<span className="font-medium">{workspace.tree.titleOf(database)}</span>
			</p>
			<Button variant="ghost" size="sm" onClick={() => workspace.tabs.open(database)}>
				<ArrowLeftIcon />
				Back
			</Button>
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
	const templates = useCompute(workspace.tree.$files, (files) => rowTemplates(files, folder), [
		folder
	]);
	const hasTemplates = templates.length > 0;

	// Enter continues with an empty page, unless something took it, such as the title, whose Enter goes into the text
	React.useEffect(() => {
		if (!hasTemplates) {
			return;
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
			{templates.map((name) => (
				<PickerRow
					key={name}
					icon={<FileTextIcon />}
					label={workspace.tree.titleOf(templatePath(folder, name))}
					onClick={() => onPick(name)}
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
		<button
			type="button"
			onClick={onClick}
			className={cn(
				'hover:bg-base-content/7 focus-visible:outline-ring-inset -mx-1.5 flex h-8 w-fit min-w-60 items-center gap-2 rounded px-1.5 text-left outline-none [&>svg]:size-(--icon-row)',
				isMuted ? 'text-subtle' : 'text-base-content [&>svg]:text-faint'
			)}
		>
			{icon}
			<span className="truncate">{label}</span>
		</button>
	);
};
