import { createState } from 'feature-state';
import type { TCore } from '@/environment/core';
import type { ShellCx } from '@/modules/shell';

/** One selected thing */
export interface TCanvasRef {
	kind: 'placement' | 'frame' | 'run' | 'joint' | 'note';
	id: string;
}

/** What a check points at */
export interface TFindingTarget {
	instanceKey: string;
	placementIds: string[];
	runIds: string[];
}

/** What the panels need from the canvas. A `CanvasCx` that has these members can be passed straight in. */
export interface TCanvasApi {
	readonly $selection: ReturnType<typeof createState<TCanvasRef[]>>;
	/** The roll in hand, by its material. Undefined when nothing is picked up, null for the undecided roll. */
	readonly $heldMaterial: ReturnType<typeof createState<string | null | undefined>>;
	select(refs: TCanvasRef[]): void;
	/** Pans to a check and opens its pin */
	focusFinding(finding: TFindingTarget): void;
	/** Pans to these things and selects them */
	focusItems(refs: TCanvasRef[]): void;
}

/**
 * Stands in for the canvas's own selection until its API lands: it holds the selection, reports it to the shell and
 * shows the canvas that holds what's asked for. Nothing else in the panels knows the difference.
 */
export class StandInCanvasApi implements TCanvasApi {
	readonly $selection = createState<TCanvasRef[]>([]);
	readonly $heldMaterial = createState<string | null | undefined>(undefined);
	/** What was last asked to come into view, for tests */
	readonly $lastFocus = createState<TCanvasRef[] | TFindingTarget | null>(null);

	constructor(
		private readonly shell: ShellCx,
		private readonly document: () => TCore.Project
	) {
		this.$heldMaterial.listen(() => {
			this.reportToShell();
		});
	}

	select(refs: TCanvasRef[]): void {
		this.$selection.set(refs);
		this.reportToShell();
	}

	private reportToShell(): void {
		this.shell.$hasSelection.set(this.$selection.value.length > 0 || this.$heldMaterial.value != null);
	}

	focusItems(refs: TCanvasRef[]): void {
		this.$lastFocus.set(refs);
		this.showCanvasOf(refs);
		this.select(refs);
	}

	focusFinding(finding: TFindingTarget): void {
		this.$lastFocus.set(finding);
		const refs: TCanvasRef[] = [...finding.placementIds.map((id) => ({ kind: 'placement' as const, id })), ...finding.runIds.map((id) => ({ kind: 'run' as const, id }))];
		this.showCanvasOf(refs);
		this.select(refs);
	}

	private showCanvasOf(refs: TCanvasRef[]): void {
		const project = this.document();
		for (const ref of refs) {
			const canvasId = canvasIdOf(project, ref);
			if (canvasId != null) {
				this.shell.showCanvas(canvasId);
				return;
			}
		}
	}
}

export function canvasIdOf(project: TCore.Project, ref: TCanvasRef): string | null {
	switch (ref.kind) {
		case 'placement':
			return project.placements[ref.id]?.canvasId ?? null;
		case 'frame':
			return project.frames[ref.id]?.canvasId ?? null;
		case 'run':
			return project.runs[ref.id]?.canvasId ?? null;
		case 'note':
			return project.notes[ref.id]?.canvasId ?? null;
		case 'joint': {
			const joint = project.joints[ref.id];
			return joint != null ? (project.placements[joint.a.placementId]?.canvasId ?? null) : null;
		}
	}
}
