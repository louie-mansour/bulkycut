# 5. Decision: store each entry as it's logged, not at the end of the day

You asked whether to store data at the end of the day. **Recommendation: save every food entry as soon as it's logged, and calculate daily totals by querying.**

| Concern | End-of-day storage | Store as you go |
|---|---|---|
| Server restart or Railway redeploy mid-day | **The day's data is lost** (it was held in memory) | Nothing lost |
| Running totals and *"what's left today?"* | Needs a separate in-memory store anyway | One simple SQL query |
| Correct or remove an earlier entry | Harder; nothing has been saved yet | Update or soft-delete a row |
| Late-night snacks and timezone edge cases | Need to decide when the batch closes | Each entry has its own timestamp and `log_date` |
| Auditing a past estimate | Lost once rolled into totals | Every item is kept with its per-100 g values and assumptions |

There is no real advantage to batching at the end of the day. Daily totals can be calculated from the rows whenever they're needed. With a single user that's effectively free, and a materialized view (a stored query result) can be added later if ever needed.

