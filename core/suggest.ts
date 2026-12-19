// Finds the next step Claude proposes at the end of its reply: a closing
// question that asks you to approve something ("Should I run the tests?").
// Sidecar shows it with a quick Accept. The text is Claude's own question,
// never a summary written by Sidecar.

const ASKS =
  /\b(should (i|we|they|it|this|that|these|those)|shall (i|we)|do you want|want me to|would you like|ok to|okay to|can i|may i|ready (for me )?to|go ahead|proceed|is that ok|sounds? good|all right if)\b/i;

/** Sentences end at . ! or ? before a space or the end, so "spec.md" stays whole. */
const sentencesOf = (text: string) => text.match(/[^]*?[.!?](?=\s|$)|[^]+$/g)?.map((x) => x.trim()).filter(Boolean) ?? [];

/** Markdown marks removed, so the question reads as plain text. */
function plain(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|\s)[*_]([^*_]+)[*_]/g, "$1$2")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s*(?:[-*>]|\d+\.|#{1,6})\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The proposed next step, if the reply ends by asking for approval. */
export function suggestion(reply: string | undefined): string | undefined {
  if (!reply) return undefined;
  const paragraphs = reply.split(/\n\s*\n/).map(plain).filter(Boolean);
  const last = paragraphs.at(-1);
  if (!last) return undefined;
  // The question sits in the last paragraph, among its last three sentences;
  // a short note may follow it ("I can wait until you have tried it.").
  const sentences = sentencesOf(last);
  let at = -1;
  for (let i = sentences.length - 1; i >= Math.max(0, sentences.length - 3); i--) {
    if (sentences[i]!.endsWith("?") && ASKS.test(sentences[i]!)) {
      at = i;
      break;
    }
  }
  if (at < 0) return undefined;
  const question = sentences[at]!;
  const lead = at > 0 ? sentences[at - 1]! : "";
  const text = lead && !lead.endsWith("?") && lead.length < 160 ? `${lead} ${question}` : question;
  return text.length > 400 ? `${text.slice(0, 399)}…` : text;
}

/** The first sentence of the reply: what Claude did or found. Headings are skipped. */
export function firstSentence(reply: string | undefined): string | undefined {
  if (!reply) return undefined;
  const paragraph = reply
    .split(/\n\s*\n/)
    .filter((p) => !/^\s*#{1,6}\s/.test(p) && !/^\s*(```|\|)/.test(p))
    .map(plain)
    .find(Boolean);
  if (!paragraph) return undefined;
  const first = sentencesOf(paragraph)[0] ?? paragraph;
  return first.length > 300 ? `${first.slice(0, 299)}…` : first;
}
