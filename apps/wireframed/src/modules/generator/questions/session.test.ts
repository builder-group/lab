import { describe, expect, it } from 'vitest';
import { buildQueue, currentQuestion, isFinished, leave, markAnswered, remaining, reopen, resume, startSession, stepsOf } from './session';

const scratch = () => startSession('s', { kind: 'scratch' }, 230);

describe('going through the questions', () => {
	it('asks everything in order from scratch', () => {
		expect(remaining(scratch())).toEqual(['build', 'appliances', 'charging', 'sizing', 'brand']);
		expect(currentQuestion(scratch())).toBe('build');
	});

	it('skips the build question when started from a build', () => {
		const session = startSession('s', { kind: 'build', buildType: 'hybrid' }, 230);
		expect(currentQuestion(session)).toBe('appliances');
		expect(session.answers.buildType).toBe('hybrid');
		expect(stepsOf(session).map((step) => step.state)).toEqual(['done', 'current', 'todo', 'todo', 'todo']);
	});

	it('finishes when every question is answered', () => {
		let session = scratch();
		for (const question of remaining(session)) session = markAnswered(session, question);
		expect(isFinished(session)).toBe(true);
		expect(currentQuestion(session)).toBeNull();
	});

	it('reopening one question leaves the others answered', () => {
		let session = scratch();
		for (const question of remaining(session)) session = markAnswered(session, question);
		session = reopen(session, 'charging');
		expect(remaining(session)).toEqual(['charging']);
		session = markAnswered(session, 'charging');
		expect(isFinished(session)).toBe(true);
	});

	it('remembers where it was left, and picks up there', () => {
		const session = leave(markAnswered(scratch(), 'build'));
		expect(session.pausedAt).toBe('appliances');
		expect(currentQuestion(session)).toBeNull();
		expect(currentQuestion(resume(session))).toBe('appliances');
	});
});

describe('the build queue', () => {
	const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

	it('keeps only the newest request during a build', async () => {
		const ran: string[] = [];
		const queue = buildQueue(async (key) => {
			ran.push(key);
			await flush();
			return true;
		});
		queue.request('a');
		queue.request('b');
		queue.request('c');
		await queue.idle();
		expect(ran).toEqual(['a', 'c']);
	});

	it('skips a key already built unless forced', async () => {
		const ran: string[] = [];
		const queue = buildQueue(async (key) => {
			ran.push(key);
			return true;
		});
		queue.request('a');
		await queue.idle();
		queue.request('a');
		await queue.idle();
		queue.request('a', { force: true });
		await queue.idle();
		expect(ran).toEqual(['a', 'a']);
	});
});
