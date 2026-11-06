import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { IconMinus, IconPlus, UNFOLD, useShellCx } from '@/modules/shell';
import { niceStep, screenToWorld } from './camera';
import { openCanvasMenu } from './canvas-menu';
import { useCanvasCx } from './CanvasProvider';
import { LabelsLayer } from './LabelsLayer';
import { NextStep } from './NextStep';
import { Overlay } from './Overlay';
import { RollCursor, RollTray } from './RollTray';
import { useClearOfPointer } from './use-clear-of-pointer';
import { Rulers } from './Rulers';
import { SHORTCUTS } from './shortcuts';
import { OVERSCAN } from './scene-dom';
import { SimulateValues } from './Simulate';
import { WorldLayer } from './WorldLayer';
import exampleProject from '../../../fixtures/example-van.yadori?raw';
import { cn } from '@/lib';

/**
 * The stage. An SVG with one transformed world group, in millimetres, under an SVG and an HTML layer for what stays one size
 * on screen. Every pointer event lands here and is hit tested by geometry, so the browser never hit tests the drawing.
 */
export const Canvas: React.FC = () => {
	const cx = useCanvasCx();
	const shell = useShellCx();
	const stageRef = React.useRef<HTMLDivElement>(null);
	const appearance = useFeatureState(shell.$appearance);
	const scene = useFeatureState(cx.$scene);
	const stage = useFeatureState(shell.$stage);
	const hasTray = appearance.adding === 'tray' && appearance.rolls === 'tray';

	// MARK: - Effects

	React.useEffect(() => {
		const stage = stageRef.current;
		if (stage == null) {
			return;
		}
		cx.dom.stage = stage;
		const observer = new ResizeObserver(() => {
			cx.setViewport(stage.clientWidth, stage.clientHeight);
			if (cx.takePendingFit() && stage.clientWidth > 0) {
				cx.zoomToFit(false);
			}
		});
		observer.observe(stage);
		cx.setViewport(stage.clientWidth, stage.clientHeight);
		if (cx.takePendingFit()) {
			cx.zoomToFit(false);
		}

		// Note: React's wheel listener is passive, and this one must stop the page from scrolling
		const onWheel = (event: WheelEvent): void => {
			event.preventDefault();
			const box = stage.getBoundingClientRect();
			const screen = { x: event.clientX - box.left, y: event.clientY - box.top };
			if (event.ctrlKey) {
				// A trackpad pinch arrives as a wheel with Ctrl
				cx.zoomAt(screen, Math.exp(-event.deltaY * 0.01));
			} else if (event.metaKey) {
				cx.zoomAt(screen, Math.exp(-event.deltaY * 0.003));
			} else {
				cx.panBy(-event.deltaX, -event.deltaY);
			}
		};
		// WebKit, as in the desktop app, reports a pinch as gesture events instead
		let gestureScale = 1;
		const onGestureStart = (event: Event): void => {
			event.preventDefault();
			gestureScale = 1;
		};
		const onGestureChange = (event: Event): void => {
			event.preventDefault();
			const gesture = event as Event & { scale: number; clientX: number; clientY: number };
			const box = stage.getBoundingClientRect();
			cx.zoomAt({ x: gesture.clientX - box.left, y: gesture.clientY - box.top }, gesture.scale / gestureScale);
			gestureScale = gesture.scale;
		};
		stage.addEventListener('wheel', onWheel, { passive: false });
		stage.addEventListener('gesturestart', onGestureStart);
		stage.addEventListener('gesturechange', onGestureChange);
		return () => {
			observer.disconnect();
			stage.removeEventListener('wheel', onWheel);
			stage.removeEventListener('gesturestart', onGestureStart);
			stage.removeEventListener('gesturechange', onGestureChange);
			cx.dom.stage = null;
		};
	}, [cx]);

	// Parts that came in, or a new zoom, may need the live drawings set
	React.useEffect(() => {
		cx.updateLiveDrawings();
	}, [cx, scene]);

	// MARK: - UI

	return (
		<div
			aria-label="Canvas"
			className="canvas-stage bg-canvas absolute inset-0 touch-none overflow-clip"
			data-testid="canvas"
			data-work-surface
			onContextMenu={(event) => {
				event.preventDefault();
				const box = event.currentTarget.getBoundingClientRect();
				openCanvasMenu(cx, screenToWorld(cx.$camera.value, { x: event.clientX - box.left, y: event.clientY - box.top }), { x: event.clientX, y: event.clientY });
			}}
			onDragStart={(event) => {
				event.preventDefault();
			}}
			onMouseDown={(event) => {
				// The stage takes focus itself. Left alone, a press would pull focus from a field that has just opened.
				if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) {
					event.preventDefault();
				}
			}}
			onPointerCancel={(event) => {
				cx.router.pointerUp(event.nativeEvent, event.currentTarget);
			}}
			onPointerDown={(event) => {
				cx.router.pointerDown(event.nativeEvent, event.currentTarget);
			}}
			onPointerLeave={() => {
				cx.router.pointerLeave();
			}}
			onPointerMove={(event) => {
				cx.router.pointerMove(event.nativeEvent);
			}}
			onPointerUp={(event) => {
				cx.router.pointerUp(event.nativeEvent, event.currentTarget);
			}}
			ref={stageRef}
			role="application"
			tabIndex={0}
		>
			<div
				className="pointer-events-none absolute inset-0"
				ref={(element) => {
					cx.dom.grid = element;
					if (element != null) {
						cx.dom.applyCamera(cx.$camera.value, true);
					}
				}}
				style={{ backgroundImage: 'radial-gradient(circle, var(--color-grid-dot) 0.75px, transparent 1px)' }}
			/>
			<div
				className="pointer-events-none absolute"
				data-testid="canvas-layers"
				ref={(element) => {
					cx.dom.layers = element;
				}}
				style={{ left: -OVERSCAN, top: -OVERSCAN, transformOrigin: `${OVERSCAN}px ${OVERSCAN}px` }}
			>
				<svg className="absolute inset-0 size-full" data-canvas-id={scene?.canvasId} data-testid="canvas-world-svg">
					<WorldLayer />
				</svg>
				<svg className="absolute inset-0 size-full" data-testid="canvas-overlay">
					<Overlay />
				</svg>
				<LabelsLayer />
			</div>
			<SimulateValues />
			<EmptyHint />
			<NextStep />
			<Rulers />
			<div
				onPointerDown={stopPress}
				onPointerEnter={() => {
					cx.router.pointerLeave();
				}}
				onPointerMove={stopPress}
				onPointerUp={stopPress}
			>
				{/* One row, so the tray stays in the middle while there's room and otherwise stops short of its neighbours */}
				<div className={cn('pointer-events-none absolute right-3 bottom-3 left-[30px] grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-end gap-2 transition-opacity [transition-duration:var(--duration-base)]', stage === UNFOLD.empty && 'opacity-50 hover:opacity-100')}>
					<div className="justify-self-start">
						<ZoomFloat />
					</div>
					<div className="min-w-0">{hasTray ? <RollTray /> : null}</div>
					<div className="justify-self-end">
						<HelpButton />
					</div>
				</div>
				<HelpList />
				<NoticePopover />
			</div>
			<RollCursor />
			<Hint />
		</div>
	);
};

