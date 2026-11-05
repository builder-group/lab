import React from 'react';
import { host } from '@/environment/host';
import { cn } from '@/lib';

export const WindowHeader: React.FC<TWindowHeaderProps> = (props) => {
	const { title, className } = props;

	return (
		<header className={cn('border-line flex h-11 shrink-0 items-center border-b px-4 select-none', className)}>
			<div data-tauri-drag-region className={cn('h-full shrink-0', host.kind === 'tauri' ? 'w-[72px]' : 'w-0')} />
			{title != null ? <span className="text-sm font-semibold">{title}</span> : null}
			<div data-tauri-drag-region className="h-full flex-1" />
		</header>
	);
};

interface TWindowHeaderProps {
	title?: string;
	className?: string;
}
