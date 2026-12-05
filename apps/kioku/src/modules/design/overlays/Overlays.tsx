import type React from 'react';
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuTrigger,
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	ListRow,
	Menu,
	MenuCheckboxItem,
	MenuContent,
	MenuFoot,
	MenuFootLink,
	MenuGroup,
	MenuItem,
	MenuLabel,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
	MenuShortcut,
	MenuSubContent,
	MenuSubmenu,
	MenuSubTrigger,
	MenuSwitchItem,
	MenuTrailing,
	MenuTrigger,
	PointerMenu,
	Popover,
	PopoverContent,
	PopoverItem,
	PopoverLabel,
	PopoverSeparator,
	PopoverTrigger,
	PopupSurface,
	Tooltip
} from '@/components';
import type { TCategoryContent } from '../categories';
import { Floating } from './Floating';
import { Lists } from './Lists';
import { Menus } from './Menus';

const Overlays: React.FC = () => (
	<>
		<Menus />
		<Lists />
		<Floating />
	</>
);

export const OVERLAYS: TCategoryContent = {
	Examples: Overlays,
	covers: [
		Menu,
		MenuTrigger,
		MenuContent,
		MenuItem,
		MenuCheckboxItem,
		MenuSwitchItem,
		MenuTrailing,
		MenuRadioGroup,
		MenuRadioItem,
		MenuGroup,
		MenuLabel,
		MenuSeparator,
		MenuFoot,
		MenuFootLink,
		MenuShortcut,
		MenuSubmenu,
		MenuSubTrigger,
		MenuSubContent,
		ContextMenu,
		ContextMenuTrigger,
		ContextMenuContent,
		PointerMenu,
		Popover,
		PopoverTrigger,
		PopoverContent,
		PopoverItem,
		PopoverLabel,
		PopoverSeparator,
		Dialog,
		DialogContent,
		DialogHeader,
		DialogTitle,
		DialogDescription,
		DialogBody,
		DialogFooter,
		Tooltip,
		ListRow,
		PopupSurface
	]
};
