import React from 'react';
import { cn } from '@/lib';
import { LoaderCircleIcon } from './icons';

export const Spinner: React.FC<{ className?: string }> = (props) => {
	const { className } = props;
	return (
		<LoaderCircleIcon
			role="status"
			aria-label="Loading"
			className={cn('text-icon-muted size-(--icon-sm) shrink-0 animate-spin', className)}
		/>
	);
};
