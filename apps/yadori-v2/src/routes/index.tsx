import { createFileRoute } from '@tanstack/react-router';
import { useFeatureState } from 'feature-react/state';
import { WindowHeader } from '@/components';
import { appConfig } from '@/environment';
import { Canvas } from '@/modules/canvas';
import { useProjectCx } from '@/modules/project';

export const Route = createFileRoute('/')({
	component: RouteComponent
});

function RouteComponent() {
	return (
		<main className="flex h-screen flex-col">
			<WindowHeader title={appConfig.name} />
			<Canvas />
			<ProjectStatus />
		</main>
	);
}

const ProjectStatus: React.FC = () => {
	const cx = useProjectCx();
	const project = useFeatureState(cx.$document);
	const analysis = useFeatureState(cx.$analysis);

	return (
		<footer
			className="border-line text-ink-muted flex h-7 shrink-0 items-center border-t px-3 text-xs"
			data-testid="project-status"
		>
			{Object.keys(project.placements).length} placed, {analysis?.findings.length ?? 0} checks
		</footer>
	);
};