function stopPress(event: React.PointerEvent): void {
	event.stopPropagation();
}

const EmptyHint: React.FC = () => {
	const cx = useCanvasCx();
	const scene = useFeatureState(cx.$scene);
	const drop = useFeatureState(cx.$dropGhost);
	const hasAddPanel = useFeatureState(cx.shell.$appearance).adding === 'panel';
	const isAdding = useFeatureState(cx.add.$origin) != null;
	if (scene == null || scene.placements.length > 0 || scene.frames.length > 0 || scene.notes.length > 0 || drop != null) {
		return null;
	}
	const startFromExample = (): void => {
		cx.project.load(exampleProject, null);
		cx.zoomToFit(false);
		// The panels that come with it have taken their room by the next frame
		requestAnimationFrame(() => {
			requestAnimationFrame(() => {
				cx.zoomToFit(false);
			});
		});
	};
	if (hasAddPanel) {
		return (
			<div className={cn('pointer-events-none absolute inset-0 grid place-items-center transition-opacity [transition-duration:var(--duration-fast)]', isAdding && 'opacity-0')} data-testid="empty-hint">
				<div className="flex flex-col items-center gap-2.5">
					<button
						className="bg-accent text-on-accent shadow-control text-body pointer-events-auto flex h-9 items-center gap-2 rounded-lg pr-3.5 pl-3 font-medium"
						data-testid="empty-add"
						onClick={() => {
							cx.add.open({ kind: 'rail' });
						}}
						onPointerDown={(event) => {
							event.stopPropagation();
						}}
						type="button"
					>
						<IconPlus size={14} />
						Add a part
					</button>
					<button
						className="text-ink-2 hover:text-ink text-ui pointer-events-auto underline decoration-[0.5px] underline-offset-2"
						data-testid="start-from-example"
						onClick={startFromExample}
						onPointerDown={(event) => {
							event.stopPropagation();
						}}
						type="button"
					>
						Start from an example
					</button>
				</div>
			</div>
		);
	}

	return (
		<div className="text-ink-3 text-body pointer-events-none absolute inset-0 grid place-items-center" data-testid="empty-hint">
			<p>
				Drag a part in from the Catalog to start, or{' '}
				<button
					className="text-ink-2 hover:text-ink pointer-events-auto underline decoration-[0.5px] underline-offset-2"
					data-testid="start-from-example"
					onClick={startFromExample}
					onPointerDown={(event) => {
						event.stopPropagation();
					}}
					type="button"
				>
					start from an example
				</button>
				.
			</p>
		</div>
	);
};

