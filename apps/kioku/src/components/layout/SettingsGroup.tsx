import React from 'react';
import { cn } from '@/lib';
import { Card } from './Card';

/** A Settings page's title and the one line under it, Capy's and Notion's */
export const SettingsHeader: React.FC<TSettingsHeaderProps> = (props) => {
	const { title, description, children } = props;
	return (
		<header className="flex items-start gap-6">
			<div className="flex min-w-0 flex-1 flex-col gap-1">
				<h2 className="text-base-content text-xl font-medium">{title}</h2>
				<p className="text-subtle text-sm text-pretty">{description}</p>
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
 * A group of settings: its heading, a line under it when given, and its rows on a card, `SettingRow`s divided by
 * hairlines. The card reaches 16px past the column on each side, so the rows' text lines up under the heading, as
 * Capy's does. It is a size container, so rows can fit their layout to the card. Only a page's one group, such as
 * About's, goes without a heading.
 */
export const SettingsGroup: React.FC<TSettingsGroupProps> = (props) => {
	const { title, description, className, children } = props;
	return (
		<section aria-label={title} className={cn('flex flex-col gap-3', className)}>
			{title != null ? (
				<header className="flex flex-col gap-0.5">
					<h3 className="text-base-content text-base font-medium">{title}</h3>
					{description != null ? (
						<p className="text-subtle text-sm text-pretty">{description}</p>
					) : null}
				</header>
			) : null}
			<Card variant="rows" className="@container -mx-4">
				{children}
			</Card>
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
