/*
 * The block core: everything a block folder under `blocks/` may import from the editor. Blocks never reach past it
 * into the kernel, its views or the app, which `kioku/block-imports` in `eslint.module-boundaries.js` checks, so a
 * block could later come from outside the app. See `docs/blocks.md`.
 */

export type { TPortalContext } from '../view/BlockPortals';
export { safeHref } from '../model/href';
export { useCodeWrap } from '../state/code-wrap';
export { useEmbedLoading, type TEmbedLoading } from '../state/embed-loading';
export { CAPTION_ACTION, useBlockAction } from './actions';
export { APP_BLOCK_GROUP } from './host';
export { optionValue, type TOptionValue } from './options';
export type {
	TBlockGroup,
	TBlockHost,
	TDatabaseViewProps,
	TFileInfo,
	TLinkIcon,
	TLinkPreview,
	TPreviewFor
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
	type TBlockTraits,
	type TBlockView,
	type TOutlineHeading,
	type TPageOutline,
	type TSetSourceOptions,
	type TShortcut,
	type TSlashEntry
} from './types';
