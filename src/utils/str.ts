/**
 * Strip <think>...</think> tags and their content from text.
 * Also strips an unterminated <think> block (e.g. from a truncated stream).
 * @param text Text to process
 * @returns Processed text
 */
export function stripThinkingTags(text: string): string {
  if (!text) return text;
  return text.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "");
}
