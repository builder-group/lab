import * as React from 'react';
import type { DiagramDoc, DiagramNode, Rect } from '@/modules/diagram/types';
import { dimmedOutside, framingHold, framingQueue, revealSchedule, roomAround, scopeBounds, scopeNodeIds, type QuestionScope } from '@/modules/generator/questions/framing';

const isStill = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * What the canvas does around the questions: a first build fades in, then the view
 * moves to each question's part of the drawing and dims the rest, and a rebuild keeps that framing.
 */
export function useQuestionFraming(props: {
	nodes: DiagramNode[];
	frame: (rect: Rect, options?: { animate?: boolean; maxScale?: number }) => void;
	fitAll: (target?: DiagramDoc, animate?: boolean) => void;
	scope: QuestionScope | null;
}) {
	const { nodes, frame, fitAll, scope } = props;
	const [focus, setFocus] = React.useState<QuestionScope | null>(null);
	const [reveal, setReveal] = React.useState<{ id: number } | null>(null);
	const latest = React.useRef({ nodes, frame, fitAll });
	latest.current = { nodes, frame, fitAll };
	const focusRef = React.useRef<QuestionScope | null>(null);
	const lastScope = React.useRef<QuestionScope | null>(null);
	const pendingPart = React.useRef<QuestionScope | null>(null);

	const showFocus = React.useCallback((next: QuestionScope | null) => {
		focusRef.current = next;
		setFocus(next);
	}, []);
	const framePart = (rect: Rect, animate: boolean) => latest.current.frame(roomAround(rect), { animate, maxScale: 1 });

	const queueRef = React.useRef<ReturnType<typeof framingQueue<QuestionScope>> | null>(null);
	const spotlightRef = React.useRef<(next: QuestionScope | null) => void>(() => undefined);
	queueRef.current ??= framingQueue<QuestionScope>((next) => spotlightRef.current(next));
	const queue = queueRef.current;

	const spotlight = (next: QuestionScope | null) => {
		lastScope.current = next;
		if (queue.offer(next)) return;
		pendingPart.current = null;
		if (!next) {
			showFocus(null);
			return;
		}
		if (next.ids.length === 0) {
			showFocus(null);
			latest.current.fitAll(undefined, true);
			return;
		}
		const bounds = scopeBounds(latest.current.nodes, scopeNodeIds(latest.current.nodes, next));
		if (next.kind === 'part') {
			if (!bounds) {
				pendingPart.current = next;
				return;
			}
			showFocus(next);
			framePart(bounds, true);
			return;
		}
		showFocus(next);
		if (bounds) latest.current.frame(bounds, { animate: true });
		else latest.current.fitAll(undefined, true);
	};
	spotlightRef.current = spotlight;

	const scopeKey = scope ? `${scope.kind}:${scope.ids.join(' ')}` : null;
	const scopeRef = React.useRef(scope);
	scopeRef.current = scope;
	React.useEffect(() => {
		spotlightRef.current(scopeRef.current);
	}, [scopeKey]);
	React.useEffect(() => () => queue.cancel(), [queue]);

	const dimmedNodeIds = React.useMemo(() => dimmedOutside(nodes, scopeNodeIds(nodes, focus)), [nodes, focus]);

	return {
		dimmedNodeIds,
		reveal,
		/** After a build lands: the first plays the reveal and waits to frame, later ones keep the question in view. */
		onBuilt: React.useCallback(
			(doc: DiagramDoc, wasEmpty: boolean) => {
				if (wasEmpty) {
					const total = isStill() ? 0 : revealSchedule(doc.nodes, doc.wires).total;
					setReveal({ id: Date.now() });
					queue.start(framingHold(total, isStill()), lastScope.current);
					pendingPart.current = null;
					showFocus(null);
					latest.current.fitAll(doc, false);
					return;
				}
				const pending = pendingPart.current;
				if (pending) {
					pendingPart.current = null;
					showFocus(pending);
				}
				const current = focusRef.current;
				if (!current) {
					latest.current.fitAll(doc, false);
					return;
				}
				if (current.kind === 'components') return;
				const bounds = scopeBounds(doc.nodes, scopeNodeIds(doc.nodes, current));
				if (!bounds) latest.current.fitAll(doc, false);
				else if (current.kind === 'part') framePart(bounds, false);
				else latest.current.frame(bounds, { animate: false });
			},
			[queue, showFocus]
		),
		onFinished: React.useCallback(() => latest.current.fitAll(undefined, true), [])
	};
}
