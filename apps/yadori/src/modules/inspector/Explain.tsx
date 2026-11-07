import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import { findArticle } from '@/modules/guide/guide-articles';
import { useProjectCx } from '@/modules/project';
import type { TSizingView, TSourceView, TWorkingView } from './analysis-fields';
import { testName } from './fact-wording';
import { formatWorkingExact, formatWorkingValue, humanise, sentenceCase } from './format';
import { FactRow, Popover, SourceLine, TextButton } from './kit';
import { usePanels } from './PanelsProvider';

/** What can explain a number. Every field but `summary` may be missing, and whatever is missing simply doesn't show. */
export interface TExplanation {
	/** One plain sentence */
	summary: string;
	working?: TWorkingView | null;
	source?: TSourceView | null;
	guideId?: string | null;
	sizing?: TSizingView | null;
	/** What the numbers are about, for the Guide's "In your project" block */
	about?: string;
}

/**
 * The layers of a number. The value alone, then a small question mark with one sentence and the deciding number, then
 * Show working inline, whose formula name opens the Guide beside the canvas. With nothing to explain, only the value
 * shows.
 */
export const Explained: React.FC<TExplainedProps> = (props) => {
	const { value, explanation, variant = 'row', label, aside, children, testId } = props;
	const [isWorkingOpen, setIsWorkingOpen] = React.useState(false);

	const hasWorking = explanation != null && hasWorkingToShow(explanation);
	const onShowWorking = hasWorking
		? () => {
				setIsWorkingOpen(true);
			}
		: undefined;

	return (
		<div data-testid={testId}>
			{variant === 'hero' ? (
				<div className="flex items-center gap-2">
					<span className="mono-tabular text-value text-ink font-semibold tracking-[var(--tracking-value)]">{value}</span>
					{explanation != null ? (
						<QuestionMark
							explanation={explanation}
							onShowWorking={onShowWorking}
						/>
					) : null}
				</div>
			) : (
				<div className="text-ui flex min-h-[24px] items-center gap-1.5 py-[3px]">
					{label != null ? <span className="text-ink-2 shrink-0">{label}</span> : null}
					<span className="mono-tabular text-ink min-w-0 flex-1 text-right">{value}</span>
					{explanation != null ? (
						<QuestionMark
							explanation={explanation}
							onShowWorking={onShowWorking}
						/>
					) : null}
					{aside}
				</div>
			)}
			{children}
			{isWorkingOpen && explanation != null ? (
				<WorkingBlock
					explanation={explanation}
					onHide={() => {
						setIsWorkingOpen(false);
					}}
				/>
			) : null}
		</div>
	);
};

interface TExplainedProps {
	value: React.ReactNode;
	explanation?: TExplanation | null;
	variant?: 'hero' | 'row';
	label?: React.ReactNode;
	aside?: React.ReactNode;
	/** What belongs right under the value, above any working, such as accepting a suggestion */
	children?: React.ReactNode;
	testId?: string;
}

function hasWorkingToShow(explanation: TExplanation): boolean {
	const { working, sizing, source } = explanation;
	return (working != null && (working.inputs.length > 0 || working.numbers.length > 0 || working.formula != null || working.method !== '' || working.assumptions.length > 0)) || (sizing?.perTest.length ?? 0) > 0 || source != null;
}

/** Layer 2: one sentence and the deciding number */
export const QuestionMark: React.FC<TQuestionMarkProps> = (props) => {
	const { explanation, onShowWorking, label = 'Why this number' } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const ref = React.useRef<HTMLButtonElement>(null);
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const { guide } = usePanels();
	const deciding = explanation.working?.deciding;
	const limit = explanation.working?.numbers.find((number) => /limit/i.test(number.name));
	// With no working to show, the Guide is the next layer down
	const directArticle = onShowWorking == null ? findArticle(packs, explanation.guideId ?? null) : null;

	return (
		<>
			<button
				aria-expanded={isOpen}
				aria-label={label}
				className={cn(
					'text-micro inline-grid size-[14px] shrink-0 place-items-center rounded-full border font-medium transition-colors [transition-duration:var(--duration-instant)]',
					isOpen ? 'border-ink bg-ink text-canvas' : 'border-line-strong text-ink-2 hover:border-ink-2 hover:text-ink'
				)}
				data-testid="question-mark"
				onClick={() => {
					setIsOpen(!isOpen);
				}}
				ref={ref}
				type="button"
			>
				?
			</button>
			{isOpen ? (
				<Popover
					anchorRef={ref}
					label={label}
					onClose={() => {
						setIsOpen(false);
					}}
					side="beside"
					testId="explain-popover"
					width={264}
				>
					<div className="flex flex-col gap-2 p-3">
						<p className="text-body text-ink">{explanation.summary}</p>
						{deciding != null ? (
							<div className="text-ui flex items-baseline justify-between gap-3">
								<span className="text-ink-2">{sentenceCase(deciding.name)}</span>
								<span className="mono-tabular text-ink font-semibold">
									{formatWorkingValue(deciding)}
									{limit != null && limit !== deciding ? <span className="text-ink-2 font-normal"> · limit {formatWorkingValue(limit)}</span> : null}
								</span>
							</div>
						) : null}
						{onShowWorking != null ? (
							<TextButton
								className="self-start"
								onClick={() => {
									setIsOpen(false);
									onShowWorking();
								}}
							>
								Show working
							</TextButton>
						) : null}
						{directArticle != null ? (
							<TextButton
								className="self-start"
								onClick={() => {
									setIsOpen(false);
									guide.open(directArticle.id);
								}}
							>
								{directArticle.title} in the Guide
							</TextButton>
						) : null}
					</div>
				</Popover>
			) : null}
		</>
	);
};

