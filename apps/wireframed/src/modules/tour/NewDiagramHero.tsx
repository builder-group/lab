import React from 'react';
import { Button } from '@/components/ui';
import type { BuildType } from '@/modules/generator/questions/design';
import { BUILD_TILES } from '@/modules/generator/questions/DesignQuestionsPanel';

const HERO_KEY = 'wireframe.new-diagram-hero.v1';

function isHeroOn(): boolean {
	try {
		return localStorage.getItem(HERO_KEY) !== 'off';
	} catch {
		return true;
	}
}

function turnHeroOff(): void {
	try {
		localStorage.setItem(HERO_KEY, 'off');
	} catch {
		// It just shows again on the next new diagram.
	}
}

/** The choices on an empty diagram. */
export function NewDiagramHero(props: { onBrowse: () => void; onChoose: () => void; onBuild: (buildType: BuildType) => void; onDismiss: () => void }) {
	const { onBrowse, onChoose, onBuild, onDismiss } = props;
	const [isOpen, setIsOpen] = React.useState(isHeroOn);
	const dismiss = () => {
		setIsOpen(false);
		onDismiss();
	};
	if (!isOpen) return null;
	return (
		<div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
			<div
				role="dialog"
				aria-label="Start your diagram"
				onKeyDown={(event) => {
					if (event.key === 'Escape') dismiss();
				}}
				className="border-border bg-card pointer-events-auto w-full max-w-md rounded-lg border p-5 shadow-lg"
			>
				<h2 className="font-display text-lg font-semibold">What are you wiring up?</h2>
				<p className="text-muted-foreground mb-4 text-sm">Pick a build and you get a sized, fused diagram.</p>
				<p className="text-muted-foreground mb-1 text-xs">Not sure where to start? Pick a build and answer as you go.</p>
				<div className="mb-3 grid grid-cols-2 gap-2">
					{BUILD_TILES.map((tile) => (
						<button key={tile.id} type="button" className="border-border hover:bg-muted focus-visible:ring-primary flex flex-col items-start rounded-md border p-2 text-left focus-visible:ring-2 focus-visible:outline-none" onClick={() => onBuild(tile.id)}>
							<span className="text-sm font-medium">{tile.title}</span>
							<span className="text-muted-foreground text-xs">{tile.hint}</span>
						</button>
					))}
				</div>
				<div className="grid gap-2">
					<Button onClick={onBrowse}>Browse templates</Button>
					<Button variant="ghost" onClick={dismiss}>
						Start with a blank diagram
					</Button>
				</div>
				<p className="text-muted-foreground mt-3 text-center text-xs">
					Rather start from a template?{' '}
					<button type="button" className="text-primary hover:underline" onClick={onChoose}>
						Help me choose
					</button>
				</p>
				<div className="mt-2 text-center">
					<button
						type="button"
						className="text-muted-foreground text-xs hover:underline"
						onClick={() => {
							turnHeroOff();
							dismiss();
						}}
					>
						Don't show this again
					</button>
				</div>
			</div>
		</div>
	);
}
