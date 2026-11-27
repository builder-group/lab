import { Switch as SwitchPrimitive } from '@base-ui/react/switch';
import React from 'react';
import { cn } from '@/lib';

export const Switch: React.FC<SwitchPrimitive.Root.Props> = (props) => {
	const { className, ...rest } = props;
	return (
		<SwitchPrimitive.Root
			data-slot="switch"
			className={cn(
				'data-unchecked:bg-secondary-hover data-checked:bg-primary inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors duration-150 data-disabled:opacity-55',
				className
			)}
			{...rest}
		>
			<SwitchPrimitive.Thumb className="shadow-plate ease-out-quint block size-3 rounded-full bg-white transition-transform duration-200 data-checked:translate-x-3" />
		</SwitchPrimitive.Root>
	);
};
