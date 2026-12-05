import { ContextMenu as ContextMenuPrimitive } from '@base-ui/react/context-menu';
import { Menu as MenuPrimitive } from '@base-ui/react/menu';
import React from 'react';
import { cn } from '@/lib';
import { CheckIcon } from '../display/icons';
import { Kbd } from '../display/Kbd';
import { SwitchMark } from '../input/Switch';
import {
	CHECKBOX_BOX,
	OVERLAY_FOOT,
	OVERLAY_FRAME,
	OVERLAY_ICON_SLOT,
	OVERLAY_LABEL,
	OVERLAY_LIST,
	OVERLAY_MOTION,
	OVERLAY_ROW,
	OVERLAY_SEPARATOR,
	OVERLAY_SURFACE,
	OVERLAY_TRAILING
} from './classes';
import { RememberFocus, useFocusReturn } from './focus-return';
import { SUBMENU_OFFSET } from './Popover';
import { usePortalContainer } from './portal-container';
import { SubmenuTrailing } from './submenu-trailing';

/**
 * A dropdown menu. Compose it as
 * `<Menu><MenuTrigger render={<Button variant="ghost" />} /><MenuContent>…</MenuContent></Menu>`.
 * Rows are 28px with 14px icons; a leading icon is muted, shortcuts and values sit at the end.
 */
export const Menu: React.FC<TMenuProps> = (props) => {
	return <MenuPrimitive.Root {...props} />;
};

export type TMenuProps = MenuPrimitive.Root.Props;

export const MenuTrigger: React.FC<MenuPrimitive.Trigger.Props> = (props) => {
	return <MenuPrimitive.Trigger data-slot="menu-trigger" {...props} />;
};

export const MenuContent: React.FC<TMenuContentProps> = (props) => {
	const {
		side = 'bottom',
		align = 'start',
		sideOffset = 4,
		alignOffset,
		collisionAvoidance,
		finalFocus,
		className,
		children,
		...rest
	} = props;
	// Closing gives focus back to what had it, see `useFocusReturn`
	const focusReturn = useFocusReturn();
	return (
		<MenuPrimitive.Portal container={usePortalContainer()}>
			<MenuPrimitive.Positioner
				side={side}
				align={align}
				sideOffset={sideOffset}
				alignOffset={alignOffset}
				collisionAvoidance={collisionAvoidance}
				collisionPadding={12}
				className="z-(--z-overlay-content) outline-none"
			>
				<MenuPrimitive.Popup
					data-slot="menu"
					className={cn(MENU_POPUP, className)}
					finalFocus={finalFocus ?? focusReturn.finalFocus}
					{...rest}
				>
					<RememberFocus onOpen={focusReturn.remember} />
					<div role="presentation" data-menu-list="" className={OVERLAY_LIST}>
						{children}
					</div>
				</MenuPrimitive.Popup>
			</MenuPrimitive.Positioner>
		</MenuPrimitive.Portal>
	);
};

export type TMenuContentProps = MenuPrimitive.Popup.Props &
	Pick<
		MenuPrimitive.Positioner.Props,
		'side' | 'align' | 'sideOffset' | 'alignOffset' | 'collisionAvoidance'
	>;

const MENU_POPUP = cn(OVERLAY_SURFACE, OVERLAY_MOTION, OVERLAY_FRAME, 'min-w-(--w-menu-sm) p-1');

/** A row. `intent="error"` makes it red, with a red highlight. */
export const MenuItem: React.FC<TMenuItemProps> = (props) => {
	const { intent = 'neutral', className, ...rest } = props;
	return (
		<MenuPrimitive.Item
			data-slot="menu-item"
			data-intent={intent}
			className={cn(OVERLAY_ROW, className)}
			{...rest}
		/>
	);
};

export type TMenuItemProps = MenuPrimitive.Item.Props & { intent?: 'neutral' | 'error' };

