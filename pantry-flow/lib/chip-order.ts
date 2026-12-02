// KAN-156 (UX-28): chips ordered by how often the household uses each option.
// Most used first; ties and an empty `values` keep the fixed order; 'other' is always last;
// values that are not options (a newer app version's) are ignored.
export function orderByUsage(options: readonly string[], values: readonly string[]): string[] {
  const counts = new Map<string, number>(options.map((option) => [option, 0]));
  for (const value of values) {
    const count = counts.get(value);
    if (count !== undefined) counts.set(value, count + 1);
  }
  const rank = (option: string) => (option === 'other' ? -1 : counts.get(option) ?? 0);
  // Array.prototype.sort is stable, so equal counts keep the fixed order.
  const sorted = [...options].sort((a, b) => rank(b) - rank(a));
  return sorted.includes('other') ? [...sorted.filter((o) => o !== 'other'), 'other'] : sorted;
}
