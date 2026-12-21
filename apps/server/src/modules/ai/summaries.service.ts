import { and, asc, desc, eq, gte } from 'drizzle-orm';
import type { InningsSummary } from '@krikbuzz/shared';
import type { Db } from '../../db/client';
import { inningsSummaries } from '../../db/schema';
import { parseJsonObject, type Llm } from '../../lib/llm';
import type { Hub } from '../../ws/hub';
import type { MatchService } from '../matches/matches.service';
import { buildFacts, type InningsFacts } from './facts';
import { isGrounded } from './grounding';

type Highlight = InningsSummary['highlights'][number];

/** Exactly three well-formed highlights citing known balls, or null. */
function toHighlights(raw: unknown, validSeqs: Set<number>): Highlight[] | null {
  if (!Array.isArray(raw) || raw.length !== 3) return null;
  const out: Highlight[] = [];
  for (const h of raw) {
    if (!h || typeof h !== 'object') return null;
    const { seq, text } = h as { seq?: unknown; text?: unknown };
    if (typeof text !== 'string' || !text.trim()) return null;
    if (seq !== null && !(typeof seq === 'number' && validSeqs.has(seq))) return null;
    out.push({ seq: seq as number | null, text: text.trim().slice(0, 200) });
  }
  return out;
}

/** Key moments the summary may point at, each tied to a real ball. */
function moments(inn: InningsFacts, wicketSeqs: { seq: number; text: string }[]) {
  return [
    ...wicketSeqs,
    ...(inn.biggestOver ? [{ seq: inn.biggestOver.lastBallSeq, text: `Over ${inn.biggestOver.over} went for ${inn.biggestOver.runs}` }] : []),
  ];
}

/** Always available: a summary and three highlights straight from the facts. */
export function templateSummary(inn: InningsFacts): { summary: string; highlights: Highlight[] } {
  const top = inn.topScorer;
  const best = inn.bestBowling;
  const summary =
    `${inn.battingTeam} made ${inn.runs}/${inn.wickets} in ${inn.overs} overs (run rate ${inn.runRate}).` +
    (top ? ` ${top.name} top-scored with ${top.runs} off ${top.balls}.` : '') +
    (best ? ` ${best.name} took ${best.wickets}/${best.runs}.` : '');
  const highlights: Highlight[] = [
    { seq: null, text: top ? `${top.name}: ${top.runs} off ${top.balls} (${top.fours} fours, ${top.sixes} sixes)` : `${inn.runs} runs scored` },
    { seq: null, text: best ? `${best.name}: ${best.wickets}/${best.runs} from ${best.overs} overs` : `${inn.wickets} wickets fell` },
    inn.biggestOver
      ? { seq: inn.biggestOver.lastBallSeq, text: `Biggest over: over ${inn.biggestOver.over} went for ${inn.biggestOver.runs}` }
      : { seq: null, text: `${inn.extras.total} extras conceded` },
  ];
  return { summary, highlights };
}

const SYSTEM = `You write the end-of-innings summary for a live cricket match from the JSON facts given.
Write a 2-3 sentence "summary" and exactly 3 "highlights" (each under 18 words). Each highlight may cite the "seq" of one listed moment, or null.
Every number must appear in the facts. No predictions, no invented statistics.
Reply with JSON only: {"summary": "...", "highlights": [{"seq": number|null, "text": "..."}, ...]}`;

export function createSummaryService(deps: { db: Db; matches: MatchService; llm: Llm; hub: Hub }) {
  const { db, matches, llm, hub } = deps;

  const toView = (r: typeof inningsSummaries.$inferSelect): InningsSummary => ({
    matchId: r.matchId,
    edition: r.edition,
    innings: r.innings,
    summary: r.summary,
    highlights: r.highlights,
    source: r.source,
    ts: r.createdAt.toISOString(),
  });

  async function generate(matchId: string, edition: number, innings: number): Promise<InningsSummary | null> {
    const { match, players } = await matches.detail(matchId);
    const balls = await matches.ballsOfEdition(matchId, edition);
    const facts = buildFacts({ ...match, edition }, players, balls);
    const inn = facts.innings.find((i) => i.innings === innings);
    if (!inn) return null;

    const wickets = balls
      .filter((b) => b.innings === innings && b.wicket)
      .map((b) => ({ seq: b.seq, text: `Wicket at ${b.score.runs}/${b.score.wickets}` }));
    const keyMoments = moments(inn, wickets);
    const validSeqs = new Set(keyMoments.map((m) => m.seq));

    let result = { ...templateSummary(inn), source: 'template' as InningsSummary['source'] };
    if (llm.enabled) {
      const reply = parseJsonObject(
        await llm.complete({
          system: SYSTEM,
          user: JSON.stringify({ innings: inn, result: facts.result, moments: keyMoments }),
          tier: 'smart',
          json: true,
          timeoutMs: 10_000,
          maxTokens: 400,
        }),
      );
      const highlights = toHighlights(reply?.highlights, validSeqs);
      const summary = typeof reply?.summary === 'string' ? reply.summary.trim().slice(0, 600) : '';
      const grounded = highlights && isGrounded([summary, ...highlights.map((h) => h.text)].join(' '), inn, facts.result ?? '', keyMoments);
      if (summary && grounded) result = { summary, highlights: highlights!, source: 'llm' };
    }

    const [row] = await db
      .insert(inningsSummaries)
      .values({ matchId, edition, innings, ...result })
      .onConflictDoUpdate({ target: [inningsSummaries.matchId, inningsSummaries.edition, inningsSummaries.innings], set: result })
      .returning();
    const view = toView(row!);
    hub.broadcast(matchId, { type: 'innings_summary', ...view });
    return view;
  }

  return {
    generate,
    /** Fire-and-forget from the simulator: never delays the next ball. */
    onInningsEnd(matchId: string, edition: number, innings: number): void {
      void generate(matchId, edition, innings).catch(() => undefined);
    },
    /**
     * The current edition's summaries, or the previous match's while the new one
     * has none yet (the demo restarts seconds after the final ball).
     */
    async list(matchId: string): Promise<InningsSummary[]> {
      const match = await matches.get(matchId);
      const rows = await db
        .select()
        .from(inningsSummaries)
        .where(and(eq(inningsSummaries.matchId, matchId), gte(inningsSummaries.edition, match.edition - 1)))
        .orderBy(desc(inningsSummaries.edition), asc(inningsSummaries.innings));
      const latest = rows[0]?.edition;
      return rows.filter((r) => r.edition === latest).map(toView);
    },
  };
}

export type SummaryService = ReturnType<typeof createSummaryService>;
