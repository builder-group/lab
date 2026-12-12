/*
 * The UI library's public API, the one entry an app imports from: each part with its props type, its closed axes as
 * `as const` lists, the class recipes an app composes with, and the helpers and hooks for building on the parts. What
 * isn't named here is the library's own: the helpers its parts share live in `internal/`, and a part's file keeps
 * the rest. See docs/library.md.
 */

// Providers: what an app mounts once around everything
export {
	LibraryProvider,
	type TEmojiLabels,
	type TLibrary,
	type TLibraryDates,
	type TLibraryLabels,
	type TLibraryProviderProps,
	type TLibraryStorage,
	type TSettingSpec,
	type TSortableLabels,
	type TStoredSetting,
	type TStoredSpec,
	type TStoredValue
} from './provider/LibraryProvider';
export { ThemeProvider, useTheme, type TTheme } from './provider/ThemeProvider';
export { PortalContainerContext } from './overlay/portal-container';
export { AnchoredTooltip, TooltipProvider, useRested } from './overlay/Tooltip';
export { ToastProvider } from './display/Toast';

// Regions: the place that sets how big what sits in it is
export { DENSITIES, Region, type TDensity, type TRegionProps } from './lib/density';

// Input
export {
	BUTTON_INTENTS,
	BUTTON_SIZES,
	BUTTON_VARIANTS,
	Button,
	buttonVariants,
	ICON_BUTTON_SHAPES,
	ICON_BUTTON_SIZES,
	IconButton,
	ToolbarCapsule,
	type TButtonIntent,
	type TButtonProps,
	type TButtonSize,
	type TButtonVariant,
	type TIconButtonProps,
	type TIconButtonShape,
	type TIconButtonSize
} from './input/Button';
export {
	CHECKBOX_SIZES,
	Checkbox,
	type TCheckboxProps,
	type TCheckboxSize
} from './input/Checkbox';
export { ChoiceTiles, type TChoiceTile, type TChoiceTilesProps } from './input/ChoiceTiles';
export {
	CARRIED,
	DragHandle,
	DROP_LINE,
	DROP_LINE_DOWN,
	GUTTER_BUTTON,
	GutterHint,
	type TDragHandleProps
} from './input/DragHandle';
export {
	EmojiCell,
	EmojiPicker,
	matchEmoji,
	randomEmoji,
	type TEmojiPickerProps
} from './input/EmojiPicker';
export {
	Input,
	INPUT_FONTS,
	INPUT_VARIANTS,
	InputGroup,
	SearchField,
	SearchFieldButton,
	Textarea,
	type TInputGroupProps,
	type TInputProps,
	type TInputVariant,
	type TSearchFieldButtonProps,
	type TSearchFieldProps,
	type TTextareaProps
} from './input/Input';
export {
	NAV_DIRECTIONS,
	NavButton,
	type TNavButtonProps,
	type TNavDirection
} from './input/NavButton';
export {
	SearchList,
	type TSearchListItem,
	type TSearchListProps,
	type TSearchListSortable
} from './input/SearchList';
export {
	moved,
	SORTABLE_AXES,
	SortableHandle,
	SortableItem,
	SortableList,
	type TSortableAxis,
	type TSortableHandleProps,
	type TSortableItemProps,
	type TSortableListProps
} from './input/SortableList';
export {
	SEGMENTED_CONTROL_VARIANTS,
	SegmentedControl,
	type TSegmentedControlProps,
	type TSegmentedControlVariant
} from './input/SegmentedControl';
export {
	Select,
	SELECT_KINDS,
	SELECT_VARIANTS,
	type TSelectKind,
	type TSelectOption,
	type TSelectProps,
	type TSelectVariant
} from './input/Select';
export {
	Slider,
	SLIDER_VARIANTS,
	SliderEnds,
	type TSliderEndsProps,
	type TSliderProps
} from './input/Slider';
export {
	SPLIT_BUTTON_INTENTS,
	SplitButton,
	type TSplitButtonProps,
	type TSplitButtonIntent
} from './input/SplitButton';
export { Switch, SwitchMark } from './input/Switch';

// Overlay
export { Alert, type TAlertAction, type TAlertProps } from './overlay/Alert';
export { Marquee, trackMarquee, type TMarquee, type TMarqueeHandlers } from './overlay/Marquee';
export { AnchoredCard, type TAnchoredCardProps } from './overlay/AnchoredCard';
export {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	type TDialogContentProps,
	type TDialogHeaderProps
} from './overlay/Dialog';
export {
	ActionMenu,
	PointerActionMenu,
	type TAction,
	type TActionPress,
	type TActionMenuProps,
	type TPointerActionMenuProps
} from './overlay/ActionMenu';
export {
	isPopupOpen,
	RememberFocus,
	useFocusReturn,
	type TFocusReturn
} from './overlay/focus-return';
export {
	ListRow,
	ListSubmenu,
	type TListNavigation,
	type TListNavigationOptions,
	type TListRowNavigation,
	type TListRowProps,
	type TListSubmenuProps,
	type TLiveList,
	useListNavigation
} from './overlay/List';
export {
	ContextMenu,
	ContextMenuContent,
	ContextMenuTrigger,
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
	type TMenuCheckableProps,
	type TMenuContentProps,
	type TMenuItemProps,
	type TMenuProps,
	type TMenuRadioItemProps,
	type TMenuSubContentProps,
	type TMenuSubTriggerProps,
	type TPointerMenuProps
} from './overlay/Menu';
export { MenuSearch, type TMenuSearchProps } from './overlay/MenuSearch';
export { Picker, type TPickerProps } from './overlay/Picker';
export {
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
	type TDrillIn,
	type TPopoverContentProps,
	type TPopoverControlRowProps,
	type TPopoverDrillItemProps,
	type TPopoverHeaderProps,
	type TPopoverItemProps,
	type TPopoverProps,
	type TPopoverSubContentProps,
	type TPopoverSubTriggerProps,
	type TPopoverTriggerProps,
	useDrillIn
} from './overlay/Popover';
export { type TPopupOpener } from './internal';
export { PopupSurface, type TPopupSurfaceProps } from './overlay/PopupSurface';
export {
	Row,
	ROW_INTENTS,
	RowCheck,
	RowTrailing,
	SUBMENU_OFFSET,
	SubmenuTrailing,
	type TRowIntent,
	type TRowProps
} from './overlay/Row';
export { type TSubmenuAim, useSubmenuAim } from './overlay/submenu-aim';
export { HelpTip, type THelpTipProps } from './overlay/HelpTip';
export { Tooltip, TooltipSide, type TTooltipProps, type TTooltipSide } from './overlay/Tooltip';

