import { formatWeight } from "./setupReply.js";
import { escapeHtml } from "./telegramHtml.js";

export function renderWeighInReply(weightLb: number, agentText: string): string {
  const weighIn = `⚖️ ${formatWeight(weightLb)}`;
  return agentText === "" ? weighIn : `${weighIn}\n\n${escapeHtml(agentText)}`;
}
