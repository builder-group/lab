import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { cn } from '@/lib';
import { useProjectCx } from '@/modules/project';
import { formatFactValue, parseNumberInput } from './format';
import { FactRow, Popover, TextButton, TextField } from './kit';

/** The conditions the packs describe, once each */
export function conditionsOf(packs: TCore.Pack[], domains?: ReadonlySet<string>): TCore.ConditionDefinition[] {
	const byId = new Map<string, TCore.ConditionDefinition>();
	for (const pack of packs) {
		for (const domain of pack.domains) {
			if (domains == null || domains.has(domain.id)) {
				for (const condition of domain.conditions ?? []) {
					if (!byId.has(condition.id)) {
						byId.set(condition.id, condition);
					}
				}
			}
		}
	}
	return [...byId.values()];
}

export function projectWideConditionIds(packs: TCore.Pack[]): Set<string> {
	return new Set(conditionsOf(packs).flatMap((condition) => (condition.isProjectWide ? [condition.id] : [])));
}

/** The domains of a connection's ports, which decide what can be stated about it */
function domainsOfRun(project: TCore.Project, packs: TCore.Pack[], run: TCore.Run): Set<string> {
	const kinds = new Map(packs.flatMap((pack) => pack.portKinds.map((kind) => [kind.id, kind.domain] as const)));
	const domains = new Set<string>();
	for (const conductor of run.conductors) {
		for (const ref of [conductor.a, conductor.b]) {
			const placement = project.placements[ref.placementId];
			const port = placement != null ? project.parts[placement.partId]?.definition.ports?.find((one) => one.id === ref.portId) : null;
			const domain = port != null ? kinds.get(port.kind) : null;
			if (domain != null) {
				domains.add(domain);
			}
		}
	}
	return domains;
}

function factOf(condition: TCore.ConditionDefinition, value: TCore.FactValue): TCore.KnownFact<TCore.FactValue> {
	return { value, unit: condition.unit, source: null };
}

export function valueLabel(condition: TCore.ConditionDefinition, value: TCore.FactValue | undefined): string | null {
	if (value == null) {
		return null;
	}
	const option = condition.options?.find((one) => one.value === value);
	if (option != null) {
		return option.label;
	}
	if (condition.input === 'flag') {
		return value === true ? 'Yes' : 'No';
	}
	return formatFactValue(value, condition.unit);
}

/**
 * One condition as a small control: its name, then what's stated, or what's assumed in the meantime, dashed so it doesn't
 * read as a fact. One press on an option states it.
 */
export const ConditionChip: React.FC<TConditionChipProps> = (props) => {
	const { condition, value, onPick, onClear, footer, testId } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const [typed, setTyped] = React.useState('');
	const ref = React.useRef<HTMLButtonElement>(null);
	const stated = valueLabel(condition, value);

	const pickTyped = (): void => {
		const number = parseNumberInput(typed);
		if (number != null) {
			onPick(number);
			setIsOpen(false);
			setTyped('');
		}
	};

	return (
		<>
			<button
				aria-expanded={isOpen}
				className={cn(
					'text-ui flex h-[24px] max-w-full items-center gap-1 rounded-md border px-1.5',
					stated != null ? 'bg-control border-line-strong shadow-control text-ink' : 'border-line-strong text-ink-2 hover:text-ink hover:bg-hover border-dashed'
				)}
				data-condition={condition.id}
				data-testid={testId ?? 'condition-chip'}
				onClick={() => {
					setIsOpen(!isOpen);
				}}
				ref={ref}
				title={stated == null && condition.assumed != null ? `Not stated. The checks assume ${condition.assumed}.` : undefined}
				type="button"
			>
				<span className="text-ink-2 shrink-0">{condition.name}</span>
				<span className="truncate">{stated ?? condition.assumed ?? 'not stated'}</span>
			</button>
			{isOpen ? (
				<Popover
					anchorRef={ref}
					label={condition.name}
					onClose={() => {
						setIsOpen(false);
					}}
					testId="condition-menu"
					width={208}
				>
					<div className="flex flex-col p-1">
						{(condition.input === 'flag' ? ([true, false] as const).map((flag) => ({ value: flag, label: flag ? 'Yes' : 'No' })) : (condition.options ?? [])).map((option) => (
							<button
								className={cn('text-ui hover:bg-hover flex h-[26px] items-center justify-between rounded-sm px-2 text-left', option.value === value ? 'text-ink font-medium' : 'text-ink')}
								data-testid="condition-option"
								key={String(option.value)}
								onClick={() => {
									onPick(option.value);
									setIsOpen(false);
								}}
								type="button"
							>
								{option.label}
							</button>
						))}
						{condition.input === 'number' ? (
							<div className="px-1 py-1">
								<TextField
									aria-label={`Another value for ${condition.name}`}
									data-testid="condition-typed"
									onChange={(event) => {
										setTyped(event.target.value);
									}}
									onKeyDown={(event) => {
										event.stopPropagation();
										if (event.key === 'Enter') {
											pickTyped();
										}
									}}
									placeholder={condition.unit != null ? `Type a value, ${condition.unit === 'degC' ? '°C' : condition.unit}` : 'Type a value'}
									value={typed}
								/>
							</div>
						) : null}
						{value != null && onClear != null ? (
							<button
								className="text-ui text-ink-2 hover:bg-hover border-line mt-1 flex h-[26px] items-center rounded-sm border-t px-2 text-left"
								data-testid="condition-clear"
								onClick={() => {
									onClear();
									setIsOpen(false);
								}}
								type="button"
							>
								Not stated
							</button>
						) : null}
						{footer}
					</div>
				</Popover>
			) : null}
		</>
	);
};