interface TQuestionMarkProps {
	explanation: TExplanation;
	onShowWorking?: () => void;
	label?: string;
}

/** Layer 3: what each test asks for, which decided, the formula with this project's numbers, the inputs and the source */
export const WorkingBlock: React.FC<TWorkingBlockProps> = (props) => {
	const { explanation, onHide } = props;
	const { working, sizing, source, guideId } = explanation;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const { guide } = usePanels();

	const articleId = guideId ?? working?.formulaId ?? null;
	const article = findArticle(packs, articleId);
	const decidingTest = working?.decidingTest;
	// The core lists what it assumed in both places, so one list says it once
	const assumptions = (working?.assumptions.length ?? 0) > 0 ? (working?.assumptions ?? []) : (sizing?.assumptions ?? []);
	// What each test asks for is said above, so the same numbers don't come twice
	const numbers = (working?.numbers ?? []).filter((number) => !(sizing?.perTest.some((test) => test.id === number.name) ?? false));

	return (
		<div
			className="border-line mt-2 flex flex-col gap-3 border-t pt-2.5"
			data-testid="working"
		>
			{sizing != null && sizing.perTest.length > 0 ? (
				<div>
					<h4 className="text-ui text-ink mb-1 font-semibold">Each test asks for</h4>
					{sizing.perTest.map((test) => {
						const decides = test.isDeciding || decidingTest === test.id;
						const label = testName(test.id, packs);
						return (
							<FactRow
								isMono={false}
								key={test.id}
								label={decides ? <span className="text-ink font-semibold">{label} decides</span> : label}
								value={<span className={cn('mono-tabular', decides && 'font-semibold')}>{test.value}</span>}
							/>
						);
					})}
				</div>
			) : decidingTest != null ? (
				<FactRow
					isMono={false}
					label="Decided by"
					value={<span className="font-semibold">{testName(decidingTest, packs)}</span>}
				/>
			) : null}

			{working?.formula != null || articleId != null ? (
				<div>
					{article != null ? (
						<button
							className="text-ui text-accent-strong mb-1 font-medium underline underline-offset-2"
							data-testid="working-guide-link"
							onClick={() => {
								if (working != null) {
									guide.open(article.id, { about: explanation.about ?? '', working });
								} else {
									guide.open(article.id);
								}
							}}
							type="button"
						>
							{article.title}
						</button>
					) : articleId != null ? (
						<div className="text-ui text-ink mb-1 font-medium">{humanise(articleId)}</div>
					) : null}
					{working?.formula != null ? <pre className="mono-tabular text-ui text-ink break-words whitespace-pre-wrap">{working.formula}</pre> : null}
				</div>
			) : null}

			{working != null && working.method !== '' ? <p className="text-ui text-ink-2">{working.method}</p> : null}

			{working != null && working.inputs.length > 0 ? (
				<div>
					<h4 className="text-ui text-ink mb-1 font-semibold">Inputs</h4>
					{working.inputs.map((input) => (
						<FactRow
							key={input.name}
							label={input.name}
							value={input.value != null ? formatWorkingExact(input) : <span className="text-ink-3">unknown</span>}
						/>
					))}
				</div>
			) : null}

			{numbers.length > 0 ? (
				<div>
					<h4 className="text-ui text-ink mb-1 font-semibold">Numbers</h4>
					{numbers.map((number) => (
						<FactRow
							key={number.name}
							label={sentenceCase(number.name)}
							value={formatWorkingExact(number)}
						/>
					))}
				</div>
			) : null}

			{assumptions.length > 0 ? (
				<div>
					<h4 className="text-ui text-ink mb-1 font-semibold">Assumes</h4>
					<ul className="text-ui text-ink-2 flex flex-col gap-0.5">
						{assumptions.map((assumption) => (
							<li key={assumption}>{assumption}</li>
						))}
					</ul>
				</div>
			) : null}

			{sizing?.reason != null ? <p className="text-ui text-ink-2">{sizing.reason}</p> : null}

			{sizing != null && sizing.minimumSize != null && sizing.minimumSize !== sizing.suggested ? (
				<FactRow
					label="Minimum size"
					value={sizing.minimumSize}
				/>
			) : null}

			{sizing != null && sizing.alternatives.length > 0 ? (
				<div>
					<h4 className="text-ui text-ink mb-1 font-semibold">Also possible</h4>
					<ul className="text-ui text-ink-2 flex flex-col gap-0.5">
						{sizing.alternatives.map((alternative) => (
							<li key={alternative}>{alternative}</li>
						))}
					</ul>
				</div>
			) : null}

			{sizing != null && sizing.flags.length + sizing.guidance.length > 0 ? (
				<ul className="text-ui text-ink-2 flex flex-col gap-0.5">
					{[...sizing.flags, ...sizing.guidance].map((line) => (
						<li key={line}>{line}</li>
					))}
				</ul>
			) : null}

			{source != null ? (
				<div>
					<h4 className="text-ui text-ink mb-1 font-semibold">Source</h4>
					<SourceLine source={source} />
				</div>
			) : null}

			<TextButton
				className="self-start"
				onClick={onHide}
			>
				Hide working
			</TextButton>
		</div>
	);
};

interface TWorkingBlockProps {
	explanation: TExplanation;
	onHide: () => void;
}
