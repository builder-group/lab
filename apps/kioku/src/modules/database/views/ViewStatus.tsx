import React from 'react';
import { cn } from '@/lib';

/**
 * Why a view shows no rows yet, the same wherever it shows: a read that failed says so with its reason, and a read that
 * takes a moment says it is loading only after that moment, so a quick one shows nothing in between. What is known,
 * such as a database's title or a block's name, shows beside it at once.
 */
export const ViewStatus: React.FC<TViewStatusProps> = (props) => {
	const { error = null, className } = props;
	if (error != null) {
		return (
			<p role="alert" className={cn('text-muted py-3 text-sm', className)}>
				Couldn't show these pages: {error}
			</p>
		);
	}
	return (
		<p
			role="status"
			aria-busy="true"
			className={cn('text-subtle animate-delayed-in py-3 text-sm', className)}
		>
			Loading pages…
		</p>
	);
};

interface TViewStatusProps {
	/** Why the read failed, `null` while it is on its way */
	error?: string | null;
	className?: string;
}
