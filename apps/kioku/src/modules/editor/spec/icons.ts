import React from 'react';
import {
	AppWindowIcon,
	ArrowUpRightIcon,
	AudioLinesIcon,
	BookmarkIcon,
	CalendarIcon,
	CaptionsIcon,
	ChartColumnIcon,
	ClockIcon,
	CloudIcon,
	CodeIcon,
	Columns2Icon,
	CopyIcon,
	DownloadIcon,
	ExternalLinkIcon,
	EyeIcon,
	FileIcon,
	FileTextIcon,
	FlagIcon,
	FolderOpenIcon,
	GlobeIcon,
	Heading1Icon,
	Heading2Icon,
	Heading3Icon,
	HeartIcon,
	ImageDownIcon,
	ImageIcon,
	LayoutGridIcon,
	LeafIcon,
	LightbulbIcon,
	Link2Icon,
	LinkIcon,
	ListCollapseIcon,
	ListIcon,
	ListOrderedIcon,
	ListTodoIcon,
	MapIcon,
	Maximize2Icon,
	MessageSquareTextIcon,
	MinusIcon,
	NotebookPenIcon,
	PencilIcon,
	PresentationIcon,
	QuoteIcon,
	RectangleVerticalIcon,
	RefreshCwIcon,
	RefreshCwOffIcon,
	ReplaceIcon,
	Rows2Icon,
	ShapesIcon,
	SigmaIcon,
	SlidersHorizontalIcon,
	SmileIcon,
	SquareDashedIcon,
	SquareKanbanIcon,
	SquarePlayIcon,
	StarIcon,
	SunMediumIcon,
	SunriseIcon,
	Table2Icon,
	TableIcon,
	TableOfContentsIcon,
	TextAlignCenterIcon,
	TextAlignEndIcon,
	TextAlignStartIcon,
	TypeIcon,
	WorkflowIcon,
	type TIcon,
	type TIconProps
} from '@/components';
import { PLACE_ICONS, ToggleHeading1Icon, ToggleHeading2Icon, ToggleHeading3Icon } from '@/ui';

/**
 * The icons blocks name in their specs, by name, so a spec is data: a block's own, its `/` menu rows', its actions'
 * and its options'. A block from outside the app picks from these, and never brings an icon of its own. An icon a
 * block's part draws, such as a toolbar's, is the part's and imports `@/components` as any component does.
 */
const BLOCK_ICONS = {
	'app-window': AppWindowIcon,
	'arrow-up-right': ArrowUpRightIcon,
	'audio-lines': AudioLinesIcon,
	'bookmark': BookmarkIcon,
	'captions': CaptionsIcon,
	'code': CodeIcon,
	'columns-2': Columns2Icon,
	'copy': CopyIcon,
	'download': DownloadIcon,
	'external-link': ExternalLinkIcon,
	'eye': EyeIcon,
	'file': FileIcon,
	'file-text': FileTextIcon,
	'folder-open': FolderOpenIcon,
	// A place a page opens in, as `side-peek` is, with the one icon `PLACE_ICONS` gives it
	'full-page': PLACE_ICONS.full_page,
	'heading-1': Heading1Icon,
	'heading-2': Heading2Icon,
	'heading-3': Heading3Icon,
	'image': ImageIcon,
	'image-down': ImageDownIcon,
	'link': LinkIcon,
	'link-2': Link2Icon,
	'list': ListIcon,
	'list-collapse': ListCollapseIcon,
	'list-ordered': ListOrderedIcon,
	'list-todo': ListTodoIcon,
	'maximize-2': Maximize2Icon,
	'message-square-text': MessageSquareTextIcon,
	'minus': MinusIcon,
	'pencil': PencilIcon,
	'quote': QuoteIcon,
	'rectangle-vertical': RectangleVerticalIcon,
	'refresh-cw': RefreshCwIcon,
	'refresh-cw-off': RefreshCwOffIcon,
	'replace': ReplaceIcon,
	'rows-2': Rows2Icon,
	'side-peek': PLACE_ICONS.side_peek,
	'sigma': SigmaIcon,
	'sliders-horizontal': SlidersHorizontalIcon,
	'smile': SmileIcon,
	'square-dashed': SquareDashedIcon,
	'square-play': SquarePlayIcon,
	'table': TableIcon,
	'table-2': Table2Icon,
	'table-of-contents': TableOfContentsIcon,
	'text-align-center': TextAlignCenterIcon,
	'text-align-end': TextAlignEndIcon,
	'text-align-start': TextAlignStartIcon,
	'toggle-heading-1': ToggleHeading1Icon,
	'toggle-heading-2': ToggleHeading2Icon,
	'toggle-heading-3': ToggleHeading3Icon,
	'type': TypeIcon,
	'workflow': WorkflowIcon,
	// For apps' blocks and views, which name an icon from this set in their app.yaml
	'calendar': CalendarIcon,
	'chart-column': ChartColumnIcon,
	'clock': ClockIcon,
	'cloud': CloudIcon,
	'flag': FlagIcon,
	'globe': GlobeIcon,
	'heart': HeartIcon,
	'layout-grid': LayoutGridIcon,
	'leaf': LeafIcon,
	'lightbulb': LightbulbIcon,
	'map': MapIcon,
	'notebook-pen': NotebookPenIcon,
	'presentation': PresentationIcon,
	'shapes': ShapesIcon,
	'square-kanban': SquareKanbanIcon,
	'star': StarIcon,
	'sun': SunMediumIcon,
	'sunrise': SunriseIcon
} as const satisfies Record<string, TIcon>;

/** The name of an icon a block may show, such as `heading-1` */
export type TBlockIcon = keyof typeof BLOCK_ICONS;

/** Whether `name` is an icon of the set, as an app's manifest names one */
export function isBlockIcon(name: string | null | undefined): name is TBlockIcon {
	return name != null && Object.hasOwn(BLOCK_ICONS, name);
}

/** The icon of `name` */
export function blockIcon(name: TBlockIcon): TIcon {
	return BLOCK_ICONS[name];
}

/** Draws the icon of `name`, for a part that shows an icon its spec names, such as an option's choice */
export const BlockIcon: React.FC<TIconProps & { name: TBlockIcon }> = (props) => {
	const { name, ...rest } = props;
	return React.createElement(BLOCK_ICONS[name], rest);
};
