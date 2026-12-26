/** How far from the budget the ends of the lane are, in naira. */
export function laneReach(budget: number, prices: number[]): number {
  const farthest = Math.max(0, ...prices.map((price) => Math.abs(price - budget)));
  return Math.max(budget * 0.35, farthest * 1.2);
}

/** Where a price sits, from 0 to 100. The budget is always at 50. */
export function lanePosition(price: number, budget: number, reach: number): number {
  return 50 + ((price - budget) / reach) * 50;
}
