import React from 'react';
import { Avatar, avatarTile, cn, type TAvatarSize, type TIcon } from '@/components';
import type { AppInfo } from '@/environment';

/**
 * An app's mark, as a Mac app's icon or a Shopify app's: its image, its emoji on a quiet tile, or, without either, the
 * first letter of its name as an avatar's monogram, all on the avatar's tile at `size`, so the three line up wherever
 * the app shows: Settings › Apps, its page, a block waiting for an OK, and the `/` menu, where `mini` draws an emoji
 * without its tile, as a row's icon.
 */
export const AppMark: React.FC<TAppMarkProps> = (props) => {
	const { app, size, className } = props;
	const icon = app.icon;
	if (icon == null) {
		return <Avatar name={app.name} size={size} className={className} />;
	}
	if (icon.kind === 'image') {
		return (
			<img
				data-app-mark="image"
				src={icon.url}
				alt=""
				draggable={false}
				className={cn(avatarTile(size), 'shrink-0 object-contain select-none', className)}
			/>
		);
	}
	return (
		<span
			aria-hidden
			data-app-mark="emoji"
			className={cn(
				avatarTile(size),
				'flex shrink-0 items-center justify-center select-none',
				// An emoji fills a row's icon place, as a page's emoji does in the sidebar; larger, it sits on a tile at
				// the size a Mac app's glyph has on its icon
				size === 'mini'
					? 'text-[calc(var(--tile)*0.9)]'
					: 'bg-fill-subtle text-[calc(var(--tile)*0.6)]',
				className
			)}
		>
			{icon.emoji}
		</span>
	);
};

interface TAppMarkProps {
	app: Pick<AppInfo, 'name' | 'icon'>;
	size: TAvatarSize;
	className?: string;
}

/**
 * The app's mark as a menu row's icon, for its blocks' rows in the `/` menu; `null` for an app without an icon of its
 * own, whose blocks keep their icons from the editor's set rather than a row of monograms
 */
export function appGlyph(app: Pick<AppInfo, 'name' | 'icon'>): TIcon | null {
	if (app.icon == null) {
		return null;
	}
	const Glyph: TIcon = (props) => <AppMark app={app} size="mini" className={props.className} />;
	Glyph.displayName = `AppGlyph(${app.name})`;
	return Glyph;
}
