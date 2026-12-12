import { missingApp } from './app/app';
import { audio } from './audio/audio';
import { bookmark } from './bookmark/bookmark';
import { callout } from './callout/callout';
import { code } from './code/code';
import { column, columns } from './columns/columns';
import { contents } from './contents/contents';
import { databaseView } from './database-view/database-view';
import { divider } from './divider/divider';
import { embed } from './embed/embed';
import { file } from './file/file';
import { frame } from './frame/frame';
import { heading } from './heading/heading';
import { image, video } from './image/image';
import { bulleted, numbered, todo } from './list/list';
import { math } from './math/math';
import { mermaid } from './mermaid/mermaid';
import { pdf } from './pdf/pdf';
import { quote } from './quote/quote';
import { embedded, synced } from './synced/synced';
import { table } from './table/table';
import { text } from './text/text';
import { toggle } from './toggle/toggle';

/*
 * The kernel's built-in blocks, one folder each: the spec, and the React parts of its view when it has any. See
 * `docs/blocks.md`.
 */

/** The blocks the kernel knows, in the order menus list them */
export const BUILT_IN_BLOCKS = [
	text,
	heading,
	bulleted,
	numbered,
	todo,
	toggle,
	code,
	math,
	quote,
	callout,
	divider,
	table,
	image,
	video,
	audio,
	pdf,
	file,
	bookmark,
	embed,
	mermaid,
	databaseView,
	// An app's block no installed app claims; installed apps' blocks join an editor's registry from their manifests
	missingApp,
	// After the table, so `/table` still makes a table
	contents,
	synced,
	embedded,
	columns,
	column,
	// Claims a container no other block does, so it comes last
	frame
];

export { APP_SETTINGS_ID, appBlock, type TAppBlockEntry } from './app/app';