interface TConditionChipProps {
	condition: TCore.ConditionDefinition;
	value: TCore.FactValue | undefined;
	onPick: (value: TCore.FactValue) => void;
	onClear?: () => void;
	footer?: React.ReactNode;
	testId?: string;
}

/** What can be said once for the whole project. Each press is an ordinary edit with Undo. */
export const ProjectConditions: React.FC<{ testId?: string }> = (props) => {
	const { testId = 'project-conditions' } = props;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const stated = useFeatureState(project.$document).conditions ?? {};
	const conditions = conditionsOf(packs).filter((condition) => condition.isProjectWide);
	if (!conditions.length) {
		return null;
	}

	return (
		<div
			className="flex flex-wrap gap-1"
			data-testid={testId}
		>
			{conditions.map((condition) => (
				<ConditionChip
					condition={condition}
					key={condition.id}
					onClear={() => {
						const { [condition.id]: _, ...rest } = stated;
						project.run('project.setConditions', { conditions: rest });
					}}
					onPick={(value) => {
						project.run('project.setConditions', { conditions: { ...stated, [condition.id]: factOf(condition, value) } });
					}}
					value={stated[condition.id]?.value}
				/>
			))}
		</div>
	);
};

/**
 * Right under a connection's value, what it was worked out on: the assumed conditions, each one press from being stated.
 * Stating one says it for the whole project, since a van is usually one place, and the connection can differ further down.
 */
export const AssumedConditions: React.FC<{ run: TCore.Run; runId: string; isShown: boolean; opening: string }> = (props) => {
	const { run, runId, isShown, opening } = props;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const document = useFeatureState(project.$document);
	const [isOnlyHere, setIsOnlyHere] = React.useState(false);
	const projectStated = document.conditions ?? {};
	const unstated = conditionsOf(packs, domainsOfRun(document, packs, run)).filter((condition) => condition.isProjectWide && condition.assumed != null && run.conditions?.[condition.id] == null && projectStated[condition.id] == null);
	if (!isShown || !unstated.length) {
		return null;
	}

	return (
		<div
			className="mt-2 flex flex-col gap-1.5"
			data-testid="assumed-conditions"
		>
			<p className="text-ui text-ink-2">{opening}</p>
			<div className="flex flex-wrap gap-1">
				{unstated.map((condition) => (
					<ConditionChip
						condition={condition}
						footer={
							<label className="text-ui text-ink-2 border-line mt-1 flex h-[28px] items-center gap-2 border-t px-2">
								<input
									checked={isOnlyHere}
									className="accent-[var(--color-accent-strong)]"
									data-testid="condition-only-here"
									onChange={(event) => {
										setIsOnlyHere(event.target.checked);
									}}
									type="checkbox"
								/>
								Only this connection
							</label>
						}
						key={condition.id}
						onPick={(value) => {
							if (isOnlyHere) {
								project.run('run.setConditions', { id: runId, conditions: { ...(run.conditions ?? {}), [condition.id]: factOf(condition, value) } });
							} else {
								project.run('project.setConditions', { conditions: { ...projectStated, [condition.id]: factOf(condition, value) } });
							}
						}}
						value={undefined}
					/>
				))}
			</div>
		</div>
	);
};

/** All that can be said about one connection, in its domain's words. What it takes from the project says so. */
export const ConnectionConditions: React.FC<{ run: TCore.Run; runId: string }> = (props) => {
	const { run, runId } = props;
	const project = useProjectCx();
	const packs = useFeatureState(project.$catalog);
	const document = useFeatureState(project.$document);
	const conditions = conditionsOf(packs, domainsOfRun(document, packs, run));
	const own = run.conditions ?? {};
	const known = new Set(conditions.map((condition) => condition.id));
	const others = Object.entries(own).filter(([id]) => !known.has(id));

	const setOwn = (next: Record<string, TCore.Fact<TCore.FactValue>>): void => {
		project.run('run.setConditions', { id: runId, conditions: Object.keys(next).length > 0 ? next : null });
	};

	return (
		<div
			className="flex flex-col"
			data-testid="connection-conditions"
		>
			{conditions.map((condition) => {
				const ownValue = own[condition.id]?.value;
				const projectValue = document.conditions?.[condition.id]?.value;
				return (
					<div
						className="text-ui flex min-h-[28px] items-center justify-between gap-2 py-[2px]"
						key={condition.id}
					>
						<span className="text-ink-2 min-w-0 truncate">{condition.name}</span>
						<span className="flex min-w-0 items-center gap-1.5">
							{ownValue == null && projectValue != null ? <span className="text-ink-2 text-micro shrink-0">project</span> : null}
							{(own[condition.id] ?? document.conditions?.[condition.id])?.by === 'agent' ? (
								<span
									className="text-ink-2 text-micro shrink-0"
									data-testid="condition-by-agent"
								>
									by agent
								</span>
							) : null}
							<ConditionChip
								condition={condition}
								onClear={
									ownValue != null
										? () => {
												const { [condition.id]: _, ...rest } = own;
												setOwn(rest);
											}
										: undefined
								}
								onPick={(value) => {
									setOwn({ ...own, [condition.id]: factOf(condition, value) });
								}}
								testId="connection-condition"
								value={ownValue ?? projectValue}
							/>
						</span>
					</div>
				);
			})}
			{others.map(([id, fact]) => (
				<FactRow
					aside={
						<TextButton
							aria-label={`Remove ${id}`}
							onClick={() => {
								const { [id]: _, ...rest } = own;
								setOwn(rest);
							}}
						>
							Remove
						</TextButton>
					}
					key={id}
					label={id}
					value={fact != null ? formatFactValue(fact.value, fact.unit) : 'unknown'}
				/>
			))}
		</div>
	);
};
