/*
 * The block core: everything a block folder under `blocks/` may import from the editor. Blocks never reach past it
 * into the kernel, its views or the app, which `kioku/block-imports` in `eslint.module-boundaries.js` checks, so a
 * block could later come from outside the app. See `docs/blocks.md`.
 */

export type { TPortalContext } from '../view/BlockPortals';
export { safeHref } from '../model/href';
export { useCodeWrap } from '../state/code-wrap';
export { CAPTION_ACTION, useBlockAction, useBlockPanel, type TBlockPanel } from './actions';
export { APP_BLOCK_GROUP, APPS_BLOCK_GROUP } from './host';
export { BlockIcon, blockIcon, isBlockIcon, type TBlockIcon } from './icons';
export { optionChange, optionValue, type TOptionValue } from './options';
export type {
	TAppBlockProps,
	TAppsCapability,
	TBlockGroup,
	TBlockHost,
	TDatabaseCapability,
	TDatabaseViewProps,
	TFileInfo,
	TFilesCapability,
	TFrameLoading,
	TFramesCapability,
	TLinkIcon,
	TLinkPreview,
	TLinksCapability,
	TPreviewImages,
	TReferencesCapability,
	TEmbedProps,
	TShownInProps,
	TWatched,
	TWebCapability
} from './host';
export {
	defineBlock,
	type TAttrSpec,
	type TBlockAction,
	type TBlockAttrs,
	type TBlockContent,
	type TBlockDefinition,
	type TBlockFiles,
	type TBlockFromUrl,
	type TBlockMarkdown,
	type TBlockOption,
	type TChoiceOption,
	type TOptionChoice,
	type TSwitchOption,
	type TBlockPartProps,
	type TBlockPlace,
	type TBlockTraits,
	type TBlockView,
	type TOutlineHeading,
	type TPageOutline,
	type TChangeOptions,
	type TShortcut,
	type TSlashEntry
} from './types';
