import { isOnPace, type WeightTrend } from "../model/weightTrend.js";
import type { WeighInLog } from "../service/messageService.js";
import { formatDecimal, formatWeight } from "./setupReply.js";
import { escapeHtml } from "./telegramHtml.js";

export function renderWeighInReply({ agentText, ...weighInLog }: WeighInLog): string {
  const weighIn = `⚖️ ${weightText(weighInLog)}`;
  return agentText === "" ? weighIn : `${weighIn}\n\n${escapeHtml(agentText)}`;
}

export function weightText({ weightLb, trend, targetRatePctPerWeek }: Omit<WeighInLog, "agentText">): string {
  const parts = [formatWeight(weightLb)];
  if (trend) {
    parts.push(trendText(trend));
    if (targetRatePctPerWeek !== undefined) parts.push(paceText(trend, targetRatePctPerWeek));
  }
  return parts.join(" · ");
}

function trendText({ weightLb, changeSinceLastWeekLb }: WeightTrend): string {
  const trend = `trend ${formatDecimal(weightLb, 1)}`;
  return changeSinceLastWeekLb === undefined ? trend : `${trend} (${formatChange(changeSinceLastWeekLb)} vs. last week)`;
}

function paceText({ weightLb, ratePctPerWeek }: WeightTrend, targetRatePct: number): string {
  const lbPerWeek = (ratePct: number) => `${formatChange((ratePct / 100) * weightLb)}/wk`;
  const target = `target ${lbPerWeek(targetRatePct)}`;
  if (ratePctPerWeek === undefined) return `${target} ⏳ too early to tell your pace`;
  if (isOnPace(ratePctPerWeek, targetRatePct)) return `${target} ✅ on pace`;
  return `${target} ⚠️ off pace at ${lbPerWeek(ratePctPerWeek)}`;
}

function formatChange(lb: number): string {
  const size = formatDecimal(Math.abs(lb), 1);
  if (size === "0") return "±0";
  return `${lb < 0 ? "−" : "+"}${size}`;
}
