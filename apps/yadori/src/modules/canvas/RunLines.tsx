import React from 'react';
import type { TSceneRun } from './scene';

/** A connection's line as its look says, in millimetres. Its width comes from `--z` on an ancestor. */
export const RunLines: React.FC<TRunLinesProps> = (props) => {
	const { run, d, ...rest } = props;
	const { look, isUndecided, width } = run;
	const style = { '--line': look.color, '--w': width != null ? `${String(width)}px` : '0px' } as React.CSSProperties;
	const pattern = isUndecided ? 'undecided' : look.pattern;

	return (
		<g data-pattern={pattern} style={style} {...rest}>
			<path className="canvas-run" d={d} />
			{pattern === 'hollow' ? <path className="canvas-run-bore" d={d} /> : null}
			{pattern === 'multi' || look.stripes.length > 1 ? (
				<path className="canvas-run-stripe" d={d} style={{ '--stripe': look.stripes[1] ?? 'var(--color-canvas)' } as React.CSSProperties} />
			) : null}
		</g>
	);
};

interface TRunLinesProps extends React.SVGProps<SVGGElement> {
	run: TSceneRun;
	d: string;
	'data-run'?: string;
}
