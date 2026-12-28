import { daysBetween } from "./logDate.js";

export type WeightTrend = {
  weightLb: number;
  // Undefined when there was no weigh-in yet a week ago.
  changeSinceLastWeekLb: number | undefined;
  // % of body weight. Undefined while there are too few recent weigh-ins to tell.
  ratePctPerWeek: number | undefined;
};

export type DatedWeight = { logDate: string; weightLb: number };

// Takes every weigh-in, not only recent ones: the trend builds on all of them.
export function weightTrend(weighIns: DatedWeight[], today: string): WeightTrend | undefined {
  // After a move west, an earlier weigh-in can be dated after today.
  const untilToday = weighIns
    .filter(({ logDate }) => logDate <= today)
    .sort((a, b) => a.logDate.localeCompare(b.logDate));
  const weightLb = trendWeight(untilToday);
  if (weightLb === undefined) return undefined;

  const lastWeekLb = trendWeight(untilToday.filter(({ logDate }) => daysBetween(logDate, today) >= DAYS_PER_WEEK));
  const lbPerWeek = weeklyRateLb(untilToday.filter(({ logDate }) => daysBetween(logDate, today) < RATE_WINDOW_DAYS));
  return {
    weightLb,
    changeSinceLastWeekLb: lastWeekLb === undefined ? undefined : weightLb - lastWeekLb,
    ratePctPerWeek: lbPerWeek === undefined ? undefined : (lbPerWeek / weightLb) * 100,
  };
}

// Both rates are in % of body weight per week.
export function isOnPace(ratePct: number, targetRatePct: number): boolean {
  return Math.abs(ratePct - targetRatePct) <= ON_PACE_BAND_PCT;
}

const DAYS_PER_WEEK = 7;
const EMA_ALPHA = 0.1;
const RATE_WINDOW_DAYS = 14;
const MIN_RATE_WEIGH_INS = 4;
const MIN_RATE_SPAN_DAYS = 7;
const ON_PACE_BAND_PCT = 0.1;

// An exponential moving average with one step per weigh-in, so a missed day leaves it as it was.
function trendWeight(weighIns: DatedWeight[]): number | undefined {
  return weighIns.reduce<number | undefined>(
    (trend, { weightLb }) => (trend === undefined ? weightLb : trend + EMA_ALPHA * (weightLb - trend)),
    undefined,
  );
}

// The slope of a least-squares line through the raw weigh-ins. Fitting it to the trend would smooth twice and lag.
function weeklyRateLb(weighIns: DatedWeight[]): number | undefined {
  const [first] = weighIns;
  if (first === undefined || weighIns.length < MIN_RATE_WEIGH_INS) return undefined;
  const days = weighIns.map(({ logDate }) => daysBetween(first.logDate, logDate));
  if (Math.max(...days) < MIN_RATE_SPAN_DAYS) return undefined;

  const meanDay = mean(days);
  const meanWeightLb = mean(weighIns.map(({ weightLb }) => weightLb));
  let covariance = 0;
  let variance = 0;
  weighIns.forEach(({ weightLb }, index) => {
    const dayOffset = days[index]! - meanDay;
    covariance += dayOffset * (weightLb - meanWeightLb);
    variance += dayOffset ** 2;
  });
  return (covariance / variance) * DAYS_PER_WEEK;
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
