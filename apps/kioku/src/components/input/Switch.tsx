import { Switch as SwitchPrimitive } from '@base-ui/react/switch';
import React from 'react';
import { cn } from '@/lib';

/** Capy's switch: a muted track with a hairline when off, the primary color when on */
export const Switch: React.FC<SwitchPrimitive.Root.Props> = (props) => {
	const { className, ...rest } = props;
	return (
		<SwitchPrimitive.Root
			data-slot="switch"
			className={cn(
				'border-border-2 bg-muted duration-fast focus-visible:outline-ring-inset data-checked:bg-primary relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border-[0.5px] p-[1.5px] transition-colors outline-none data-checked:border-transparent data-checked:[--focus-ring:var(--primary-text)] data-disabled:cursor-not-allowed data-disabled:opacity-55',
				className
			)}
			{...rest}
		>
			<SwitchPrimitive.Thumb className="bg-primary-foreground shadow-plate duration-fast ease-out-quint block size-3 rounded-full transition-transform data-checked:translate-x-3 motion-reduce:transition-none" />
		</SwitchPrimitive.Root>
	);
};
