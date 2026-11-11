import { createFileRoute } from '@tanstack/react-router';
import { CalculatorsPage } from '@/modules/calculators/CalculatorsPage';

export const Route = createFileRoute('/calculators/')({
	ssr: false,
	head: () => ({ meta: [{ title: 'Calculators · Wireframed' }] }),
	component: CalculatorsPage
});
