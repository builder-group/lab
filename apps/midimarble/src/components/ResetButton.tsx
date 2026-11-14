import { RotateCcw } from 'lucide-react';
import React from 'react';

/**
 * A ↺ that gives a value back to where it comes from, such as the theme. Inside a field or picker row it sits at the
 * right end, as the file and anchor buttons do, and shows while the row is hovered or it has focus, so the field keeps
 * its width; in a section's header it stays shown, resetting the whole section.
 */
export const ResetButton: React.FC<{ label: string; title: string; onReset: () => void }> = (props) => {
	const { label, title, onReset } = props;
	return (
		<button className="mm-icon-button mm-reset" data-size="small" onClick={onReset} title={title} aria-label={`Reset ${label}`} type="button">
			<RotateCcw size={12} strokeWidth={1.9} />
		</button>
	);
};
