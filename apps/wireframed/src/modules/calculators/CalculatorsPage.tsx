import { Link } from '@tanstack/react-router';
import { AppHeader, buttonClass } from '@/components/ui';
import { CALCULATORS } from './registry';
import { CalculatorSettingsProvider, Notice, SettingsBar } from './shell';

const FEATURES = [
	'Automatic wire sizing with voltage drop analysis',
	'Automatic fuse matching and safety checks',
	'PDF export of your wiring diagrams'
];

export function CalculatorsPage() {
	return (
		<div className="min-h-full">
			<AppHeader current="calculators" />
			<CalculatorSettingsProvider>
				<main className="mx-auto max-w-5xl px-4 py-8">
					<h1 className="font-display text-2xl font-semibold">Campervan electrical calculators</h1>
					<p className="text-muted-foreground mt-1 mb-4">
						Interactive tools to help you size and plan every part of your campervan electrical system, from solar panels to fuse ratings.
					</p>
					<SettingsBar />
					<ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
						{CALCULATORS.map((calculator) => (
							<li key={calculator.slug}>
								<Link
									to="/calculators/$slug"
									params={{ slug: calculator.slug }}
									className="border-border bg-card hover:bg-muted flex h-full flex-col gap-1 rounded-lg border p-4"
								>
									<span className="font-display font-semibold">{calculator.title}</span>
									<span className="text-muted-foreground text-sm">{calculator.description}</span>
								</Link>
							</li>
						))}
					</ul>
					<section className="border-border bg-card mt-6 rounded-lg border p-4">
						<h2 className="font-display font-semibold">Size the whole system at once</h2>
						<p className="text-muted-foreground mt-1 text-sm">
							Draw your system as a wiring diagram and get suggested cable sizes, fuses and safety checks for every circuit. It's guidance to verify, not a
							final design.
						</p>
						<ul className="text-muted-foreground mt-2 list-inside list-disc text-sm">
							{FEATURES.map((feature) => (
								<li key={feature}>{feature}</li>
							))}
						</ul>
						<Link to="/dashboard" className={`${buttonClass('secondary')} mt-3 inline-flex`}>
							Open your diagrams
						</Link>
					</section>
					<div className="mt-6">
						<Notice tone="warning" title="Important safety disclaimer">
							<div className="text-muted-foreground space-y-2">
								<p>
									These calculators provide <strong className="text-foreground">estimates and suggestions only</strong>. Results are based on general guidelines
									from BS 7671, EN 1648-2, IEC 60228, ABYC E-11 and the NEC, but{' '}
									<strong className="text-foreground">cannot account for your specific installation conditions</strong>, including ambient temperature, cable
									routing, bundling, ventilation, connector quality, or manufacturer-specific requirements. Naming a standard does not make a design compliant with
									it, or with its local amendments.
								</p>
								<p>
									<strong className="text-foreground">Always have your electrical system designed and verified by a qualified electrician or auto-electrician</strong>{' '}
									before installation. Incorrect wiring can cause fire, electric shock, or death. These calculators are not a substitute for professional advice.
								</p>
							</div>
						</Notice>
					</div>
				</main>
			</CalculatorSettingsProvider>
		</div>
	);
}
