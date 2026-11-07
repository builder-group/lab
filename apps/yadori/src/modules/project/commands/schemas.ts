import * as z from 'zod';
import type { TCore } from '@/environment/core';

// Strict shapes for what commands take. People and agents use the same commands, so nothing unknown gets through. The
// annotations tie each one to the generated types from the core.

export const SId = z.string().min(1);
export const SName = z.string().trim().min(1);
export const SNonNegative = z.number().min(0);
export const SPositive = z.number().positive();
export const SRotation = z.number().int().min(0).max(3);
export const SCurrency = z.string().regex(/^[A-Z]{3}$/);
const SDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const SPoint: z.ZodType<TCore.Point> = z.strictObject({ x: z.number(), y: z.number() });
export const SPortRef: z.ZodType<TCore.PortRef> = z.strictObject({ placementId: SId, portId: SId });
export const SConductor: z.ZodType<TCore.Conductor> = z.strictObject({ a: SPortRef, b: SPortRef });
export const SMoney: z.ZodType<TCore.Money> = z.strictObject({ amount: SNonNegative, currency: SCurrency });
export const SPurchaseStatus: z.ZodType<TCore.PurchaseStatus> = z.enum(['needed', 'ordered', 'bought']);
export const SCanvasKind: z.ZodType<TCore.CanvasKind> = z.enum(['connections']);

const SActor: z.ZodType<TCore.Actor> = z.enum(['person', 'agent']).describe('Recorded by the app, and refused from an agent');

export const SFactValue: z.ZodType<TCore.FactValue> = z.lazy(() =>
	z.union([z.number(), z.string(), z.boolean(), z.array(SFactValue), z.record(z.string(), SFactValue)])
);

function sFact<T>(value: z.ZodType<T>) {
	return z.strictObject({ value, unit: z.string().min(1).nullable(), source: z.string().min(1).nullable(), by: SActor.nullable().optional() }).nullable();
}

export const SFacts: z.ZodType<Record<string, TCore.Fact<TCore.FactValue>>> = z.record(z.string(), sFact(SFactValue));

const SLengthFact = sFact(SPositive);

export const SBody = z.strictObject({ width: SLengthFact, height: SLengthFact, depth: SLengthFact });
export const SPrice = z.strictObject({ amount: SNonNegative, currency: SCurrency, date: SDate.nullable(), link: z.string().nullable() });
export const SLink = z.strictObject({ title: z.string(), url: z.string() });

const SPort: z.ZodType<TCore.Port> = z.strictObject({
	id: SId,
	name: z.string().min(1),
	kind: SId,
	x: z.number(),
	y: z.number(),
	facts: SFacts.optional()
});

const SSource: z.ZodType<TCore.Source> = z.strictObject({
	title: z.string().min(1),
	link: z.string().nullable(),
	date: SDate.nullable(),
	access: z.enum(['public', 'registration', 'paid', 'private']),
	reading: z.enum(['read', 'read-part', 'second-hand', 'not-read']).nullable().optional(),
	kind: z.enum(['maker', 'standard', 'law', 'physics', 'derived']).nullable().optional()
});

/** A price as someone says they saw it. Who recorded it comes from where the call came from. */
export const SSeenPrice = z.strictObject({
	amount: SNonNegative,
	currency: SCurrency,
	date: SDate,
	seller: z.string().nullable().default(null),
	link: z.string().nullable().default(null)
});

export const SPriceObservation: z.ZodType<TCore.PriceObservation> = SSeenPrice.extend({
	recordedBy: z.enum(['person', 'agent', 'research']).nullable().default(null)
});

export const SPartDefinition: z.ZodType<TCore.PartDefinition> = z.strictObject({
	id: SId,
	name: z.string().min(1),
	brand: z.string().nullable(),
	model: z.string().nullable(),
	category: z.string().nullable(),
	links: z.array(SLink).optional(),
	unit: z.enum(['piece', 'm', 'm2', 'kg']),
	body: SBody.nullable(),
	art: z.string().nullable(),
	image: z.string().nullable(),
	artSvg: z.string().nullable().default(null),
	referenceImage: z.string().nullable(),
	ports: z.array(SPort).optional(),
	behaviours: z.array(z.strictObject({ type: z.string().min(1), facts: SFacts.optional() })).optional(),
	material: z.strictObject({ kind: z.string().min(1), rollLengths: z.array(SPositive).optional(), facts: SFacts.optional() }).nullable(),
	price: SPrice.nullable(),
	priceHistory: z.array(SPriceObservation).optional(),
	sources: z.record(z.string(), SSource).optional()
});

export const SPartOrigin: z.ZodType<TCore.PartOrigin> = z.strictObject({ packId: SId, version: z.string().min(1) });
