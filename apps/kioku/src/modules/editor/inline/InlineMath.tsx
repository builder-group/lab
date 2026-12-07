import React from 'react';
import { Button, Input, Popover, PopoverContent } from '@/components';
import { focusOnMount } from '@/lib';
import { MathView } from '../blocks/math/MathView';
import type { TPortalContext } from '../view/BlockPortals';

/**
 * An equation in text. Clicking it opens its source in a popover, like Notion's; Enter or a click outside keeps
 * the change, Escape drops it. A new, empty equation opens right away, and one left empty is removed.
 */
export const InlineMath: React.FC<TInlineMathProps> = (props) => {
	const { value, readOnly, onChange } = props;
	const anchorRef = React.useRef<HTMLSpanElement>(null);
	const [draft, setDraft] = React.useState<string | null>(value === '' && !readOnly ? '' : null);

	const close = (keep: boolean): void => {
		if (draft == null) {
			return;
		}
		setDraft(null);
		const next = keep ? draft.trim() : value;
		if (next !== value || next === '') {
			onChange(next);
		}
	};

	return (
		<>
			<span
				ref={anchorRef}
				className="kioku-math-inline-view"
				onMouseDown={(event) => {
					if (!readOnly) {
						event.preventDefault();
						setDraft(value);
					}
				}}
			>
				<MathView source={value} isDisplay={false} placeholder="New equation" />
			</span>
			<Popover
				open={draft != null}
				onOpenChange={(isOpen, details) => {
					if (!isOpen) {
						close(details.reason !== 'escape-key');
					}
				}}
			>
				<PopoverContent
					anchor={anchorRef}
					className="flex w-(--w-menu-xl) items-center gap-2 p-1.5"
				>
					<Input
						ref={focusOnMount}
						size="large"
						font="mono"
						aria-label="Equation"
						placeholder="E = mc^2"
						value={draft ?? ''}
						onChange={(event) => setDraft(event.target.value)}
						onKeyDown={(event) => {
							if (event.key === 'Enter') {
								event.preventDefault();
								close(true);
							}
						}}
					/>
					<Button size="regular" intent="primary" onClick={() => close(true)}>
						Done
					</Button>
				</PopoverContent>
			</Popover>
		</>
	);
};

interface TInlineMathProps extends TPortalContext {
	value: string;
	/** The new source; empty removes the equation */
	onChange: (value: string) => void;
}