/** A row with a leading checkbox, for settings that are each on or off */
export const MenuCheckboxItem: React.FC<MenuPrimitive.CheckboxItem.Props> = (props) => {
	const { className, children, ...rest } = props;
	return (
		<MenuPrimitive.CheckboxItem className={cn(OVERLAY_ROW, className)} {...rest}>
			<span className={OVERLAY_ICON_SLOT}>
				<MenuPrimitive.CheckboxItemIndicator
					keepMounted
					className={cn(CHECKBOX_BOX, '[&>*]:hidden data-checked:[&>*]:block')}
				>
					<CheckIcon className="size-(--icon-xs)" strokeWidth={2.5} />
				</MenuPrimitive.CheckboxItemIndicator>
			</span>
			{children}
		</MenuPrimitive.CheckboxItem>
	);
};

/**
 * A row with a switch at its end, like Notion's Full width and Lock page in a page's menu: a setting of what the menu
 * is for, which stays open as it flips
 */
export const MenuSwitchItem: React.FC<MenuPrimitive.CheckboxItem.Props> = (props) => {
	const { className, children, ...rest } = props;
	return (
		<MenuPrimitive.CheckboxItem className={cn(OVERLAY_ROW, 'group/switch', className)} {...rest}>
			{children}
			<MenuTrailing>
				<SwitchMark />
			</MenuTrailing>
		</MenuPrimitive.CheckboxItem>
	);
};

/**
 * One choice of several, such as a view's layout. The chosen row shows a check at its end, so rows with icons
 * keep them lined up with the menu's other rows.
 */
export const MenuRadioGroup: React.FC<MenuPrimitive.RadioGroup.Props> = (props) => {
	return <MenuPrimitive.RadioGroup {...props} />;
};

