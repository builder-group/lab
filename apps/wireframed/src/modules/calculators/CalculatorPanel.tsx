import React from 'react';
import { Button } from '@/components/ui';
import type { StandardId } from '@/modules/electrical';
import { EmbeddedCalculator } from './shell';
import { CALCULATORS } from './registry';

/** A calculator in a side sheet over the editor, so its answer can be read beside the diagram. */
export function CalculatorPanel(props: { slug: string; standard: StandardId; voltage: number; onClose: () => void }) {
	const { slug, standard, voltage, onClose } = props;
	const embedded = React.useMemo(() => ({ standard, voltage }), [standard, voltage]);
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const calculator = CALCULATORS.find((candidate) => candidate.slug === slug);

	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);

	return (
		<dialog
			ref={dialogRef}
			aria-labelledby="calculator-panel-title"
			onClose={onClose}
			onClick={(event) => {
				if (event.target === dialogRef.current) dialogRef.current?.close();
			}}
			className="bg-card text-foreground fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-4xl overflow-hidden p-0 shadow-xl backdrop:bg-black/40"
		>
			<div className="flex h-full flex-col">
				<header className="border-border flex items-center justify-between border-b px-4 py-2">
					<h2 id="calculator-panel-title" className="text-sm font-medium">
						{calculator?.title ?? 'Calculator'}
					</h2>
					<Button variant="ghost" aria-label="Close calculator" onClick={() => dialogRef.current?.close()}>
						✕
					</Button>
				</header>
				<div className="min-h-0 flex-1 overflow-y-auto p-4">
					{calculator ? (
						<EmbeddedCalculator.Provider value={embedded}>
							<React.Suspense fallback={<p className="text-muted-foreground text-sm">Loading…</p>}>
								<calculator.page />
							</React.Suspense>
						</EmbeddedCalculator.Provider>
					) : (
						<p className="text-muted-foreground text-sm">This calculator isn't available.</p>
					)}
				</div>
			</div>
		</dialog>
	);
}
