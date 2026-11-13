import React from 'react';
import { Button } from '@/components/ui';
import { readTourLevel, writeTourLevel, type TourLevel } from '@/modules/tour/progress';

const LEVELS: { id: TourLevel; title: string; detail: string }[] = [
	{ id: 'diy', title: "I'm a DIYer", detail: 'Explain the electrics as we go' },
	{ id: 'pro', title: "I'm a professional", detail: 'Show me the app and the working, skip the basics' }
];

/** How much the tour of a new system explains. */
export function TourLevelSection() {
	const [level, setLevel] = React.useState<TourLevel | null>(readTourLevel);
	return (
		<div className="mt-8">
			<h4 className="text-sm font-medium">Your tour</h4>
			<p className="text-muted-foreground mb-2 text-xs">How much the tour of a new system explains: the electrics as well, or just the app.</p>
			<div role="radiogroup" aria-label="Your tour" className="grid max-w-xl gap-2 sm:grid-cols-2">
				{LEVELS.map((choice) => (
					<Button
						key={choice.id}
						role="radio"
						aria-checked={level === choice.id}
						className={`h-auto flex-col items-start py-2 text-left whitespace-normal ${level === choice.id ? 'border-primary' : ''}`}
						onClick={() => {
							setLevel(choice.id);
							writeTourLevel(choice.id);
						}}
					>
						<span className="font-medium">{choice.title}</span>
						<span className="text-muted-foreground text-xs">{choice.detail}</span>
					</Button>
				))}
			</div>
		</div>
	);
}
