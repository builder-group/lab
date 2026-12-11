import { toasts } from '@/components';
import {
	addFileBytes,
	commands,
	isErrorKind,
	mediaUrl,
	type FileSize,
	type PreviewFor
} from '@/environment';
import { fileSize } from '@/lib';

/** An image to add to a workspace: a file picked in the app's dialog, or its bytes in the browser */
export type TAddedFile = { source: string } | { name: string; bytes: Uint8Array };

/** A file a page links: its size in bytes, and what that means for the workspace's backup */
export interface TFileInfo {
	size: number;
	note: FileSize;
}

/** What a web page says about itself, with its image and icon as the page links them */
export interface TPagePreview {
	title: string | null;
	description: string | null;
	image: string | null;
	icon: string | null;
}

/**
 * The files pages link, such as images, PDFs and a bookmark's preview. Rust finds a file by how a page links it, puts
 * new ones in the page's folder and says how the page links them (`kioku_format::media`); here `base` is the page's
 * file, or a database's `database.yaml`. What it adds ends in the workspace's `afterWrite`, like every write.
 */
export class WorkspaceMedia {
	constructor(
		private readonly root: string,
		private readonly afterWrite: (paths: readonly string[]) => Promise<void>
	) {}

	/**
	 * A URL that loads the file `base` links as `src`, `null` for a web or data address, which loads as it is and
	 * which callers take or leave
	 */
	url(base: string, src: string): string | null {
		return URL.canParse(src) ? null : mediaUrl(this.root, base, src);
	}

	/**
	 * Adds an image for the page or database whose file is `base`, such as an uploaded icon or cover, in the folder
	 * beside the page, and returns how its frontmatter names it
	 */
	async addImage(base: string, file: TAddedFile): Promise<string> {
		const added =
			'source' in file
				? await commands.copyFile(this.root, base, file.source, 'value')
				: await addFileBytes(this.root, base, file.name, file.bytes, 'value');
		await this.afterWrite([added.path]);
		return added.link;
	}

	/**
	 * Adds a file pasted, dropped or uploaded into the page whose file is `base`, in the folder beside it, and returns
	 * how the page's Markdown links it; `null` when it is refused, which a toast says. A large file is added with a
	 * note: over 50 MB it slows every sync, and over GitHub's 100 MB it stays on this Mac, or, while GitHub is the
	 * backup, isn't added at all, since it would stop the backup. See `sync::sizes`.
	 */
	async addFile(base: string, file: File): Promise<string | null> {
		const name = `“${file.name}”`;
		const size = fileSize(file.size);
		const note = await commands.fileSizeForBackup(this.root, file.size);
		if (note === 'tooLarge') {
			toasts.add({
				title: `Couldn't add ${name}`,
				description: `It's ${size}, and GitHub, where this workspace is backed up, takes files up to 100 MB. Keep it outside the workspace, or make it smaller.`,
				type: 'error'
			});
			return null;
		}
		const bytes = new Uint8Array(await file.arrayBuffer());
		const added = await addFileBytes(this.root, base, file.name, bytes, 'markdown');
		await this.afterWrite([added.path]);
		if (note === 'onlyHere') {
			toasts.add({
				title: `${name} stays only on this Mac`,
				description: `It's ${size}, and GitHub takes files up to 100 MB, so it can't go to a GitHub backup later.`,
				type: 'warning'
			});
		} else if (note === 'large') {
			toasts.add({
				title: `${name} is ${size}`,
				description: 'Large files make every sync slower.'
			});
		}
		return added.link;
	}

	/**
	 * What the page at `url` says about itself, for a bookmark, an embed or a mention on the page whose file is `base`,
	 * with its image and icon kept beside the page and named as the page links them, see `link_previews::preview`
	 */
	async linkPreview(
		base: string,
		url: string,
		purpose: PreviewFor,
		replacing?: string
	): Promise<TPagePreview> {
		const { files, ...preview } = await commands.linkPreview(
			this.root,
			base,
			url,
			purpose,
			replacing ?? null
		);
		if (files.length > 0) {
			await this.afterWrite(files);
		}
		return preview;
	}

	/**
	 * The size of a file the page whose file is `base` links as `src`, and what it means for the backup; `null` for a
	 * file that isn't there
	 */
	async fileInfo(base: string, src: string): Promise<TFileInfo | null> {
		const path = await commands.mediaPath(base, src);
		if (path == null) {
			return null;
		}
		try {
			const size = await commands.fileSize(this.root, path);
			return { size, note: await commands.fileSizeForBackup(this.root, size) };
		} catch (error) {
			if (isErrorKind(error, 'notFound')) {
				return null;
			}
			throw error;
		}
	}

	/** Opens a file the page whose file is `base` links as `src` in its default app, such as a PDF in Preview */
	async openFile(base: string, src: string): Promise<void> {
		const path = await commands.mediaPath(base, src);
		if (path != null) {
			await commands.openFile(this.root, path);
		}
	}

	/** Shows a file the page whose file is `base` links as `src` in Finder */
	async revealFile(base: string, src: string): Promise<void> {
		const path = await commands.mediaPath(base, src);
		if (path != null) {
			await commands.revealInFinder(this.root, path);
		}
	}
}