export const MenuRadioItem: React.FC<MenuPrimitive.RadioItem.Props> = (props) => {
	const { className, children, ...rest } = props;
	return (
		<MenuPrimitive.RadioItem className={cn(OVERLAY_ROW, className)} {...rest}>
			{children}
			<MenuTrailing>
				<MenuPrimitive.RadioItemIndicator className={OVERLAY_ICON_SLOT}>
					<CheckIcon className="text-base-content" strokeWidth={2.25} />
				</MenuPrimitive.RadioItemIndicator>
			</MenuTrailing>
		</MenuPrimitive.RadioItem>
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
	return (
		<MenuPrimitive.Separator
			data-slot="menu-separator"
			className={cn(OVERLAY_SEPARATOR, className)}
			{...rest}
		/>
	);
};

/** The end of a row: a value such as "Default", or `<Kbd>` keys */
export const MenuTrailing: React.FC<React.ComponentProps<'span'>> = (props) => {
	const { className, ...rest } = props;
	return <span className={cn(OVERLAY_TRAILING, className)} {...rest} />;
};

/** A row's shortcut, such as ⌘N */
export const MenuShortcut: React.FC<{ children: string }> = (props) => {
	const { children } = props;
	return (
		<MenuTrailing>
			<Kbd>{children}</Kbd>
		</MenuTrailing>
	);
};

/**
 * The menu's last line, small and muted under a `MenuSeparator`, for what the menu says rather than does, such as the
 * app's version, with at most a link or two as `MenuFootLink`s. One line, as Notion's menus end in "Last edited by".
 */
export const MenuFoot: React.FC<React.ComponentProps<'div'>> = (props) => {
	const { className, ...rest } = props;
	return <div data-slot="menu-foot" className={cn(OVERLAY_FOOT, className)} {...rest} />;
};

/** A link in a `MenuFoot`, muted as the line until highlighted, and reached by ↓ as the menu's rows are */
export const MenuFootLink: React.FC<MenuPrimitive.Item.Props> = (props) => {
	const { className, ...rest } = props;
	return (
		<MenuPrimitive.Item
			className={cn(
				'hover:text-base-content data-highlighted:text-base-content cursor-pointer rounded-(--radius-inline) outline-none data-highlighted:underline',
				className
			)}
			{...rest}
		/>
	);
};

/** A row that opens a menu to its side. Compose it as `<MenuSubmenu><MenuSubTrigger /><MenuSubContent /></MenuSubmenu>`. */
export const MenuSubmenu: React.FC<MenuPrimitive.SubmenuRoot.Props> = (props) => {
	return <MenuPrimitive.SubmenuRoot {...props} />;
};

export const MenuSubTrigger: React.FC<TMenuSubTriggerProps> = (props) => {
	const { value, className, children, ...rest } = props;
	return (
		<MenuPrimitive.SubmenuTrigger className={cn(OVERLAY_ROW, className)} {...rest}>
			{children}
			<SubmenuTrailing value={value} />
		</MenuPrimitive.SubmenuTrigger>
	);
};

export type TMenuSubTriggerProps = MenuPrimitive.SubmenuTrigger.Props & {
	/** The current choice, shown before the chevron, such as "Recently updated" */
	value?: React.ReactNode;
};

export const MenuSubContent: React.FC<
	Omit<TMenuContentProps, 'side' | 'align' | 'sideOffset' | 'alignOffset'>
> = (props) => {
	return (
		<MenuContent
			side="right"
			align="start"
			sideOffset={SUBMENU_OFFSET.side}
			alignOffset={SUBMENU_OFFSET.align}
			{...props}
		/>
	);
};

/**
 * A menu at a point, such as where a row was right-clicked, with the same rows as `Menu`. Open while `at` is set;
 * `onClose` clears it. For rows of a list or table, where one menu serves every row.
 */
export const PointerMenu: React.FC<TPointerMenuProps> = (props) => {
	const { at, onClose, className, children } = props;
	const anchor = React.useMemo(
		() => (at == null ? null : { getBoundingClientRect: () => new DOMRect(at.x, at.y, 0, 0) }),
		[at]
	);
	return (
		<MenuPrimitive.Root
			open={at != null}
			onOpenChange={(isOpen) => {
				if (!isOpen) {
					onClose();
				}
			}}
		>
			<MenuPrimitive.Portal container={usePortalContainer()}>
				<MenuPrimitive.Positioner
					anchor={anchor}
					side="bottom"
					align="start"
					sideOffset={2}
					collisionPadding={12}
					className="z-(--z-overlay-content) outline-none"
				>
					<MenuPrimitive.Popup data-slot="menu" className={cn(MENU_POPUP, className)}>
						<div role="presentation" data-menu-list="" className={OVERLAY_LIST}>
							{children}
						</div>
					</MenuPrimitive.Popup>
				</MenuPrimitive.Positioner>
			</MenuPrimitive.Portal>
		</MenuPrimitive.Root>
	);
};

export interface TPointerMenuProps {
	/** Where the menu opens, in the window's coordinates; `null` closes it */
	at: { x: number; y: number } | null;
	onClose: () => void;
	className?: string;
	children: React.ReactNode;
}

/** A menu at the pointer on right click, with the same rows as `Menu` */
export const ContextMenu: React.FC<ContextMenuPrimitive.Root.Props> = (props) => {
	return <ContextMenuPrimitive.Root {...props} />;
};

export const ContextMenuTrigger: React.FC<ContextMenuPrimitive.Trigger.Props> = (props) => {
	return <ContextMenuPrimitive.Trigger data-slot="context-menu-trigger" {...props} />;
};

export const ContextMenuContent: React.FC<ContextMenuPrimitive.Popup.Props> = (props) => {
	const { className, children, ...rest } = props;
	return (
		<ContextMenuPrimitive.Portal container={usePortalContainer()}>
			<ContextMenuPrimitive.Positioner
				collisionPadding={12}
				className="z-(--z-overlay-content) outline-none"
			>
				<ContextMenuPrimitive.Popup
					data-slot="menu"
					className={cn(MENU_POPUP, className)}
					{...rest}
				>
					<div role="presentation" data-menu-list="" className={OVERLAY_LIST}>
						{children}
					</div>
				</ContextMenuPrimitive.Popup>
			</ContextMenuPrimitive.Positioner>
		</ContextMenuPrimitive.Portal>
	);
};
