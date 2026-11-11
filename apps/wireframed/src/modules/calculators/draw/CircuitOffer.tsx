import { useNavigate } from '@tanstack/react-router';
import React from 'react';
import { Button } from '@/components/ui';
import { DiagramThumbnail } from '@/modules/dashboard/DiagramThumbnail';
import { createDiagram } from '@/modules/diagram';
import { EmbeddedCalculator, useCalculatorSettings } from '../shell';
import { drawCalculatorSpec, type DrawnCircuit, type DrawSpec } from './draw';

const BUILD_DELAY_MS = 400;

/** "Draw this circuit": a calculator's answer as a preview, and a button to open it as a diagram. */
export function CircuitOffer(props: { title: string; body: string; summary: string; spec: DrawSpec | null }) {
	const { title, body, summary, spec } = props;
	// Inside the editor's panel a new diagram would take you away from the one you're working on.
	const embedded = React.useContext(EmbeddedCalculator) !== null;
	const { standard, wireUnit } = useCalculatorSettings();
	const navigate = useNavigate();
	const [drawn, setDrawn] = React.useState<DrawnCircuit | null>(null);
	const [error, setError] = React.useState<string | null>(null);
	const [isOpening, setIsOpening] = React.useState(false);
	const key = JSON.stringify(spec);

	React.useEffect(() => {
		if (embedded || !spec) return;
		let cancelled = false;
		const timer = window.setTimeout(() => {
			drawCalculatorSpec(spec, undefined, standard, wireUnit)
				.then((result) => {
					if (cancelled) return;
					setDrawn(result);
					setError(null);
				})
				.catch((cause: Error) => {
					if (cancelled) return;
					setDrawn(null);
					setError(cause.message);
				});
		}, BUILD_DELAY_MS);
		return () => {
			cancelled = true;
			window.clearTimeout(timer);
		};
		// The spec is rebuilt on every render, so its text says when it really changed.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [key, embedded, standard, wireUnit]);

	if (embedded || !spec) return null;

	const open = () => {
		if (!drawn) return;
		setIsOpening(true);
		createDiagram(drawn.name, drawn.doc)
			.then((record) => navigate({ to: '/editor/$diagramId', params: { diagramId: record.id } }))
			.catch((cause: Error) => {
				setError(cause.message);
				setIsOpening(false);
			});
	};

	return (
		<section aria-label="Draw this circuit" className="border-border bg-card overflow-hidden rounded-lg border">
			{drawn ? (
				<DiagramThumbnail doc={drawn.doc} title={`Preview of ${drawn.name}`} className="border-border h-56 w-full border-b" />
			) : !error ? (
				<div className="border-border text-muted-foreground flex h-56 items-center justify-center border-b text-sm">Drawing it…</div>
			) : null}
			<div className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:gap-6">
				<div className="min-w-0 flex-1 space-y-1">
					<p className="text-muted-foreground text-xs">{summary}</p>
					<h3 className="font-display font-semibold">{title}</h3>
					<p className="text-muted-foreground text-sm">{body}</p>
					{error ? (
						<p role="alert" className="text-destructive text-sm">
							Couldn't draw this one: {error}
						</p>
					) : null}
				</div>
				<Button variant="primary" className="shrink-0" disabled={!drawn || isOpening} onClick={open}>
					{isOpening ? 'Opening…' : 'Draw this circuit'}
				</Button>
			</div>
		</section>
	);
}
