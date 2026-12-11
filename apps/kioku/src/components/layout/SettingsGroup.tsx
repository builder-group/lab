import React from 'react';
import { cn } from '../lib';

/** A Settings page's title and the one line under it, Capy's and Notion's */
export const SettingsHeader: React.FC<TSettingsHeaderProps> = (props) => {
	const { title, description, children } = props;
	return (
		<header className="flex items-start gap-6">
			<div className="flex min-w-0 flex-1 flex-col gap-1">
				<h2 className="text-base-content text-xl font-medium">{title}</h2>
				<p className="text-muted text-sm text-pretty">{description}</p>
			</div>
			{children}
		</header>
	);
};

export interface TSettingsHeaderProps {
	title: string;
	description: string;
	/** A control for the whole page, on the right, such as Components' theme */
	children?: React.ReactNode;
}

/**
 * A group of settings, System Settings': its heading, 13/16 bold, 10px above a borderless card on the group fill with
 * radius 12, its line in `muted`, its rows `SettingRow`s divided by hairlines inset 10px. The card is a size
 * container, so rows can fit their layout to it. Only a page's one group, such as About's, goes without a heading.
 */
export const SettingsGroup: React.FC<TSettingsGroupProps> = (props) => {
	const { title, description, className, children } = props;
	return (
		<section aria-label={title} className={cn('flex flex-col gap-2.5', className)}>
			{title != null ? (
				<header className="flex flex-col gap-0.5 px-2.5">
					<h3 className="text-base-content text-sm font-bold">{title}</h3>
					{description != null ? (
						<p className="text-muted text-xs text-pretty">{description}</p>
					) : null}
				</header>
			) : null}
			<div
				data-slot="settings-group"
				className="bg-fill-group @container flex flex-col rounded-(--radius-group)"
			>
				{children}
			</div>
		</section>
	);
};

export interface TSettingsGroupProps {
	/** A noun for what its rows set, "Appearance" */
	title?: string;
	/** One line on the group, where its heading needs one */
	description?: string;
	className?: string;
	children: React.ReactNode;
}
