import React from 'react';
import { cn } from '@/lib';

export const Kbd: React.FC<TKbdProps> = (props) => {
	const { children, className } = props;
	return (
		<kbd
			className={cn(
				'text-2xs text-fg-3 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-[3px] px-1 font-sans shadow-[inset_0_0_0_0.5px_var(--border-2)]',
				className
			)}
		>
			{children}
		</kbd>
	);
};

interface TKbdProps {
	children: React.ReactNode;
	className?: string;
}
