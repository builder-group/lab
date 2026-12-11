import React from 'react';
import { Button, ChevronDownIcon, Menu, MenuContent, MenuTrigger } from '@/components';
import { opensPage, PageIcon, useWorkspace } from '../../workspace';
import { useDatabaseSchema } from '../use-database';
import { describeRepeat } from './repeat';
import { RepeatRows, useRepeats } from './RepeatChoice';
import { useTemplates } from './template-actions';

/**
 * Notion's yellow bar across a template's pane, under its header: the database the page is a template of, which its
 * name opens, and how often it makes a page. The template's properties under it are the presets of the rows made from
 * it.
 */
export const TemplateBar: React.FC<{ path: string; database: string }> = (props) => {
	const { path, database } = props;
	const workspace = useWorkspace();
	const template = useTemplates(database).find((t) => t.path === path)?.name ?? null;
	const [isMenuOpen, setIsMenuOpen] = React.useState(false);
	const repeats = useRepeats(useDatabaseSchema(database), () => setIsMenuOpen(false));
	const repeat = template != null ? repeats.repeatOf(template) : null;
	return (
		<div
			role="status"
			className="text-warning-ink sticky top-0 left-0 z-20 flex min-h-(--h-pane-header) shrink-0 items-center justify-center gap-2 bg-[color:color-mix(in_oklab,var(--warning)_18%,var(--base-100))] px-4 text-sm"
		>
			<p className="flex min-w-0 items-center gap-1">
				<span className="truncate">You're editing a template in</span>
				<PageIcon path={database} />
				<Button
					variant="link"
					size="auto"
					className="max-w-60 min-w-0 shrink-0 font-medium underline [--intent-text:currentColor]"
					{...opensPage((target) => {
						workspace.tabs.open(database, target);
						// Where the database is the page under a peek of the template
						if (target === 'current-tab') {
							workspace.peek(null);
						}
					})}
				>
					<span className="truncate">{workspace.tree.titleOf(database)}</span>
				</Button>
			</p>
			<Menu open={isMenuOpen} opener="trigger" onOpenChange={setIsMenuOpen}>
				<MenuTrigger
					isDisabled={template == null}
					render={
						<Button variant="outline" className="border-current/30 [--intent-text:currentColor]">
							{repeat != null ? describeRepeat(repeat) : 'Duplicate every…'}
							<ChevronDownIcon />
						</Button>
					}
				/>
				<MenuContent align="end">
					{template != null ? <RepeatRows template={template} repeats={repeats} /> : null}
				</MenuContent>
			</Menu>
			{repeats.dialog}
		</div>
	);
};
