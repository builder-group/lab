import { createFileRoute } from '@tanstack/react-router';
import { DashboardPage } from '@/modules/dashboard/DashboardPage';

// Diagrams live in IndexedDB, which only exists in the browser.
export const Route = createFileRoute('/dashboard/')({
	ssr: false,
	component: DashboardPage
});
