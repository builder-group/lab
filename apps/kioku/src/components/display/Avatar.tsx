import { cva, type VariantProps } from 'class-variance-authority';
import React from 'react';
import { cn } from '../lib';

/**
 * An avatar for a person, an agent or a workspace: a rounded square, never a circle, with initials on the muted
 * fill rather than the accent color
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

// The sizes, which Settings › Components shows each of
export const AVATAR_SIZES = ['2xs', 'xs', 'sm', 'base', 'lg'] as const;

const avatarVariants = cva(
	'bg-neutral text-neutral-content relative flex shrink-0 items-center justify-center overflow-hidden rounded font-medium select-none',
	{
		variants: {
			// Initials sized to their box, as a glyph is, below the type scale
			/* eslint-disable design/no-raw-px */
			size: {
				'2xs': 'size-2.5 rounded-(--radius-inner) text-[7px]',
				'xs': 'size-4 text-[8px]',
				'sm': 'size-6 text-[10px]',
				'base': 'size-8 text-xs',
				'lg': 'size-16 rounded text-lg'
			} satisfies Record<(typeof AVATAR_SIZES)[number], string>
			/* eslint-enable design/no-raw-px */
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