const Hint: React.FC = () => {
	const cx = useCanvasCx();
	const hint = useFeatureState(cx.$hint);
	const connect = useFeatureState(cx.$connect);
	const ref = useClearOfPointer();
	if (hint == null || connect != null) {
		return null;
	}

	return (
		<div className="bg-ink text-on-ink text-ui canvas-pop pointer-events-none absolute bottom-[90px] left-1/2 -translate-x-1/2 rounded-sm px-2 py-1 whitespace-nowrap transition-opacity [transition-duration:var(--duration-fast)]" data-testid="hint" ref={ref}>
			{hint}
		</div>
	);
};

/** A scale bar in real millimetres beside the zoom level */
const ZoomFloat: React.FC = () => {
	const cx = useCanvasCx();
	const shell = useShellCx();
	const zoom = useFeatureState(cx.$zoom);
	const step = niceStep(zoom, 44);
	const width = step * zoom;

	return (
		<div className="bg-control shadow-float text-micro text-ink-2 pointer-events-auto flex h-7 items-center gap-1 rounded-md pr-1 pl-2" data-testid="zoom-float">
			<svg aria-hidden className="shrink-0" height={8} width={width + 1}>
				<path d={`M0.5 0.5V7.5M0.5 4H${width + 0.5}M${width + 0.5} 0.5V7.5`} fill="none" stroke="currentColor" strokeWidth={1} />
			</svg>
			<span className="mono-tabular mr-1" data-testid="scale-bar-label">
				{step >= 1000 ? `${step / 1000} m` : `${step} mm`}
			</span>
			<button aria-label="Zoom out" className="hover:bg-hover active:bg-press grid size-5 place-items-center rounded-xs" onClick={() => { cx.zoomBy(1 / 1.5); }} type="button">
				<IconMinus size={12} />
			</button>
			<button
				className="hover:bg-hover active:bg-press mono-tabular h-5 min-w-9 rounded-xs px-0.5 text-center"
				data-testid="zoom-level"
				onClick={(event) => {
					const box = event.currentTarget.getBoundingClientRect();
					shell.openContextMenu({
						x: box.left,
						y: box.top - 8 * 26,
						items: [
							{ label: '50%', onPick: () => { cx.zoomAt({ x: cx.$viewport.value.width / 2, y: cx.$viewport.value.height / 2 }, 0.5 / zoom); } },
							{ label: '100%', keys: '⇧0', onPick: () => { cx.zoomTo100(); } },
							{ label: '200%', onPick: () => { cx.zoomAt({ x: cx.$viewport.value.width / 2, y: cx.$viewport.value.height / 2 }, 2 / zoom); } },
							'separator',
							{ label: 'Zoom to fit', keys: '⇧1', onPick: () => { cx.zoomToFit(); } },
							{ label: 'Zoom to selection', keys: '⇧2', isDisabled: cx.$selection.value.length === 0, onPick: () => { cx.zoomToSelection(); } }
						]
					});
				}}
				title="Zoom"
				type="button"
			>
				{Math.round(zoom * 100)}%
			</button>
			<button aria-label="Zoom in" className="hover:bg-hover active:bg-press grid size-5 place-items-center rounded-xs" onClick={() => { cx.zoomBy(1.5); }} type="button">
				<IconPlus size={12} />
			</button>
		</div>
	);
};

