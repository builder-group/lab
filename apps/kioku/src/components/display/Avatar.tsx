import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '../lib';

/**
 * An avatar for a person, an agent or a workspace: a rounded square, never a circle, with initials on the avatar
 * gray rather than the accent color, its corners and letters by one rule at every size, see `avatarTile`
 */
export const Avatar: React.FC<TAvatarProps> = (props) => {
	const { name, src, size, className, 'aria-label': label } = props;
	return (
		<span
			data-slot="avatar"
			role={label != null ? 'img' : undefined}
			aria-label={label}
			className={cn(avatarVariants({ size }), className)}
		>
			{src != null ? (
				<img src={src} alt="" className="absolute inset-0 size-full object-cover" />
			) : (
				initials(name)
			)}
		</span>
	);
};

export type TAvatarProps = VariantProps<typeof avatarVariants> & {
	/** Gives the initials, and the accessible name of the image */
	'name': string;
	'src'?: string;
	/** Names the avatar for assistive tech where it stands for someone, such as an author */
	'aria-label'?: string;
	'className'?: string;
};

// The sizes, which Settings › Components shows each of: 10, 16, 20, 24, 32 and 64
export const AVATAR_SIZES = ['2xs', 'xs', 'sm', 'md', 'base', 'lg'] as const;
export type TAvatarSize = (typeof AVATAR_SIZES)[number];

/**
 * An avatar's tile at a size, for a mark drawn on the same tile, such as an agent's logo: one rule for every size, the
 * corners at a quarter of the side, as macOS's 4, 5 and 6 radii go with its 16, 20 and 24 controls, so the smallest
 * still reads as a square, and letters at 45% of it, as a Mac's monograms are. A tile that is read beside a name, 16
 * and up, keeps its letters at 9px at least, macOS's smallest text, so a 16px tile's initials stay legible rather than
 * 7px; the 10px tile is a mark beside a name and is not read.
 */
export function avatarTile(size: TAvatarSize): string {
	return cn(AVATAR_SIDES[size], AVATAR_TILE);
}

// The tile's side for each size
const AVATAR_SIDES: Record<TAvatarSize, string> = {
	'2xs': '[--tile:calc(var(--spacing)*2.5)]',
	'xs': '[--tile:calc(var(--spacing)*4)] [--letters-floor:9px]',
	'sm': '[--tile:calc(var(--spacing)*5)]',
	'md': '[--tile:calc(var(--spacing)*6)]',
	'base': '[--tile:calc(var(--spacing)*8)]',
	'lg': '[--tile:calc(var(--spacing)*16)]'
};

// Letters below the type scale, sized to their box as a glyph is
const AVATAR_TILE =
	'size-(--tile) rounded-[calc(var(--tile)/4)] text-[max(var(--letters-floor,0px),calc(var(--tile)*0.45))] leading-none';

const avatarVariants = cva(
	'bg-avatar text-avatar-content relative flex shrink-0 items-center justify-center overflow-hidden font-medium select-none',
	{
		variants: {
			size: {
				'2xs': avatarTile('2xs'),
				'xs': avatarTile('xs'),
				'sm': avatarTile('sm'),
				'md': avatarTile('md'),
				'base': avatarTile('base'),
				'lg': avatarTile('lg')
			} satisfies Record<TAvatarSize, string>
		},
		defaultVariants: { size: 'base' }
	}
);

function initials(name: string): string {
	const words = name.trim().split(/\s+/).filter(Boolean);
	const letters =
		words.length > 1 ? `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}` : name.slice(0, 1);
	return letters.toUpperCase();
}
