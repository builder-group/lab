import { Menu as MenuPrimitive } from '@base-ui/react/menu';
import { cva, type VariantProps } from 'class-variance-authority';
import { Check } from 'lucide-react';
import React from 'react';
import { cn } from '@/lib';
import {
	OVERLAY_LABEL,
	OVERLAY_MOTION,
	OVERLAY_ROW,
	OVERLAY_SEPARATOR,
	OVERLAY_SURFACE
} from '../overlay';

/**
 * A dropdown menu. Compose it as `<Menu><MenuTrigger render={<Button />} /><MenuContent>…</MenuContent></Menu>`.
 * Rows are 28px with 14px icons, like Capy.
 */
export const Menu: React.FC<TMenuProps> = (props) => {
	return <MenuPrimitive.Root {...props} />;
};

export type TMenuProps = MenuPrimitive.Root.Props;

export const MenuTrigger: React.FC<MenuPrimitive.Trigger.Props> = (props) => {
	return <MenuPrimitive.Trigger data-slot="menu-trigger" {...props} />;
};

export const MenuContent: React.FC<TMenuContentProps> = (props) => {
	const { side = 'bottom', align = 'start', sideOffset = 4, className, ...rest } = props;
	return (
		<MenuPrimitive.Portal>
			<MenuPrimitive.Positioner
				side={side}
				align={align}
				sideOffset={sideOffset}
				className="z-[550]"
			>
				<MenuPrimitive.Popup
					data-slot="menu"
					className={cn(
						OVERLAY_SURFACE,
						OVERLAY_MOTION,
						'max-h-(--available-height) min-w-44 overflow-y-auto p-1',
						className
					)}
					{...rest}
				/>
			</MenuPrimitive.Positioner>
		</MenuPrimitive.Portal>
	);
};

export type TMenuContentProps = MenuPrimitive.Popup.Props &
	Pick<MenuPrimitive.Positioner.Props, 'side' | 'align' | 'sideOffset'>;

export const MenuItem: React.FC<TMenuItemProps> = (props) => {
	const { variant = 'default', className, ...rest } = props;
	return (
		<MenuPrimitive.Item
			data-slot="menu-item"
			className={cn(menuItemVariants({ variant }), className)}
			{...rest}
		/>
	);
};

export type TMenuItemProps = MenuPrimitive.Item.Props & VariantProps<typeof menuItemVariants>;

const menuItemVariants = cva(OVERLAY_ROW, {
	variants: {
		variant: {
			default: '',
			danger: 'text-destructive [&_svg]:text-destructive'
		}
	},
	defaultVariants: { variant: 'default' }
});

/** A row with a check mark when on */
export const MenuCheckboxItem: React.FC<MenuPrimitive.CheckboxItem.Props> = (props) => {
	const { className, children, ...rest } = props;
	return (
		<MenuPrimitive.CheckboxItem className={cn(OVERLAY_ROW, 'pr-7', className)} {...rest}>
			{children}
			<MenuPrimitive.CheckboxItemIndicator className="absolute right-2 flex">
				<Check className="text-foreground" />
			</MenuPrimitive.CheckboxItemIndicator>
		</MenuPrimitive.CheckboxItem>
	);
};

export const MenuGroup: React.FC<MenuPrimitive.Group.Props> = (props) => {
	return <MenuPrimitive.Group {...props} />;
};

/** A heading for a `MenuGroup` */
export const MenuLabel: React.FC<MenuPrimitive.GroupLabel.Props> = (props) => {
	const { className, ...rest } = props;
	return <MenuPrimitive.GroupLabel className={cn(OVERLAY_LABEL, className)} {...rest} />;
};

export const MenuSeparator: React.FC<MenuPrimitive.Separator.Props> = (props) => {
	const { className, ...rest } = props;
	return <MenuPrimitive.Separator className={cn(OVERLAY_SEPARATOR, className)} {...rest} />;
};

/** A shortcut at the end of a row */
export const MenuShortcut: React.FC<React.ComponentProps<'span'>> = (props) => {
	const { className, ...rest } = props;
	return <span className={cn('text-muted-foreground-3 ml-auto pl-4 text-xs', className)} {...rest} />;
};
