import { useCompute } from 'feature-react/state';
import { FileText, Folder, Table2 } from 'lucide-react';
import React from 'react';
import { cn } from '@/lib';
import { imagePath } from './media-path';
import type { TTreeKind } from './tree';
import { useWorkspace } from './WorkspaceProvider';

/**
 * A page's or database's icon: its emoji or image when it has one, otherwise the icon for its kind. A page with subpages can also take the icon of its `companion`, the database or folder it shows as.
 * `className` sizes it to the text it sits in, so it lines up in the sidebar, tabs and links alike.
 */
export const PageIcon: React.FC<TPageIconProps> = (props) => {
	const { path, companion, kind = 'page', className } = props;
	const own = usePageIcon(path);
	const other = usePageIcon(companion);
	if (own != null) {
		return <IconGlyph icon={own} owner={path} className={className} />;
	}
	if (other != null && companion != null) {
		return <IconGlyph icon={other} owner={companion} className={className} />;
	}
	const Fallback = FALLBACKS[kind];
	return <Fallback className={cn('text-icon-muted size-4 shrink-0', className)} />;
};

interface TPageIconProps {
	path: string;
	companion?: string;
	kind?: TTreeKind;
	className?: string;
}

/**
 * An `icon:` sized like a 16px icon: an emoji, or an image file relative to `owner`, the page or database folder
 * whose icon it is. The image follows the font size, so `text-[72px]` sizes both kinds alike.
 */
export const IconGlyph: React.FC<TIconGlyphProps> = (props) => {
	const { icon, owner, className } = props;
	const workspace = useWorkspace();
	const isImage = isImageIcon(icon);
	const file = isImage ? imagePath(iconBase(owner), icon) : null;
	return (
		<span
			aria-hidden
			className={cn(
				'flex size-4 shrink-0 items-center justify-center text-[15px] leading-none',
				className
			)}
		>
			{!isImage ? (
				icon
			) : file != null ? (
				<img
					src={workspace.mediaUrl(file)}
					alt=""
					draggable={false}
					className="size-[1em] rounded-[0.12em] object-cover"
				/>
			) : null}
		</span>
	);
};

interface TIconGlyphProps {
	icon: string;
	/** The page's path, or a database's folder */
	owner: string;
	className?: string;
}

/** An `icon:` that names an image file rather than an emoji */
export function isImageIcon(icon: string): boolean {
	return /\.(png|jpe?g|gif|svg|webp)$/i.test(icon.split(/[?#]/)[0] ?? '');
}

/** The file an icon or cover path is relative to: the page itself, or a database's `database.yaml` */
export function iconBase(owner: string): string {
	return /\.md$/i.test(owner) ? owner : `${owner}/database.yaml`;
}

/** The icon of a page, or of a database by its folder, `null` when it has none */
export function usePageIcon(path: string | null | undefined): string | null {
	const workspace = useWorkspace();
	return useCompute(workspace.$icons, (icons) => (path == null ? null : (icons[path] ?? null)), [
		path
	]);
}

const FALLBACKS: Record<TTreeKind, React.FC<{ className?: string }>> = {
	page: FileText,
	database: Table2,
	folder: Folder
};

/**
 * Covers that ship with Kioku, named in frontmatter as `cover: sand`. Any other value is an image path relative
 * to the page, like an image in the page's text.
 */
export const COVERS: TCover[] = [
	{
		name: 'sand',
		label: 'Sand',
		background: 'linear-gradient(135deg, oklch(93% 0.03 80), oklch(86% 0.05 60))'
	},
	{
		name: 'dusk',
		label: 'Dusk',
		background: 'linear-gradient(135deg, oklch(80% 0.08 300), oklch(72% 0.12 20))'
	},
	{
		name: 'sea',
		label: 'Sea',
		background: 'linear-gradient(135deg, oklch(86% 0.06 200), oklch(68% 0.1 240))'
	},
	{
		name: 'moss',
		label: 'Moss',
		background: 'linear-gradient(135deg, oklch(88% 0.06 140), oklch(70% 0.09 160))'
	},
	{
		name: 'ink',
		label: 'Ink',
		background: 'linear-gradient(135deg, oklch(42% 0.03 270), oklch(24% 0.02 270))'
	},
	{ name: 'rose', label: 'Rose', background: 'oklch(88% 0.05 10)' },
	{ name: 'sky', label: 'Sky', background: 'oklch(88% 0.05 235)' },
	{ name: 'stone', label: 'Stone', background: 'oklch(90% 0.005 290)' }
];

export interface TCover {
	name: string;
	label: string;
	background: string;
}

/** The style of a built-in cover, or `null` for an image cover */
export function coverStyle(cover: string): React.CSSProperties | null {
	const preset = COVERS.find((c) => c.name === cover);
	return preset == null ? null : { background: preset.background };
}

/** The `icon:` or `cover:` of a page's frontmatter, ignoring values that aren't text */
export function frontmatterText(
	properties: Record<string, unknown>,
	key: 'icon' | 'cover'
): string | null {
	const value = properties[key];
	return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}
