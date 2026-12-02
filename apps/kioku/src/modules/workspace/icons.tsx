import { useCompute } from 'feature-react/state';
import React from 'react';
import { FileTextIcon, FolderIcon, SettingsIcon, Table2Icon } from '@/components';
import { SETTINGS_FILE } from '@/environment';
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
export type TIconSize = 'inline' | 'row' | 'crumb' | 'link' | 'title' | 'header';

export const ICON_SIZES: Record<TIconSize, string> = {
	inline: 'size-(--icon-inline)',
	row: 'size-(--icon-row)',
	crumb: 'size-(--icon-crumb)',
	link: 'size-(--icon-link)',
	title: 'size-(--icon-title)',
	header: 'size-(--icon-header)'
};

/**
 * An `icon:`: an emoji, or an image file relative to `owner`, the page or database folder whose icon it is. Both
 * scale from the box `size` gives, see `icon-glyph` in styles.css. An image that doesn't load, such as a file that is
 * gone or one the window can't decode, shows the page glyph, never its path.
 */
export const IconGlyph: React.FC<TIconGlyphProps> = (props) => {
	const { icon, owner, size = 'row', className } = props;
	const workspace = useWorkspace();
	const isImage = isImageIcon(icon);
	// A workspace file only, never a web address
	const file = isImage ? workspace.media.url(iconBase(owner), icon) : null;
	const [brokenFile, setBrokenFile] = React.useState<string | null>(null);
	if (isImage && (file == null || file === brokenFile)) {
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
				<span>{icon}</span>
			)}
		</span>
	);
};

interface TIconGlyphProps {
	icon: string;
	/** The page's path, or a database's folder */
	owner: string;
	size?: TIconSize;
	className?: string;
}

/**
 * An `icon:` that names a file rather than an emoji: a path, or a name with an extension, such as `favicon.ico`. The
 * window decides while it draws, by the same rule as Rust's `kioku_format::media::names_a_file`.
 */
export function isImageIcon(icon: string): boolean {
	const path = icon.split(/[?#]/)[0] ?? '';
	return path.includes('/') || /\.[a-z0-9]{2,5}$/i.test(path);
}

/** The file an icon or cover path is relative to: the page itself, or a database's `database.yaml` */
export function iconBase(owner: string): string {
	return /\.md$/i.test(owner) ? owner : `${owner}/database.yaml`;
}

/** The icon of a page, or of a database by its folder, `null` when it has none */
export function usePageIcon(path: string | null | undefined): string | null {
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

/** The `icon:` or `cover:` of a page's frontmatter, ignoring values that aren't text */
export function frontmatterText(
	properties: Record<string, unknown>,
	key: 'icon' | 'cover'
): string | null {
	const value = properties[key];
	return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}
