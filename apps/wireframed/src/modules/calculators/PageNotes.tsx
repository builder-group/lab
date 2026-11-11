import { Link, useLocation } from '@tanstack/react-router';
import React from 'react';
import { capacityFootnote, capacityRows, capacityTitle, capacityUsable, chargingFootnote, chargingRange, chargingRows, chargingTitle, relatedOpen, relatedSlugsFor, relatedTitle, safetyNotesFor, type ChargingBank } from './logic/page-panels';
import { CALCULATORS } from './registry';
import { Notice, Panel } from './shell';

/** What a battery bank's usable energy buys, in everyday terms. */
export function CapacityPanel(props: { ah: number; usableWh: number; dod: number }) {
	const { ah, usableWh, dod } = props;
	return (
		<Panel title={capacityTitle(ah)} aside={<span className="text-muted-foreground text-xs">{capacityUsable(usableWh)}</span>}>
			<ul className="grid gap-2 sm:grid-cols-2">
				{capacityRows(usableWh).map((row) => (
					<li key={row.label} className="border-border flex items-baseline justify-between gap-3 rounded-md border p-2">
						<span className="min-w-0">
							<span className="block text-sm">{row.label}</span>
							<span className="text-muted-foreground block text-xs">{row.note}</span>
						</span>
						<span className="font-mono text-sm font-medium whitespace-nowrap">{row.result}</span>
					</li>
				))}
			</ul>
			<p className="text-muted-foreground mt-3 text-xs">{capacityFootnote(usableWh, dod)}</p>
		</Panel>
	);
}

/** How long each usual charging source takes to fill the bank. */
export function ChargingComparisonPanel(props: { bank: ChargingBank }) {
	const { bank } = props;
	const rows = chargingRows(bank);
	const slowest = Math.max(...rows.map((row) => row.hours));
	return (
		<Panel title={chargingTitle} aside={<span className="text-muted-foreground text-xs">{chargingRange(bank.ah)}</span>}>
			<ul className="space-y-2">
				{rows.map((row) => (
					<li key={row.id}>
						<div className="flex items-baseline justify-between gap-3 text-sm">
							<span>
								{row.label} <span className="text-muted-foreground font-mono text-xs">{row.size}</span>
							</span>
							<span className="font-mono text-xs font-medium whitespace-nowrap">{row.time}</span>
						</div>
						<div aria-hidden className="bg-muted mt-1 h-1.5 overflow-hidden rounded-full">
							<div className="bg-primary h-full rounded-full" style={{ width: `${Math.max(4, (row.hours / slowest) * 100)}%` }} />
						</div>
					</li>
				))}
			</ul>
			<p className="text-muted-foreground mt-3 text-xs">{chargingFootnote}</p>
		</Panel>
	);
}

/** Below every calculator page: its safety notes and where to go next. */
export function PageNotes() {
	const { pathname } = useLocation();
	const slug = pathname.replace(/\/+$/, '').split('/').pop() ?? '';
	const safety = safetyNotesFor(slug);
	const related = relatedSlugsFor(slug).flatMap((id) => CALCULATORS.find((entry) => entry.slug === id) ?? []);
	return (
		<>
			{safety.length > 0 ? (
				<div className="mt-6 space-y-2">
					{safety.map((note) => (
						<Notice key={note} tone="warning">
							{note}
						</Notice>
					))}
				</div>
			) : null}
			{related.length > 0 ? (
				<section aria-label={relatedTitle} className="mt-6">
					<h2 className="font-display mb-2 text-sm font-semibold">{relatedTitle}</h2>
					<div className="grid gap-2 sm:grid-cols-3">
						{related.map((entry) => (
							<Link key={entry.slug} to="/calculators/$slug" params={{ slug: entry.slug }} className="border-border hover:bg-muted flex flex-col rounded-lg border p-3 text-sm">
								<span className="font-medium">{entry.title}</span>
								<span className="text-muted-foreground mt-1 line-clamp-2 flex-1 text-xs">{entry.description}</span>
								<span className="text-primary mt-2 text-xs">{relatedOpen} →</span>
							</Link>
						))}
					</div>
				</section>
			) : null}
		</>
	);
}
