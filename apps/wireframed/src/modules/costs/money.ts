import type { Money } from '@/modules/catalog';
import { getDiagramDefaults, updateDiagramDefaults, type Currency } from '@/modules/settings/store';

// Kept apart from the estimate, which pulls in the schedule tables, so pages that only show a price stay light.

export type { Currency };

export const CURRENCIES: Currency[] = ['gbp', 'usd', 'eur'];
export const CURRENCY_SYMBOLS: Record<Currency, string> = { gbp: '£', usd: '$', eur: '€' };

export function storedCurrency(): Currency {
	return getDiagramDefaults().currency;
}

export function rememberCurrency(currency: Currency): void {
	updateDiagramDefaults({ currency });
}

export function formatMoney(value: Money, currency: Currency): string {
	const amount = value[currency];
	const digits = amount >= 100 ? 0 : 2;
	return `${CURRENCY_SYMBOLS[currency]}${amount.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}
