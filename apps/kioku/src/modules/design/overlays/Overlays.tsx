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
	ListSubmenu,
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
	MenuSearch,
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
	PopoverControlRow,
	PopoverDrillItem,
	PopoverHeader,
	PopoverItem,
	PopoverLabel,
	PopoverSeparator,
	PopoverSubContent,
	PopoverSubmenu,
	PopoverSubTrigger,
	PopoverTrigger,
	PopupSurface,
	Row,
	RowCheck,
	RowTrailing,
	SubmenuTrailing,
	Tooltip
} from '@/components';
import type { TCategoryContent } from '../categories';
import { Floating } from './Floating';
import { Lists } from './Lists';
import { Menus } from './Menus';
import { Rows } from './Rows';

const Overlays: React.FC = () => (
	<>
		<Rows />
		<Menus />
		<Lists />
		<Floating />
	</>
);

export const OVERLAYS: TCategoryContent = {
	Examples: Overlays,
	covers: [
		Row,
		RowTrailing,
		RowCheck,
		SubmenuTrailing,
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
		MenuSearch,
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
		PopoverSubmenu,
		PopoverSubTrigger,
		PopoverSubContent,
		PopoverHeader,
		PopoverDrillItem,
		PopoverControlRow,
		Dialog,
		DialogContent,
		DialogHeader,
		DialogTitle,
		DialogDescription,
		DialogBody,
		DialogFooter,
		Tooltip,
		ListRow,
		ListSubmenu,
		PopupSurface
	]
};
