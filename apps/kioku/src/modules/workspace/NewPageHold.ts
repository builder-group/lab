import { blurActive } from '@/lib';
import { KeyHold } from './key-hold';

/**
 * The keys typed for a new page from asking for it until its title takes the caret, which shows only once its file
 * is written: one `KeyHold` at a time, first for the page about to be made, then for the page made (`giveTo`), until
 * its title takes it (`take`)
 */
export class NewPageHold {
	private held: { path: string | null; hold: KeyHold } | null = null;

	/**
	 * Holds the keys typed from now until the new page about to open takes the caret in its title. The page left
	 * gives up the caret at once, so neither keys nor a paste reach it. Asked for by whatever makes a page to open,
	 * as early as it can.
	 */
	hold(): void {
		const held = this.held;
		if (held?.path == null && held?.hold.isActive === true) {
			return;
		}
		// Those of a page whose title never took them, such as one opened in Markdown mode
		held?.hold.release();
		blurActive();
		this.held = { path: null, hold: new KeyHold() };
	}

	/** Lets the keys held for a page about to be made go, for one whose title takes none, such as one its template names */
	letGo(): void {
		if (this.held?.path === null) {
			this.held.hold.release();
			this.held = null;
		}
	}

	/** Gives the keys held for a page about to be made to the page just made at `path` */
	giveTo(path: string): void {
		if (this.held?.path === null) {
			this.held = { ...this.held, path };
		}
	}

	/**
	 * The keys held for the page or database just made at `path`, once, which its title takes with the caret; `null`
	 * for one opened any other way. The hold may have run out, and the title takes the caret all the same.
	 */
	take(path: string): KeyHold | null {
		const held = this.held;
		if (held?.path !== path) {
			return null;
		}
		this.held = null;
		return held.hold;
	}

	/**
	 * `pending`, a step towards a page `hold` holds keys for. When it fails no page opens, so the keys held for its
	 * title are dropped rather than sent to the page left.
	 */
	async dropOnError<T>(pending: Promise<T>): Promise<T> {
		try {
			return await pending;
		} catch (error) {
			if (this.held?.path === null) {
				this.held.hold.release();
				this.held = null;
			}
			throw error;
		}
	}
}
