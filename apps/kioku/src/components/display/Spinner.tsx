import { LoaderCircle } from 'lucide-react';
import React from 'react';
import { cn } from '@/lib';

export const Spinner: React.FC<{ className?: string }> = (props) => {
	const { className } = props;
	return (
		<LoaderCircle
			role="status"
			aria-label="Loading"
			className={cn('text-icon-muted size-3.5 shrink-0 animate-spin', className)}
		/>
	);
};
