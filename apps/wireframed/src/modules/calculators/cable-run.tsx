import React from 'react';
import { DEFAULT_DROP } from './logic/cable';
import { standardProfile } from './logic/standards';
import { OptionGroup, useCalculatorSettings } from './shell';

/** The chosen drop target, falling back to the standard's first when the standard changes under it. */
export function useDropTarget(initial: number = DEFAULT_DROP): [number, (percent: number) => void] {
	const { standard } = useCalculatorSettings();
	const targets = standardProfile(standard).vdTargets;
	const [percent, setPercent] = React.useState(initial);
	return [targets.some((target) => target.value === percent) ? percent : (targets[0] as { value: number }).value, setPercent];
}

export function DropTargetField(props: { value: number; onChange: (percent: number) => void }) {
	const { value, onChange } = props;
	const { standard } = useCalculatorSettings();
	const targets = standardProfile(standard).vdTargets;
	return (
		<OptionGroup
			label="Max voltage drop"
			value={value}
			onChange={onChange}
			options={targets.map((target) => ({ id: target.value, label: `${target.value}%` }))}
			hint={targets.find((target) => target.value === value)?.label}
		/>
	);
}
