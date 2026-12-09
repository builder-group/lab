import React from 'react';
import { SidebarRow } from '@/components';
import { headingKeys, type TKernelEditorHandle, type TOutlineHeading } from '../editor';

/**
 * The page panel's Contents: the page's headings as typed, indented by level from the page's smallest, with the
 * heading the reader is in selected as the page scrolls. A click or Enter scrolls the page to the heading, opening
 * the toggles it is in, and leaves the caret where it was, as Notion's outline does. ↑ and ↓ move through the list.
 */
export const PageContents: React.FC<{ editor: TKernelEditorHandle | null }> = (props) => {
	const { editor } = props;
	const headings = useOutline(editor);
	const current = useCurrentHeading(editor, headings);
	const listRef = React.useRef<HTMLDivElement>(null);

	// The selected heading stays in view as the page scrolls
	React.useEffect(() => {
		listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
	}, [current]);

	if (headings == null) {
		return null;
	}
	if (!headings.length) {
		return (
			// In the middle of the panel, as a native pane's and Notion's empty messages sit
			<div className="flex h-full flex-col items-center justify-center gap-0.5 px-2 py-3 text-center">
				<p className="text-subtle text-(length:--row-text)">No headings yet</p>
				<p className="text-faint text-(length:--row-text)">Type # and a space to add one</p>
			</div>
		);
	}
	const smallest = Math.min(...headings.map((h) => h.level));
	// A heading added or renamed redraws its own row alone
	const keys = headingKeys(headings);
	const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
		if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') {
			return;
		}
		const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('button')];
		const at = rows.indexOf(document.activeElement as HTMLElement);
		const next = rows[e.key === 'ArrowDown' ? at + 1 : Math.max(0, at - 1)];
		if (next != null) {
			e.preventDefault();
			next.focus();
		}
	};
	return (
		<div
			ref={listRef}
			role="list"
			aria-label="Contents"
			onKeyDown={onKeyDown}
			className="flex flex-col pt-1 pb-4"
		>
			{headings.map((heading, index) => (
				<div key={keys[index]} role="listitem" className="list-row">
					<SidebarRow
						isCurrent={index === current}
						title={heading.text}
						aria-current={index === current ? 'true' : undefined}
						// A click leaves the focus in the page, so typing goes on where the caret was
						onMouseDown={(e) => e.preventDefault()}
						onClick={() => editor?.revealHeading(index)}
						// The sidebar's row, as every side list's: every heading in the label color, so none reads as
						// disabled, the current one in the sidebar's selection with its label semibold
						style={{ paddingLeft: 8 + (heading.level - smallest) * 12 }}
					>
						<span className="truncate">{heading.text === '' ? 'Untitled' : heading.text}</span>
					</SidebarRow>
				</div>
			))}
		</div>
	);
};

/**
 * The editor's headings, redrawn only when one changes, never for typing elsewhere; `null` until the editor is ready
 */
function useOutline(editor: TKernelEditorHandle | null): readonly TOutlineHeading[] | null {
	const subscribe = React.useCallback(
		(listener: () => void) => editor?.onOutlineChange(listener) ?? (() => {}),
		[editor]
	);
	return React.useSyncExternalStore(subscribe, () => editor?.outline() ?? null);
}

/**
 * The index of the heading the reader is in: the last one scrolled past the top of the page's scrolling panel,
 * or at the page's end the last one in view. Followed on scroll, once a frame.
 */
function useCurrentHeading(
	editor: TKernelEditorHandle | null,
	headings: readonly TOutlineHeading[] | null
): number | null {
	const [current, setCurrent] = React.useState<number | null>(null);
	React.useEffect(() => {
		const element = headings?.length ? editor?.headingElement(0) : null;
		const scroller = element?.closest<HTMLElement>('[data-page-scroll]');
		if (editor == null || headings == null || scroller == null) {
			return;
		}
		let frame = 0;
		const follow = (): void => {
			frame = 0;
			const top = scroller.getBoundingClientRect().top;
			const isAtEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
			let found: number | null = headings.length > 0 ? 0 : null;
			for (let index = 0; index < headings.length; index++) {
				const rect = editor.headingElement(index)?.getBoundingClientRect();
				// A heading in a closed toggle has no box
				if (rect == null || rect.height === 0) {
					continue;
				}
				const offset = rect.top - top;
				if (offset <= PASSED || (isAtEnd && offset < scroller.clientHeight)) {
					found = index;
				}
			}
			setCurrent(found);
		};
		const onScroll = (): void => {
			if (frame === 0) {
				frame = requestAnimationFrame(follow);
			}
		};
		onScroll();
		scroller.addEventListener('scroll', onScroll, { passive: true });
		return () => {
			cancelAnimationFrame(frame);
			scroller.removeEventListener('scroll', onScroll);
		};
	}, [editor, headings]);
	return current;
}

// A heading counts as passed once its top is this close under the panel's top, just past where Contents puts it
const PASSED = 40;
