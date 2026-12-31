/** Uses a real minus sign, which lines up with the plus. */
export const minus = (value: number | string): string => String(value).replace('-', '−');

/** Cents with a sign, such as +12. */
export function signed(cents: number, decimals = 0): string {
  const text = cents.toFixed(decimals);
  if (Number(text) === 0) return text.replace('-', '');
  return cents < 0 ? minus(text) : `+${text}`;
}
