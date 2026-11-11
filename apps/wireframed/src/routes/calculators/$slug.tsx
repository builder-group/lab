import { createFileRoute, notFound } from '@tanstack/react-router';
import React from 'react';
import { CALCULATORS } from '@/modules/calculators/registry';

export const Route = createFileRoute('/calculators/$slug')({
	ssr: false,
	loader: ({ params }) => {
		const calculator = CALCULATORS.find((candidate) => candidate.slug === params.slug);
		if (!calculator) throw notFound();
		return { title: calculator.title };
	},
	head: ({ loaderData }) => ({ meta: [{ title: `${loaderData?.title ?? 'Calculator'} · Wireframed` }] }),
	component: CalculatorRoute
});

function CalculatorRoute() {
	const { slug } = Route.useParams();
	const Page = CALCULATORS.find((candidate) => candidate.slug === slug)?.page;
	if (!Page) return null;
	return (
		<React.Suspense fallback={null}>
			<Page />
		</React.Suspense>
	);
}
