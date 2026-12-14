// AI analyst: answers questions about the desks from the numbers the page sends.
// Only active when ANTHROPIC_API_KEY is set on the server; otherwise the page answers from its own explainer.
import Anthropic from '@anthropic-ai/sdk';

const SYSTEM = `You are the analyst inside "Quant Office", a futures trading dashboard. Desks run fixed rules on 5-minute bars; Vivian (the VP) calls setups at 60%+ confidence with positive expected value, one per market per 30 minutes; Dominic (Shot Caller) calls NQ/ES quant setups at 55%+ when no quant desk disagrees.
Answer the trader's question using only the JSON context you are given (setups, confidence breakdowns, regime, desk records, the local explainer's answer). Quote the actual numbers. If the context does not contain the answer, say what is missing. Keep it under 120 words, plain sentences, no headings. Do not promise outcomes; these are estimates from five days of replayed bars and the data runs about 10 minutes behind.`;

export const askEnabled = () => !!process.env.ANTHROPIC_API_KEY;

export async function ask({ question, context }) {
  if (!askEnabled()) throw Object.assign(new Error('AI analyst is not configured'), { status: 501 });
  const q = String(question || '').slice(0, 500), ctx = JSON.stringify(context ?? {}).slice(0, 60000);
  if (!q.trim()) throw Object.assign(new Error('Empty question'), { status: 400 });
  const client = new Anthropic();
  const res = await client.beta.messages.create({
    model: process.env.ANALYST_MODEL || 'claude-opus-5-5',
    max_tokens: 4000,
    output_config: { effort: 'low' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    messages: [{ role: 'user', content: `Context:\n${ctx}\n\nQuestion: ${q}` }],
  });
  if (res.stop_reason === 'refusal') return { answer: null, refused: true };
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
  return { answer: text, model: res.model };
}
