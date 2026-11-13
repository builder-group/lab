import { describe, expect, it } from 'vitest';
import { edgeScroll, isWheelNotch, panelWheelGesture, type PanelWheelEvent } from './panelWheel';

const wheel = (fields: Partial<PanelWheelEvent>): PanelWheelEvent => ({ deltaX: 0, deltaY: 0, deltaMode: 0, shiftKey: false, timeStamp: 0, ...fields });

function gesture(isAtEnd = false): { send: (fields: Partial<PanelWheelEvent>) => boolean; moves: number[] } {
	const moves: number[] = [];
	const send = panelWheelGesture({ height: () => 500, isAtEnd: () => isAtEnd }, (direction) => {
		moves.push(direction);
		return true;
	});
	return { send: (fields) => send(wheel(fields)), moves };
}

describe('changing section with the wheel', () => {
	it('tells a mouse wheel from a trackpad', () => {
		expect(isWheelNotch(wheel({ deltaMode: 1 }))).toBe(true);
		expect(isWheelNotch({ deltaMode: 0, wheelDeltaY: -120 })).toBe(true);
		expect(isWheelNotch({ deltaMode: 0, wheelDeltaY: -37 })).toBe(false);
	});

	it('moves one section on a horizontal swipe, and inertia does not carry on', () => {
		const { send, moves } = gesture();
		let time = 1000;
		for (const dx of [30, 30, 25, 22, 20, 18, 16]) {
			send({ deltaX: dx, timeStamp: (time += 16) });
		}
		expect(moves).toEqual([1]);
	});

	it('moves with shift and the wheel, in either direction', () => {
		const { send, moves } = gesture();
		send({ shiftKey: true, deltaY: -50, timeStamp: 1000 });
		expect(moves).toEqual([-1]);
	});

	it('leaves ordinary vertical scrolling alone until a wheel pushes past the end', () => {
		const middle = gesture(false);
		expect(middle.send({ deltaY: 100, wheelDeltaY: -120, timeStamp: 1000 })).toBe(false);
		expect(middle.moves).toEqual([]);
		const end = gesture(true);
		expect(end.send({ deltaY: 100, wheelDeltaY: -120, timeStamp: 1000 })).toBe(false);
		expect(end.send({ deltaY: 100, wheelDeltaY: -120, timeStamp: 1050 })).toBe(true);
		expect(end.moves).toEqual([1]);
		const trackpad = gesture(true);
		expect(trackpad.send({ deltaY: 30, wheelDeltaY: -37, timeStamp: 1000 })).toBe(false);
		expect(trackpad.moves).toEqual([]);
	});

	it('takes more notches when you scrolled up to the end than when you started there', () => {
		const edge = edgeScroll();
		expect(edge({ dy: 100, atEnd: false, gapMs: 1000 })).toBe(0);
		for (let notch = 0; notch < 5; notch += 1) expect(edge({ dy: 100, atEnd: true, gapMs: 50 })).toBe(0);
		expect(edge({ dy: 100, atEnd: true, gapMs: 50 })).toBe(1);
		expect(edge({ dy: 100, atEnd: true, gapMs: 50 })).toBe(0);
		expect(edge({ dy: 100, atEnd: true, gapMs: 1000 })).toBe(0);
		expect(edge({ dy: 100, atEnd: true, gapMs: 50 })).toBe(1);
	});
});
