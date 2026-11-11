/** A fixed number of decimals. */
export const fixed = (value: number, decimals: number): string => value.toFixed(decimals);

/** Thousands separated: 2,400. */
export const grouped = (value: number): string => value.toLocaleString('en-GB');