const HelpButton: React.FC = () => {
	const cx = useCanvasCx();
	const isOpen = useFeatureState(cx.$isHelpOpen);

	return (
		<button
			aria-expanded={isOpen}
			aria-label="Shortcuts"
			className="bg-control shadow-float text-ink-2 hover:text-ink text-ui pointer-events-auto grid size-7 place-items-center rounded-md"
			data-help-button
			data-testid="help-button"
			onClick={() => {
				cx.$isHelpOpen.set(!isOpen);
			}}
			title="Shortcuts (?)"
			type="button"
		>
			?
		</button>
	);
};

const HelpList: React.FC = () => {
	const cx = useCanvasCx();
	const isOpen = useFeatureState(cx.$isHelpOpen);
	const isSoundOn = useFeatureState(cx.$isSoundOn);
	const popoverRef = React.useRef<HTMLDivElement>(null);
	const hasAddPanel = useFeatureState(cx.shell.$appearance).adding === 'panel';

	// A press anywhere else closes it, as any popover does. Esc is the shortcuts' to handle.
	React.useEffect(() => {
		if (!isOpen) {
			return;
		}
		const onPress = (event: PointerEvent): void => {
			const target = event.target as Element;
			if (popoverRef.current?.contains(target) !== true && target.closest('[data-help-button]') == null) {
				cx.$isHelpOpen.set(false);
			}
		};
		window.addEventListener('pointerdown', onPress, true);
		return () => {
			window.removeEventListener('pointerdown', onPress, true);
		};
	}, [cx, isOpen]);

	if (!isOpen) {
		return null;
	}

	return (
		<div className="bg-control shadow-popover canvas-pop @container absolute right-3 bottom-12 z-20 max-h-[calc(100%-68px)] w-[552px] max-w-[calc(100%-24px)] overflow-y-auto rounded-lg p-3" data-testid="shortcuts" ref={popoverRef}>
			<div className="gap-5 @[480px]:columns-2">
				{SHORTCUTS.map(({ group, items }) => (
					<section className="mb-3 break-inside-avoid last:mb-0" key={group}>
						<h3 className="text-label text-ink-2 mb-1 font-medium">{group}</h3>
						{items.filter(({ keys }) => hasAddPanel || (keys !== 'A' && keys !== 'M')).map(({ keys, action }) => (
							<div className="text-ui flex items-baseline justify-between gap-3 py-0.5" key={action}>
								<span className="text-ink">{action}</span>
								<kbd className="mono-tabular text-micro text-ink-2 shrink-0">{keys}</kbd>
							</div>
						))}
					</section>
				))}
			</div>
			<label className="border-line text-ui mt-2 flex items-center gap-2 border-t pt-2">
				<input
					checked={isSoundOn}
					onChange={(event) => {
						cx.$isSoundOn.set(event.currentTarget.checked);
					}}
					type="checkbox"
				/>
				A soft tick on a snap
			</label>
			{hasAddPanel ? (
				<div className="text-ui mt-1.5 flex gap-3">
					<button
						className="text-ink-2 hover:text-ink underline decoration-[0.5px] underline-offset-2"
						data-testid="help-guide"
						onClick={() => {
							cx.$isHelpOpen.set(false);
							cx.shell.openRight({ kind: 'guide', articleId: null });
						}}
						type="button"
					>
						Open the Guide
					</button>
					<button
						className="text-ink-2 hover:text-ink underline decoration-[0.5px] underline-offset-2"
						data-testid="help-agent"
						onClick={() => {
							cx.$isHelpOpen.set(false);
							cx.shell.openRight({ kind: 'agent' });
						}}
						type="button"
					>
						Connect an agent
					</button>
				</div>
			) : null}
		</div>
	);
};

const NoticePopover: React.FC = () => {
	const cx = useCanvasCx();
	const notice = useFeatureState(cx.$notice);
	if (notice == null) {
		return null;
	}

	return (
		<div className="bg-control shadow-popover canvas-pop absolute right-12 bottom-3 z-10 w-72 rounded-lg p-3" data-testid="notice" key={notice.id}>
			<h3 className="text-body text-ink mb-1 font-semibold">{notice.title}</h3>
			<p className="text-ui text-ink-2">{notice.body}</p>
			<div className="mt-2 flex gap-3">
				{notice.canUndo ? (
					<button
						className="text-ui text-accent-strong font-medium"
						onClick={() => {
							cx.undo();
							cx.$notice.set(null);
						}}
						type="button"
					>
						Undo
					</button>
				) : null}
				<button
					className="text-ui text-ink-2"
					onClick={() => {
						cx.$notice.set(null);
					}}
					type="button"
				>
					OK
				</button>
			</div>
		</div>
	);
};
