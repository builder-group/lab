import React from 'react';
import { ChevronRightIcon } from '../display/icons';
import { OVERLAY_TRAILING } from './classes';

/**
 * The end of a row that leads to more choices, `MenuSubTrigger`'s, `PopoverSubTrigger`'s and `PopoverDrillItem`'s:
 * the current choice, then `›`, so every such row reads alike
 */
export const SubmenuTrailing: React.FC<{ value?: React.ReactNode }> = (props) => (
	<span className={OVERLAY_TRAILING}>
		{props.value != null && props.value !== '' ? (
			<span className="max-w-32 truncate">{props.value}</span>
		) : null}
		<ChevronRightIcon className="text-faint size-(--icon-sm)" />
	</span>
);
