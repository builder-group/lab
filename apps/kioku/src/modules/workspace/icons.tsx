import { useCompute } from 'feature-react/state';
import React from 'react';
import { FileTextIcon, FolderIcon, SettingsIcon, Table2Icon } from '@/components';
import { SETTINGS_FILE, type Icon } from '@/environment';
import { cn } from '@/lib';
import type { TTreeKind } from './tree';
import { useWorkspace } from './WorkspaceProvider';

/**
 * A page's or database's icon: its emoji or image when it has one, otherwise the icon for its kind. A page with
 * subpages can also take the icon of its `companion`, the database or folder it shows as. `size` names where it
 * sits, so it matches the Lucide icons around it. The workspace's settings, `kioku.yaml`, show a gear, such as in
 * the crumbs of a review of them.
 */
export const PageIcon: React.FC<TPageIconProps> = (props) => {
	const { path, companion, kind = 'page', size = 'row', className } = props;
	const own = usePageIcon(path);
	const other = usePageIcon(companion);
	if (own != null) {
		return <IconGlyph icon={own} owner={path} size={size} className={className} />;
	}
	if (other != null && companion != null) {
		return <IconGlyph icon={other} owner={companion} size={size} className={className} />;
	}
	const Fallback = path === SETTINGS_FILE ? SettingsIcon : FALLBACKS[kind];
	return (
		<span aria-hidden className={cn('icon-glyph text-faint', ICON_SIZES[size], className)}>
			<Fallback />
		</span>
	);
};

interface TPageIconProps {
	path: string;
	companion?: string;
	kind?: TTreeKind;
	size?: TIconSize;
	className?: string;
}

/**
 * Where an icon sits, each with its own `--icon-*` size: in running text, a 28px row such as the sidebar, menus,
 * search and tabs, a breadcrumb, a page link chip, a database's title or a page's header
 */
export type TIconSize = 'inline' | 'row' | 'sidebar' | 'crumb' | 'link' | 'title' | 'header';

export const ICON_SIZES: Record<TIconSize, string> = {
	inline: 'size-(--icon-inline)',
	row: 'size-(--icon-row)',
	sidebar: 'size-(--icon-sidebar)',
	crumb: 'size-(--icon-crumb)',
	link: 'size-(--icon-link)',
	title: 'size-(--icon-title)',
	header: 'size-(--icon-header)'
};

/** A page's or database's `icon:` as Rust reads it: an emoji, or a file, which Rust tells apart */
export type TPageIcon = Icon;

/**
 * An `icon:` as Rust reads it: an emoji, or an image file relative to `owner`, the page or database folder whose icon
 * it is. Both scale from the box `size` gives, see `icon-glyph` in the library's tokens.css. An image that doesn't load, such as a
 * file that is gone or one the window can't decode, shows the page glyph, never its path.
 */
export const IconGlyph: React.FC<TIconGlyphProps> = (props) => {
	const { icon, owner, size = 'row', className } = props;
	const workspace = useWorkspace();
	// A workspace file only, never a web address
	const file = icon.isFile ? workspace.media.url(iconBase(owner), icon.value) : null;
	const [brokenFile, setBrokenFile] = React.useState<string | null>(null);
	if (icon.isFile && (file == null || file === brokenFile)) {
		return (
			<span aria-hidden className={cn('icon-glyph text-faint', ICON_SIZES[size], className)}>
				<FileTextIcon />
			</span>
		);
	}
	return (
		<span aria-hidden className={cn('icon-glyph', ICON_SIZES[size], className)}>
			{file != null ? (
				<img src={file} alt="" draggable={false} onError={() => setBrokenFile(file)} />
			) : (
				<span>{icon.value}</span>
			)}
		</span>
	);
};

interface TIconGlyphProps {
	icon: Icon;
	/** The page's path, or a database's folder */
	owner: string;
	size?: TIconSize;
	className?: string;
}

/** The file an icon or cover path is relative to: the page itself, or a database's `database.yaml` */
export function iconBase(owner: string): string {
	return /\.md$/i.test(owner) ? owner : `${owner}/database.yaml`;
}

/** The icon of a page, or of a database by its folder, `null` when it has none */
export function usePageIcon(path: string | null | undefined): Icon | null {
	const workspace = useWorkspace();
	return useCompute(
		workspace.tree.$icons,
		(icons) => (path == null ? null : (icons[path] ?? null)),
		[path]
	);
}

const FALLBACKS: Record<TTreeKind, React.FC<{ className?: string }>> = {
	page: FileTextIcon,
	database: Table2Icon,
	folder: FolderIcon
};

/** The `cover:` of a page's frontmatter, ignoring values that aren't text */
export function frontmatterText(properties: Record<string, unknown>, key: 'cover'): string | null {
	const value = properties[key];
	return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}
