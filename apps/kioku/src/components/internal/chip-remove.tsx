import React from 'react';
import { XIcon } from '../display/icons';

/**
 * The × inside a `Chip` or a `Badge`, the last thing in it, which removes the value it names: 16px with a fill on hover,
 * as Notion's "Remove token". A press doesn't take the keys from a picker's search.
 */
export const ChipRemove: React.FC<{ label: string; onRemove: () => void }> = (props) => {
	const { label, onRemove } = props;
	return (
		<button
			type="button"
			aria-label={label}
			onPointerDown={(event) => event.preventDefault()}
			onClick={(event) => {
				event.stopPropagation();
				onRemove();
			}}
			className="hover:bg-fill-hover focus-visible:outline-ring flex size-4 shrink-0 items-center justify-center rounded-(--radius-inline) text-current opacity-55 outline-none hover:opacity-100"
		>
			<XIcon className="size-(--icon-xs)" />
		</button>
	);
};
