import React from 'react';
import { cn } from '@/lib';
import { PageIcon } from '../../../workspace';

/**
 * A board's or gallery's card title, as Notion's: the row's icon, centered on its first line, then the title at the
 * card's 15px over 22.5, wrapping to `lines` lines at most
 */
export const CardTitle: React.FC<{ path: string; lines: 2 | 3; children: React.ReactNode }> = (
	props
) => {
	const { path, lines, children } = props;
	return (
		<span className="text-base-content flex max-w-full items-start gap-1.5 text-(length:--content-card-title) leading-(--content-card-title-line) font-medium">
			<span className="flex h-(--content-card-title-line) shrink-0 items-center">
				<PageIcon path={path} />
			</span>
			<span className={cn('min-w-0 break-words', lines === 2 ? 'line-clamp-2' : 'line-clamp-3')}>
				{children}
			</span>
		</span>
	);
};
