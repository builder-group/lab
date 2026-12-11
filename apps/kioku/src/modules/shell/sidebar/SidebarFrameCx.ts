import { createState } from 'feature-state';
import { deviceRecord, isBoolean, isFiniteNumber } from '@/environment';
import { tokenPx } from '@/lib';
import { sidebarGivesWay } from '../side-placement';

export const SIDEBAR_WIDTH = { min: 224, max: 330, initial: 240 } as const;

const SIDEBAR_OPEN = deviceRecord({
	name: 'sidebar-open',
	version: 1,
	is: isBoolean,
	fallback: true
});
const SAVED_SIDEBAR_WIDTH = deviceRecord<number>({
	name: 'sidebar-width',
	version: 1,
	is: isFiniteNumber,
	fallback: SIDEBAR_WIDTH.initial
});

/**
 * The window's sidebar column: whether it shows and how wide it is, one for every screen, Home, Kioku settings and a
 * workspace's, so the top bar's toggle works the same on each and nothing moves between them. Kept on the device. What
 * the sidebar holds is each screen's own.
 */
export class SidebarFrameCx {
	readonly $isOpen = createState(SIDEBAR_OPEN.read());
	readonly $width = createState(clampWidth(SAVED_SIDEBAR_WIDTH.read()));
	/** While the sidebar's edge is dragged, so the frame follows it without easing */
	readonly $isResizing = createState(false);

	/** What the side peek takes of the window, `null` while none shows, see `setPeekRoom` */
	private peekRoom: number | null = null;
	/** A normal page's width, read once the first peek asks, the same for as long as the window is open */
	private pageWidth: number | null = null;
	/** Whether the window or the side peek needs the sidebar's room, as `fit` last answered */
	private needsRoom = false;
	/** Whether the sidebar is collapsed for the room, rather than by the person, so it comes back once there is room */
	private isCollapsedForRoom = false;

	mount(): () => void {
		// The sidebar gives way in a window too narrow for it, and comes back as the window widens
		const fit = (): void => this.fit();
		fit();
		window.addEventListener('resize', fit);
		return () => window.removeEventListener('resize', fit);
	}

	open(): void {
		if (!this.$isOpen.get()) {
			this.toggle();
		}
	}

	/**
	 * Shows or hides the sidebar for the person, which is theirs from then on, also while the window or the side peek
	 * needs its room, until the window crosses that line again, see `fit`
	 */
	toggle(): void {
		const next = !this.$isOpen.get();
		this.isCollapsedForRoom = false;
		SIDEBAR_OPEN.write(next);
		this.$isOpen.set(next);
	}

	/** Tells the frame what the side peek takes of the window, `null` while none shows, for `fit` */
	setPeekRoom(peek: number | null): void {
		this.peekRoom = peek;
		this.fit();
	}

	resize(width: number): void {
		this.$isResizing.set(true);
		this.$width.set(clampWidth(width));
	}

	/** Ends a resize of the sidebar: its width is kept, and a sidebar now too wide for the window gives way */
	saveWidth(): void {
		this.$isResizing.set(false);
		SAVED_SIDEBAR_WIDTH.write(this.$width.get());
		this.fit();
	}

	/**
	 * Collapses the sidebar while the window is too narrow for it beside a readable page, or beside the page and the
	 * side peek, by `sidebarGivesWay`, as Notion's does, and brings it back once there is room again, only if it
	 * collapsed it. It acts only as the answer changes, when the window, the peek or a resize of the sidebar crosses the
	 * line, so the person's own choice in between stands: a sidebar they collapsed stays collapsed, and one they showed
	 * in a narrow window stays until the window narrows past the line anew. Kept off the device, so the sidebar opens as
	 * the person left it.
	 */
	private fit(): void {
		const needsRoom = sidebarGivesWay(window.innerWidth, {
			sidebar: this.$width.get(),
			peek: this.peekRoom,
			page: this.peekRoom != null ? (this.pageWidth ??= tokenPx('--w-page-column')) : 0
		});
		if (needsRoom === this.needsRoom) {
			return;
		}
		this.needsRoom = needsRoom;
		if (needsRoom && this.$isOpen.get()) {
			this.isCollapsedForRoom = true;
			this.$isOpen.set(false);
		} else if (!needsRoom && this.isCollapsedForRoom) {
			this.isCollapsedForRoom = false;
			this.$isOpen.set(true);
		}
	}
}

function clampWidth(width: number): number {
	return Math.round(Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, width)));
}
