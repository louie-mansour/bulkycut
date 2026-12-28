import { isTimeZone } from "./timeZone.js";
import { lbFrom } from "./units.js";

export type Profile = { [Field in ProfileField]?: ProfileDetails[Field] | undefined };

export type ProfileField = keyof ProfileDetails;

type ProfileDetails = {
  sex: Sex;
  birthDate: string;
  heightCm: number;
  // The latest weigh-in.
  weightLb: number;
  activityLevel: ActivityLevel;
  goal: Goal;
  // Negative on a cut.
  targetRatePctPerWeek: number;
  timeZone: string;
  // HH:MM, in the user's timezone.
  eodSummaryTime: string;
  checkinWeekday: Weekday;
};

export const SEXES = ["male", "female"] as const;
export type Sex = (typeof SEXES)[number];

export const ACTIVITY_LEVELS = ["sedentary", "light", "moderate", "very_active"] as const;
export type ActivityLevel = (typeof ACTIVITY_LEVELS)[number];

export const GOALS = ["bulk", "cut", "maintain"] as const;
export type Goal = (typeof GOALS)[number];

export const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const TARGET_RATE_UNITS = ["percent", "lb", "kg"] as const;

// Details as the user gave them, before they're checked.
export type ProfileUpdate = Omit<Profile, "targetRatePctPerWeek"> & { targetRate?: TargetRate | undefined };

// Per week, and never negative: the goal decides the direction.
export type TargetRate = { amount: number; unit: (typeof TARGET_RATE_UNITS)[number] };

export type ProfileRejection = {
  field: ProfileField;
  reason: "outOfRange" | "unknown" | "needsGoal" | "needsWeight";
};

export type SetupQuestion = {
  group: SetupGroup;
  missing: ProfileField[];
  wholeGroup: boolean;
};

export type SetupGroup = (typeof SETUP_GROUPS)[number]["group"];

// `changes` holds the details to save, including defaults the update brings in.
export function applyProfileUpdate(
  profile: Profile,
  update: ProfileUpdate,
  today: string,
): { changes: Profile; rejections: ProfileRejection[] } {
  const { targetRate, ...details } = update;
  // Without the undefined details, so that spreading the changes over a profile can't clear anything.
  const changes: Profile = Object.fromEntries(Object.entries(details).filter(([, value]) => value !== undefined));
  const rejections: ProfileRejection[] = [];
  function reject(field: ProfileField, reason: ProfileRejection["reason"]) {
    delete changes[field];
    rejections.push({ field, reason });
  }

  const { birthDate, heightCm, weightLb, goal, timeZone } = details;
  if (birthDate !== undefined && !isWithin(ageOn(today, birthDate), PROFILE_LIMITS.age)) reject("birthDate", "outOfRange");
  if (heightCm !== undefined && !isWithin(heightCm, PROFILE_LIMITS.heightCm)) reject("heightCm", "outOfRange");
  if (weightLb !== undefined && !isAllowedWeight(weightLb)) reject("weightLb", "outOfRange");

  if (goal !== undefined && (goal !== profile.goal || profile.targetRatePctPerWeek === undefined)) {
    changes.targetRatePctPerWeek = DEFAULT_TARGET_RATES[goal];
  }
  if (targetRate !== undefined) {
    const result = targetRatePct(targetRate, goal ?? profile.goal, changes.weightLb ?? profile.weightLb);
    if (typeof result === "number") changes.targetRatePctPerWeek = result;
    else rejections.push({ field: "targetRatePctPerWeek", reason: result });
  }

  if (timeZone !== undefined) {
    if (isTimeZone(timeZone)) {
      if ((details.eodSummaryTime ?? profile.eodSummaryTime) === undefined) changes.eodSummaryTime = DEFAULT_EOD_SUMMARY_TIME;
      if ((details.checkinWeekday ?? profile.checkinWeekday) === undefined) changes.checkinWeekday = DEFAULT_CHECKIN_WEEKDAY;
    } else {
      reject("timeZone", "unknown");
    }
  }
  return { changes, rejections };
}

// Only what the user has to give: the target rate, summary time and check-in day have defaults.
export function missingProfileFields(profile: Profile): ProfileField[] {
  return SETUP_GROUPS.flatMap(({ fields }) => fields.filter((field) => profile[field] === undefined));
}

export function nextSetupQuestion(profile: Profile): SetupQuestion | undefined {
  for (const { group, fields } of SETUP_GROUPS) {
    const missing = fields.filter((field) => profile[field] === undefined);
    if (missing.length > 0) return { group, missing, wholeGroup: missing.length === fields.length };
  }
  return undefined;
}

export function isAllowedWeight(weightLb: number): boolean {
  return isWithin(weightLb, PROFILE_LIMITS.weightLb);
}

export function ageOn(today: string, birthDate: string): number {
  const years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  const hadBirthday = today.slice(5) >= birthDate.slice(5);
  return hadBirthday ? years : years - 1;
}

export const PROFILE_FIELD_NAMES:Record<ProfileField, string> = {
  sex: "sex",
  birthDate: "date of birth",
  heightCm: "height",
  weightLb: "current weight",
  activityLevel: "activity level",
  goal: "goal",
  targetRatePctPerWeek: "target rate",
  timeZone: "city",
  eodSummaryTime: "daily summary time",
  checkinWeekday: "weekly check-in day",
};

export const PROFILE_FIELDS = Object.keys(PROFILE_FIELD_NAMES) as ProfileField[];

export const PROFILE_LIMITS = {
  age: { min: 18, max: 100 },
  heightCm: { min: 120, max: 230 },
  weightLb: { min: 70, max: 700 },
} satisfies Record<string, Limits>;

// % of body weight per week.
export const MAX_TARGET_RATES = { bulk: 1, cut: 1.5 };

export const DEFAULT_TARGET_RATES: Record<Goal, number> = { bulk: 0.25, cut: -0.75, maintain: 0 };
export const DEFAULT_EOD_SUMMARY_TIME = "21:00";
export const DEFAULT_CHECKIN_WEEKDAY: Weekday = "sunday";

type Limits = { min: number; max: number };

const SETUP_GROUPS = [
  { group: "stats", fields: ["sex", "birthDate", "heightCm", "weightLb"] },
  { group: "goal", fields: ["activityLevel", "goal"] },
  { group: "city", fields: ["timeZone"] },
] as const satisfies { group: string; fields: ProfileField[] }[];

function targetRatePct(
  { amount, unit }: TargetRate,
  goal: Goal | undefined,
  weightLb: number | undefined,
): number | ProfileRejection["reason"] {
  if (goal === undefined) return "needsGoal";
  if (goal === "maintain") return 0;
  if (unit !== "percent" && weightLb === undefined) return "needsWeight";
  const pct = unit === "percent" ? amount : ((unit === "kg" ? lbFrom(amount) : amount) / weightLb!) * 100;
  if (pct <= 0 || pct > MAX_TARGET_RATES[goal]) return "outOfRange";
  return goal === "cut" ? -pct : pct;
}

function isWithin(value: number, { min, max }: Limits): boolean {
  return value >= min && value <= max;
}
