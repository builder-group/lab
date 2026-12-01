import {
	FileArchiveIcon,
	FileCodeIcon,
	FileIcon,
	FileImageIcon,
	FileMusicIcon,
	FilePlayIcon,
	FileSpreadsheetIcon,
	FileTextIcon,
	PresentationIcon,
	type TIcon
} from '@/components';

/** What a file is, by its extension, for its icon: Notion's kinds, PDF in red */
export type TFileKind =
	| 'pdf'
	| 'image'
	| 'video'
	| 'audio'
	| 'archive'
	| 'spreadsheet'
	| 'slides'
	| 'document'
	| 'code'
	| 'other';

/** The kind of the file at `src`, by its extension */
export function fileKind(src: string): TFileKind {
	const extension = (src.split(/[?#]/)[0] ?? '').split('.').pop()?.toLowerCase() ?? '';
	return KINDS.find(([, extensions]) => extensions.includes(extension))?.[0] ?? 'other';
}

/** The icon of a kind of file */
export function fileIcon(kind: TFileKind): TIcon {
	return ICONS[kind];
}

/** The name a path shows, its last segment without URL escapes */
export function fileName(src: string): string {
	const last = src.split(/[?#]/)[0]?.split('/').pop() ?? src;
	try {
		return decodeURIComponent(last);
	} catch {
		return last;
	}
}

/** Whether `src` is a web link rather than a file beside the page */
export function isWebLink(src: string): boolean {
	return /^[a-z][a-z\d+.-]*:/i.test(src);
}

const KINDS: [TFileKind, string[]][] = [
	['pdf', ['pdf']],
	[
		'image',
		['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'heic', 'svg', 'bmp', 'ico', 'tif', 'tiff']
	],
	['video', ['mp4', 'm4v', 'mov', 'webm', 'ogv', 'avi', 'mkv']],
	['audio', ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac', 'aiff']],
	['archive', ['zip', 'gz', 'tgz', 'tar', 'rar', '7z', 'bz2', 'xz', 'dmg']],
	['spreadsheet', ['csv', 'tsv', 'xls', 'xlsx', 'numbers', 'ods']],
	['slides', ['key', 'ppt', 'pptx', 'odp']],
	['document', ['txt', 'md', 'rtf', 'doc', 'docx', 'pages', 'odt', 'epub']],
	['code', ['json', 'yaml', 'yml', 'xml', 'html', 'css', 'js', 'ts', 'py', 'rs', 'swift', 'sh']]
];

const ICONS: Record<TFileKind, TIcon> = {
	pdf: FileTextIcon,
	image: FileImageIcon,
	video: FilePlayIcon,
	audio: FileMusicIcon,
	archive: FileArchiveIcon,
	spreadsheet: FileSpreadsheetIcon,
	slides: PresentationIcon,
	document: FileTextIcon,
	code: FileCodeIcon,
	other: FileIcon
};
