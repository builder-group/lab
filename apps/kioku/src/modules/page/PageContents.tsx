import React from 'react';
import { Button } from '@/components';
import { cn } from '@/lib';
import type { THeadingEntry, TKernelEditorHandle } from '../editor';
import { useEditorValue } from './use-editor-value';

/**
 * The page panel's Contents: the page's headings as typed, indented by level from the page's smallest, with the
 * heading the reader is in selected as the page scrolls. A click or Enter scrolls the page to the heading, opening
 * the toggles it is in, and leaves the caret where it was, as Notion's outline does. ↑ and ↓ move through the list.
 */
export const PageContents: React.FC<{ editor: TKernelEditorHandle | null }> = (props) => {
	const { editor } = props;
	const headings = useEditorValue(editor, (e) => e.outline());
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
				<p className="text-subtle text-sm">No headings yet</p>
				<p className="text-faint text-xs">Type # and a space to add one</p>
			</div>
		);
	}
	const smallest = Math.min(...headings.map((h) => h.level));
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
			{headings.map((heading) => (
				<div key={heading.pos} role="listitem" className="list-row">
					<Button
						variant="bare"
						size="auto"
						title={heading.text}
						aria-current={heading.pos === current ? 'true' : undefined}
						// A click leaves the focus in the page, so typing goes on where the caret was
						onMouseDown={(e) => e.preventDefault()}
						onClick={() => editor?.reveal(heading.pos)}
						style={{ paddingLeft: 8 + (heading.level - smallest) * 12 }}
						// The side lists' rows, History's beside it, as the sidebar's: every heading in the label color, so none
						// reads as disabled, the current one in the sidebar's selection with its label semibold, and hover a
						// lighter fill than the selection
						className={cn(
							'text-base-content focus-visible:outline-ring-inset flex h-(--h-row) w-full min-w-0 justify-start rounded-(--radius-sidebar-row) pr-2 text-left text-sm',
							heading.pos === current
								? 'bg-fill-sidebar-selected font-semibold'
								: 'hover:bg-fill-sidebar-hover active:bg-fill-pressed'
						)}
					>
						<span className="truncate">{heading.text === '' ? 'Untitled' : heading.text}</span>
					</Button>
				</div>
			))}
		</div>
	);
};

/**
 * The position of the heading the reader is in: the last one scrolled past the top of the page's scrolling panel,
 * or at the page's end the last one in view. Followed on scroll, once a frame.
 */
function useCurrentHeading(
	editor: TKernelEditorHandle | null,
	headings: THeadingEntry[] | null
): number | null {
	const [current, setCurrent] = React.useState<number | null>(null);
	React.useEffect(() => {
		const first = headings?.[0];
		const element = first != null ? editor?.blockElement(first.pos) : null;
		const scroller = element?.closest<HTMLElement>('[data-page-scroll]');
		if (editor == null || headings == null || scroller == null) {
			return;
		}
		let frame = 0;
		const follow = (): void => {
			frame = 0;
			const top = scroller.getBoundingClientRect().top;
			const isAtEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
			let found: number | null = headings[0]?.pos ?? null;
			for (const heading of headings) {
				const rect = editor.blockElement(heading.pos)?.getBoundingClientRect();
				// A heading in a closed toggle has no box
				if (rect == null || rect.height === 0) {
					continue;
				}
				const offset = rect.top - top;
				if (offset <= PASSED || (isAtEnd && offset < scroller.clientHeight)) {
					found = heading.pos;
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
