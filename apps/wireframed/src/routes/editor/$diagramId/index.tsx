import { createFileRoute } from '@tanstack/react-router';
import { EditorPage } from '@/modules/editor/EditorPage';

export const Route = createFileRoute('/editor/$diagramId/')({
	ssr: false,
	component: RouteComponent
});

function RouteComponent() {
	const { diagramId } = Route.useParams();
	return <EditorPage key={diagramId} diagramId={diagramId} />;
}
