import { createFileRoute } from '@tanstack/react-router';
import { SettingsPage } from '@/modules/settings/SettingsPage';

// Settings live in the browser, so there's nothing for the server to render.
export const Route = createFileRoute('/settings/')({
	ssr: false,
	component: SettingsPage
});
