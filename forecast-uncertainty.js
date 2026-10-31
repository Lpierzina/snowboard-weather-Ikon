export function percentile(sortedValues, probability) {
  if (!sortedValues.length) return null;
  const index = (sortedValues.length - 1) * probability;
  const lower = Math.floor(index);
  const fraction = index - lower;
  return sortedValues[lower] + (sortedValues[lower + 1] - sortedValues[lower] || 0) * fraction;
}

export function uncertaintyFromTotals(values) {
  const totals = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (totals.length < 3) return null;
  const p10 = percentile(totals, 0.1);
  const median = percentile(totals, 0.5);
  const p90 = percentile(totals, 0.9);
  const spread = p90 - p10;
  const relativeSpread = spread / Math.max(median, 2.54);
  const agreement = relativeSpread <= 0.35
    ? 'Strong model agreement'
    : relativeSpread <= 0.8
      ? 'Moderate model disagreement'
      : 'Significant forecast uncertainty';
  return { p10, median, p90, spread, relativeSpread, agreement, validMembers: totals.length };
}

export function reliabilityScore(uncertainty) {
  if (!uncertainty) return null;
  if (uncertainty.relativeSpread <= 0.35) return 90;
  if (uncertainty.relativeSpread <= 0.8) return 65;
  return 35;
}
