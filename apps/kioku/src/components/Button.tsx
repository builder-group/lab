import React from 'react';
import { cn } from '@/lib';

export const Button: React.FC<TButtonProps> = (props) => {
	const { variant = 'ghost', size = 'sm', className, ...rest } = props;
	return (
		<button
			type="button"
			className={cn(
				'focus-visible:ring-primary/40 inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors outline-none select-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-45',
				VARIANTS[variant],
				SIZES[size],
				className
			)}
			{...rest}
		/>
	);
};

interface TButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
	variant?: keyof typeof VARIANTS;
	size?: keyof typeof SIZES;
}

const VARIANTS = {
	ghost: 'text-fg-2 hover:bg-hover hover:text-fg active:bg-press',
	secondary: 'bg-panel text-fg shadow-panel hover:bg-card active:bg-press',
	primary: 'bg-primary text-on-primary hover:bg-primary/90 active:bg-primary/80',
	danger: 'text-danger hover:bg-danger/10'
};

const SIZES = {
	'xs': 'h-6 px-1.5 text-xs [&_svg]:size-3.5',
	'sm': 'h-7 px-2 text-sm [&_svg]:size-4',
	'md': 'h-8 px-3 text-sm [&_svg]:size-4',
	'icon': 'size-7 [&_svg]:size-4',
	'icon-xs': 'size-6 [&_svg]:size-3.5'
};
