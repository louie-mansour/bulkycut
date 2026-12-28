export const SUMMARY_TOPICS = ["day_totals", "day_foods", "last_7_days", "weight_trend"] as const;
export type SummaryTopic = (typeof SUMMARY_TOPICS)[number];

export const SUMMARY_NUTRIENTS = ["calories", "protein", "carbs", "fat", "all"] as const;
export type SummaryNutrient = (typeof SUMMARY_NUTRIENTS)[number];

// What a question about the user's data asks to see.
export type SummaryRequest = {
  topic: SummaryTopic;
  // Only the day topics use it.
  logDate: string;
  // Every topic but the weight trend uses it.
  nutrient: SummaryNutrient;
};