// Layout
export { ActionRow, type TActionRowProps } from './layout/ActionRow';
export { Card, CARD_VARIANTS, cardVariants, type TCardProps } from './layout/Card';
export { ContentRow, type TContentRowProps } from './layout/ContentRow';
export { FloatingBar, FloatingBarHost, FloatingBarLead } from './layout/FloatingBar';
export {
	SettingLinkRow,
	SettingRow,
	type TSettingLinkRowProps,
	type TSettingRowProps
} from './layout/SettingRow';
export {
	SettingsGroup,
	SettingsHeader,
	type TSettingsGroupProps,
	type TSettingsHeaderProps
} from './layout/SettingsGroup';
export {
	ResizeRail,
	SidebarRow,
	SidebarSection,
	TreeRow,
	type TResizeRailProps,
	type TSidebarRowProps,
	type TSidebarSectionProps,
	type TTreeRowProps
} from './layout/Sidebar';
export {
	Tab,
	TAB_SIZES,
	TAB_VARIANTS,
	TabTrack,
	tabVariants,
	type TTabProps,
	type TTabSize,
	type TTabVariant,
	WINDOW_TAB
} from './layout/Tabs';
export { Tile, type TTileProps } from './layout/Tile';
export {
	Toolbar,
	BLOCK_TOOLBAR_GROUP,
	TOOLBAR_MENU_BUTTON_SIZES,
	TOOLBAR_VARIANTS,
	ToolbarButton,
	ToolbarMenuButton,
	ToolbarSeparator,
	type TToolbarButtonProps,
	type TToolbarMenuButtonProps,
	type TToolbarProps,
	type TToolbarVariant
} from './layout/Toolbar';
export { type TWindowHeaderProps, WindowHeader } from './layout/WindowHeader';

// Display
export {
	AVATAR_SIZES,
	Avatar,
	avatarTile,
	type TAvatarProps,
	type TAvatarSize
} from './display/Avatar';
export {
	Badge,
	BADGE_COLORS,
	BADGE_SIZES,
	BADGE_VARIANTS,
	type TBadgeColor,
	type TBadgeProps,
	type TBadgeSize,
	type TBadgeVariant
} from './display/Badge';
export { Chip, type TChipProps } from './display/Chip';
export { EMPTY_STATE_VARIANTS, EmptyState, type TEmptyStateProps } from './display/EmptyState';
export { ErrorBoundary, type TErrorBoundaryProps } from './display/ErrorBoundary';
export { Kbd, KBD_VARIANTS, type TKbdProps } from './display/Kbd';
export { PathText, type TPathTextProps } from './display/PathText';
export { ProgressRing, type TProgressRingProps } from './display/ProgressRing';
export { Spinner } from './display/Spinner';
export { copyText, tellError, toastWithUndo, tryOrTell, type TUndoToast } from './display/tell';
export { type TToast, toasts, type TToastType } from './display/Toast';
// The icons: Lucide's that the app draws, under their `…Icon` names, and the library's own glyphs
export * from './display/icons';

// Dates
export { Calendar, type TCalendarProps } from './date-picker/Calendar';
export { DatePicker, type TDatePickerProps } from './date-picker/DatePicker';

// Helpers for building on the parts
export { blurActive } from './lib/blur-active';
export { cn } from './lib/cn';
export { addDays, addMonths, isoDay, parseDateText, type TDateRange, twoDigits } from './lib/dates';
export { errorMessage } from './lib/error-message';
export { followPointer } from './lib/follow-pointer';
export { focusInPlace, focusOnMount, keepScroll, wholeRowsHeight } from './lib/popup-scroll';
export { foldText, MATCH_KINDS, rankMatch, type TMatch, type TMatchKind } from './lib/rank-match';
export { capitalize } from './lib/text';
export { isComposingKey, isTypingTarget } from './lib/typing-target';
export {
	PaneShownContext,
	type TPaneShown,
	useIsPaneShown,
	usePaneShown,
	useWhileShown
} from './lib/use-pane-shown';
export { type TScrollEdgeProps, useScrollEdges } from './lib/use-scroll-edges';

// The theme contract: the custom properties a theme sets, see tokens/tokens.css
export { THEME_TOKENS, type TThemeToken } from './tokens/theme';
