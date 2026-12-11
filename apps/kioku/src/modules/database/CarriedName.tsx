import React from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib';
import { carriedStyle, type TDragging } from './use-pointer-drag';

/**
 * The name of what is carried following the pointer, a property's or a view's. It is drawn over the whole window, since
 * a peek places what is fixed in it by its own corner and cuts it off at its edge.
 */
export const CarriedName: React.FC<TCarriedNameProps> = (props) => {
	const { carried, className, children } = props;
	if (carried == null) {
		return null;
	}
	return createPortal(
		<div
			aria-hidden
			style={carriedStyle(carried)}
			className={cn(className, 'bg-overlay text-muted shadow-overlay rounded')}
		>
			{children}
		</div>,
		document.body
	);
};

interface TCarriedNameProps {
	carried: TDragging<unknown> | null;
	/** Its box as it shows in its place */
	className: string;
	children: React.ReactNode;
}
