import React from 'react';
import { AppHeader } from '@/components/ui';
import { cn } from '@/lib';
import { ClientsSection } from '@/modules/organisation/ClientsSection';
import { OrganisationSection } from '@/modules/organisation/OrganisationSection';
import { PriceBookSection } from '@/modules/pricebook/PriceBookSection';
import { CustomPortTypesSection } from './CustomPortTypesSection';
import { InstallSection } from './InstallSection';
import { DiagramDefaultsSection } from './DiagramDefaultsSection';

const SECTIONS = [
	{ id: 'diagram', label: 'Diagram defaults' },
	{ id: 'organisation', label: 'Organisation' },
	{ id: 'clients', label: 'Clients' },
	{ id: 'prices', label: 'Price book' },
	{ id: 'port-types', label: 'Custom port types' },
	{ id: 'install', label: 'Install' }
] as const;

export function SettingsPage() {
	const [sectionId, setSectionId] = React.useState<(typeof SECTIONS)[number]['id']>('diagram');
	return (
		<div className="min-h-full">
			<AppHeader current="settings" />
			<main className="mx-auto max-w-5xl px-4 py-8">
				<h1 className="font-display mb-1 text-2xl font-semibold">Settings</h1>
				<p className="text-muted-foreground mb-6 text-sm">Saved in this browser only.</p>
				<div className="flex flex-col gap-6 md:flex-row">
					<nav aria-label="Settings sections" className="flex shrink-0 flex-wrap gap-1 md:w-48 md:flex-col">
						{SECTIONS.map((section) => (
							<button
								key={section.id}
								type="button"
								aria-current={section.id === sectionId ? 'page' : undefined}
								onClick={() => setSectionId(section.id)}
								className={cn(
									'rounded-md px-3 py-1.5 text-left text-sm',
									section.id === sectionId ? 'bg-secondary font-medium' : 'text-muted-foreground hover:bg-muted'
								)}
							>
								{section.label}
							</button>
						))}
					</nav>
					<div className="min-w-0 flex-1">
						{sectionId === 'diagram' ? <DiagramDefaultsSection /> : null}
						{sectionId === 'organisation' ? <OrganisationSection /> : null}
						{sectionId === 'clients' ? <ClientsSection /> : null}
						{sectionId === 'prices' ? <PriceBookSection /> : null}
						{sectionId === 'port-types' ? <CustomPortTypesSection /> : null}
						{sectionId === 'install' ? <InstallSection /> : null}
					</div>
				</div>
			</main>
		</div>
	);
}
