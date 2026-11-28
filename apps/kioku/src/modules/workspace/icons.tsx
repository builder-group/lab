import { useCompute } from 'feature-react/state';
import { FileText, Folder, Table2 } from 'lucide-react';
import React from 'react';
import { cn } from '@/lib';
import type { TTreeKind } from './tree';
import { useWorkspace } from './WorkspaceProvider';

/**
 * A page's or database's icon: its emoji when it has one, otherwise the icon for its kind. `size` follows the
 * text it sits in, so it lines up in the sidebar, tabs and links alike.
 */
export const PageIcon: React.FC<TPageIconProps> = (props) => {
	const { path, kind = 'page', className } = props;
	const icon = usePageIcon(path);
	if (icon != null) {
		return <EmojiIcon icon={icon} className={className} />;
	}
	const Fallback = FALLBACKS[kind];
	return <Fallback className={cn('text-icon-muted size-4 shrink-0', className)} />;
};

/** An emoji sized like a 16px icon */
export const EmojiIcon: React.FC<{ icon: string; className?: string }> = (props) => {
	const { icon, className } = props;
	return (
		<span
			aria-hidden
			className={cn(
				'flex size-4 shrink-0 items-center justify-center text-[15px] leading-none',
				className
			)}
		>
			{icon}
		</span>
	);
};

/** The emoji icon of a page, or of a database by its folder, `null` when it has none */
export function usePageIcon(path: string | null | undefined): string | null {
	const workspace = useWorkspace();
	return useCompute(workspace.$icons, (icons) => (path == null ? null : (icons[path] ?? null)), [
		path
	]);
}

interface TPageIconProps {
	path: string;
	kind?: TTreeKind;
	className?: string;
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
