// Replies are sent with Telegram's HTML parse mode, so user and agent text must be escaped.
export function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
