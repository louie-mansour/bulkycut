# 7. Nutrition and coaching logic

All of this runs as pure TypeScript functions, unit-tested with known inputs.

## 7.1 Initial targets
- **BMR** (calories burned at rest), using the **Mifflin–St Jeor** formula:
  - male: `10·kg + 6.25·cm − 5·age + 5`
  - female: `10·kg + 6.25·cm − 5·age − 161`
- **TDEE** = BMR × activity factor (sedentary 1.2, light 1.375, moderate 1.55, very active 1.725).
- **Calorie target** = TDEE + goal adjustment, where the adjustment = target weekly change (lb) × 3500 ÷ 7.
- **Macros** (defaults, configurable):
  - protein **1.0 g per lb** of body weight on a cut, **0.8 g per lb** on a bulk or maintain
  - fat **0.35 g per lb** (never below 20% of calories)
  - carbs = the remaining calories (0 if protein and fat already use them up)

## 7.2 Trend weight
Day-to-day scale weight swings by 1–3 lb from water and food in the gut, so coaching uses a **smoothed trend** and never reacts to a single weigh-in:
- the **trend weight** shown in replies, and the weight change used for TDEE, is an exponential moving average (EMA, a weighted average that favors recent days) with α = 0.1, carried across missed days
- the **weekly rate** is the slope of a linear regression over the last 14 days of **raw weigh-ins**, not EMA values. The regression already averages out noise; fitting it to the EMA would smooth twice and add ~9 days of lag, so the rate would trail a calorie change by 2–3 weeks
- the weekly rate needs at least **4 weigh-ins spanning 7 days** within that window; until then, replies say it's too early to tell the pace
- rates are expressed as **% of body weight per week** internally; replies may show lb/wk

## 7.3 Default target rates (configurable)
| Goal | Default rate | Typical range |
|---|---|---|
| Bulk | +0.25% of body weight per week (~0.5 lb/wk at 180 lb) | 0.25–0.5%/wk |
| Cut | −0.75% of body weight per week (~1.35 lb/wk at 180 lb) | 0.5–1.0%/wk |
| Maintain | 0 | — |

The on-track band is the same for every goal: **±0.1% of body weight per week** around the target rate (≈ ±0.18 lb/wk at 180 lb). See §7.4.

## 7.4 Weekly check-in and adaptive TDEE
1. **Incomplete days.** A day whose logged intake is **below 50% of its calorie target** is treated as incomplete (probably not fully logged). It is left out of the intake average and doesn't count as a logged day.
2. **Data-quality checks.** A check-in needs at least **5 of 7 complete days** and at least **4 weigh-ins** in the past week. Otherwise you get a report but no calorie change, plus a note about the gaps.
3. **Calibration period.** No recommendation is made until there are **14 days of data** that pass the quality checks. Until then the check-in reports the numbers with *"calibrating: recommendations start next week"*.
4. **Estimated TDEE**, over a rolling 14-day window: `average daily intake (complete days only) − (EMA trend change in lb per day × 3500)`. This is blended with the previous estimate (70% old, 30% new) so it doesn't jump around. The first blend uses the formula TDEE from §7.1 as the "old" value.
5. **Verdict:** compare the actual weekly rate (§7.2) with the target rate, both in %bw/wk.
   - **On track:** within **±0.1%/wk** of target, for every goal.
   - **Too fast / too slow:** outside that band.
6. **Recommendation:** new target = estimated TDEE + goal adjustment. **Changes are capped at ±250 kcal per week** and rounded to the nearest 50 kcal. Small changes are better than overcorrecting on noisy data.
7. **Applying:** only by voice or text, through `apply_recommendation` (FR-23a). Never automatic. An unanswered recommendation stays pending until the next check-in replaces it.
8. Code calculates all the numbers. The AI only turns them into a short, friendly message, for example: *"You're gaining 0.2 lb/wk against a 0.5 target. Your TDEE looks closer to 2,950 than 2,800. Want me to bump calories from 3,100 to 3,250 (+150)?"*

