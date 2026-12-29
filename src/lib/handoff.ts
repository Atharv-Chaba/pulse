// What Coach hands to the person's own Claude: anything it can't answer or isn't sure how to do.
// The message is copied, so it stays out of web addresses and browser history.

/** Whether a message asks something, rather than wanting something logged or changed. */
const ASKS = /\?\s*$|^\s*(?:what|how|why|when|where|which|who|is|are|am|do|does|did|can|could|should|would|will|suggest|recommend|compare|explain|help|plan|tell|give|show|analy[sz]e|review)\b/i;
/** Leans on what was said before: "make it 3", "no the other one". */
const LEANS = /\b(?:it|that|this|them|those|same|other|one|again|instead|too|also)\b|^\s*(?:no|actually|and|sorry|wait|oops)\b/i;

export const isAsking = (text: string) => ASKS.test(text);

/** The text to send. `before` is what was typed just before, for messages that lean on it. */
export function handoff(text: string, before?: string) {
  const said = text.trim();
  const context = before && LEANS.test(said) ? ` Just before that, I told Pulse’s Coach: “${before.trim()}”.` : '';
  return isAsking(said) ? `Using my Pulse data: ${said}${context}` : `Please do this in Pulse: “${said}”.${context} Today’s entries may be part of it, so look them up first.`;
}
