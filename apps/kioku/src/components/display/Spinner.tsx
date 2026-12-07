import React from 'react';
import { cn } from '../lib';
import { useLibrary } from '../provider/LibraryProvider';
import { LoaderCircleIcon } from './icons';

export const Spinner: React.FC<{ className?: string }> = (props) => {
	const { className } = props;
	const { labels } = useLibrary();
	return (
		<LoaderCircleIcon
			role="status"
			aria-label={labels.loading}
			className={cn('text-faint size-(--icon-sm) shrink-0 animate-spin', className)}
		/>
	);
};
