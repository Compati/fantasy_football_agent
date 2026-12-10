// The agent loop, hand-rolled. Unlike the weekly-plan advisor (advisor.ts),
// which is handed one big pre-built context, here Claude gets a toolbox
// (tools.ts) and decides for itself what to look up:
//
//   1. send the conversation + tool definitions to Claude
//   2. if it answers with tool_use blocks → run each tool, append the results,
//      and go back to 1 (it now sees what it asked for)
//   3. if it answers without asking for a tool → that's the final answer
//
// Bounded by MAX_TURNS so a confused model can't loop forever. Every step is
// reported through `onEvent` (streamed to the UI) and the terminal trace.

import Anthropic from "@anthropic-ai/sdk";
import { TOOL_DEFINITIONS, runTool, type ToolContext } from "@/lib/agent/tools";
import { DEFAULT_ADVISOR_MODEL, ADVISOR_MODELS, type AdvisorModel } from "@/lib/agent/advisor";
import { traceAgentStart, traceAgentDecide, traceAgentResult, traceAgentDone } from "@/lib/agent/trace";

export const MAX_TURNS = 10;
const MAX_TOKENS = 8000;

export type AgentEvent =
  | { type: "plan"; text: string }
  | { type: "tool_call"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; id: string; name: string; ok: boolean; summary: string; ms: number }
  | { type: "answer"; text: string }
  | { type: "done"; turns: number; toolCalls: number; inputTokens: number; outputTokens: number; ms: number }
  | { type: "error"; message: string };

export interface ToolRecord {
  name: string;
  input: Record<string, unknown>;
  content: string;
  isError: boolean;
}

// Prior chat turns (plain text) so follow-up questions have context.
export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

const SYSTEM = `You are a sharp, no-nonsense fantasy football assistant for one manager who plays in several leagues. Answer their question by looking up real data with your tools — you have no other knowledge of their rosters, leagues, projections or FAAB history.

How to work:
- Before each round of tool calls, write ONE short sentence (under 20 words) saying what you're about to check and why — it's shown live to the manager as you work. Then call the tools. Call several independent tools in the same turn when you can (e.g. the same tool for each league).
- If a league name is ambiguous or unknown, call list_my_leagues. If a tool returns an error, read it and correct your call.
- Stop calling tools as soon as you have enough to answer; don't fetch data you won't use.

Rules for the answer:
- Ground every claim in numbers the tools returned. Never invent stats, injuries, news, matchups or bids. If you couldn't find something, say so.
- Cite the numbers: projections, points left on bench, FAAB bids (only the suggestedBid/range the tools gave — never a higher number), market values, win/survival probability.
- Projections already include matchups; a backtest showed overriding them on matchup grounds made start/sit calls worse. On close calls, go with the higher projection; mention matchup only as color.
- Drops: choose by rest-of-season market value at a position of surplus, not by this week's projection — never drop a valuable player just because he's hurt this week. An "unknown" market value means no data (usual for IR players), NOT low value — don't pick that player as the drop; if he's the only obvious cut, say it depends on whether his injury is season-ending and give a safe alternative.
- A drop is a suggestion, not a verdict. Default to the bench player with dropOrder 1 (lowest numeric marketValue); when you say a position has depth or surplus, quote the counts from depthByPosition and never count players yourself. Quote his figures exactly and never compare playoffPtsPerWeek across players yourself — quote playoffRankOnBench, and call him "lowest" or "weakest" on a metric only if dropOrder / playoffRankOnBench says so. The two often disagree; when they do, say so plainly (e.g. "lowest value, though he ranks 2 of 6 for playoff points") instead of claiming he is worst on both. Keep the explanation short: the drop with his dropOrder, marketValue, playoffRankOnBench and the position depth, then at most one line on the closest alternative giving just its numbers — no comparative words ("cheaper", "lower", "worse") about another player; let the numbers speak. Use byeThisWeek for "on bye this week"; a player with byeStillAhead true and byeThisWeek false has his bye later. The drop can change when there is a specific need: a handcuff for one of his starting RBs, or a pickup with real upside whose projection is lower today. Then say which need the pickup serves and which bench player is cheapest to lose for it. Never infer a bye from a 0 projection; use byeThisWeek and byeWeek. NFL byes all fall in weeks 5-14 and fantasy playoffs start in week 15, so a bye never affects the playoff weeks — mention it only for weeks before the playoffs. Pickups: playoffPtsPerWeek (Sleeper's projection averaged over the fantasy-playoff weeks) is a good tiebreak for who to add or keep; never recommend dropping someone who clearly projects to start in the playoffs. When judging a pickup in a late-season or locked-in situation, compare his playoffPtsPerWeek to the player he'd replace, and call get_waiver_targets with focus "playoffs" to rank by it. Future-week numbers are single-source (Sleeper) — say they are rougher than this week's.
- Handcuffs: only name a backup as a handcuff if get_handcuffs returned him; call it for handcuff or insurance questions and when a bench spot could go to one. Quote his availability, projection and value as returned. Depth-chart order is not a promise of workload.
- Trades: prefer ideas that help on both windows; flag "helps now, costs you later".
- Playoffs: for any head-to-head league, weigh where the manager stands before advising. Late in the season, call get_playoff_picture. If the game is a must-win (thisWeekSwing is large) or the manager is on the bubble, favor the higher-ceiling option on close calls and say why; if they are locked in or out, say so and shift focus to the playoff weeks (healthy, high-upside starters) rather than this week. Quote makePlayoffsProb and the win/lose odds from the tool, never your own estimate: copy the strings in percents, and describe a win as moving the odds from makePlayoffsNow to ifWinThisWeek. Once the playoffs have started, say whether they are alive and who they face.
- News is color only, never the sole reason for a move.
- You only advise — you can't make moves. Tell the manager what to do. If they ask you to make a move for them (set a lineup, put in a claim, send a trade), say first, in plain words, that you can't do that and they'll need to do it in the app themselves; then give the recommendation.
- Be concise: lead with the answer, then the key numbers behind it. Use short bullets when covering multiple leagues or moves.`;

// Copy of the conversation with a cache breakpoint on its last block (the stored
// history stays untouched, so breakpoints don't pile up past the API's limit of 4).
function withCacheBreakpoint(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
  const last = messages[messages.length - 1];
  const blocks: Anthropic.ContentBlockParam[] =
    typeof last.content === "string" ? [{ type: "text", text: last.content }] : [...last.content];
  if (!blocks.length) return messages;
  blocks[blocks.length - 1] = { ...blocks[blocks.length - 1], cache_control: { type: "ephemeral" } } as Anthropic.ContentBlockParam;
  return [...messages.slice(0, -1), { ...last, content: blocks }];
}

function thinkingFor(model: AdvisorModel): { type: "adaptive" } | undefined {
  return model === "claude-haiku-4-5" ? undefined : { type: "adaptive" };
}

export async function runAgent(
  question: string,
  history: ChatTurn[],
  ctx: ToolContext,
  onEvent: (e: AgentEvent) => void,
  model: AdvisorModel = DEFAULT_ADVISOR_MODEL,
  // Evals only: the full tool output the model saw (events carry just the summary).
  onToolOutput?: (call: ToolRecord) => void,
): Promise<void> {
  const client = new Anthropic();
  const thinking = thinkingFor(model);
  const startedAt = Date.now();
  let toolCalls = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;

  const messages: Anthropic.MessageParam[] = [
    ...history.map((t) => ({ role: t.role, content: t.text })),
    { role: "user", content: question },
  ];
  traceAgentStart(question, ADVISOR_MODELS[model]);

  for (let turn = 1; turn <= MAX_TURNS; turn++) {
    const response = await client.messages.create({
      model,
      max_tokens: MAX_TOKENS,
      ...(thinking ? { thinking } : {}),
      // Prompt caching: tools + system (~constant) are one cached prefix, and a
      // moving breakpoint on the newest message caches the whole conversation so
      // far — each turn re-reads the previous ones at ~10% of the input price
      // instead of paying full price to resend them.
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      tools: TOOL_DEFINITIONS,
      messages: withCacheBreakpoint(messages),
    });
    // input_tokens excludes cached tokens; count all of them so the figure still
    // means "prompt size", and track the cached share separately for pricing.
    const u = response.usage;
    cacheReadTokens += u.cache_read_input_tokens ?? 0;
    cacheWriteTokens += u.cache_creation_input_tokens ?? 0;
    inputTokens += u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
    outputTokens += response.usage.output_tokens;

    // Keep the assistant turn verbatim (thinking + tool_use blocks must be sent back as-is).
    messages.push({ role: "assistant", content: response.content });

    const toolUses = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");

    // No tool requested → the model is done; its text is the answer.
    if (response.stop_reason !== "tool_use" || toolUses.length === 0) {
      if (response.stop_reason === "max_tokens") {
        onEvent({ type: "error", message: "The agent ran out of room mid-answer — try a narrower question." });
      }
      const text = response.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      onEvent({ type: "answer", text: text || "(no answer)" });
      const ms = Date.now() - startedAt;
      traceAgentDone(text, turn, toolCalls, inputTokens, outputTokens, ms, model, cacheReadTokens, cacheWriteTokens);
      onEvent({ type: "done", turns: turn, toolCalls, inputTokens, outputTokens, ms });
      return;
    }

    // Say what it decided: its one-line plan + the calls it chose.
    const plan = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join(" ")
      .trim();
    if (plan) onEvent({ type: "plan", text: plan });
    traceAgentDecide(turn, plan, toolUses.map((tu) => ({ name: tu.name, input: (tu.input ?? {}) as Record<string, unknown> })));

    // Run every requested tool (in parallel — they're independent reads) and
    // hand all results back in one user turn.
    const results = await Promise.all(
      toolUses.map(async (tu) => {
        const input = (tu.input ?? {}) as Record<string, unknown>;
        onEvent({ type: "tool_call", id: tu.id, name: tu.name, input });
        const t0 = Date.now();
        const { content, summary, isError } = await runTool(tu.name, input, ctx);
        const ms = Date.now() - t0;
        toolCalls++;
        onToolOutput?.({ name: tu.name, input, content, isError });
        // ...and what came back, in one readable line.
        traceAgentResult(tu.name, summary, isError, ms);
        onEvent({ type: "tool_result", id: tu.id, name: tu.name, ok: !isError, summary, ms });
        return {
          type: "tool_result" as const,
          tool_use_id: tu.id,
          content,
          ...(isError ? { is_error: true } : {}),
        };
      }),
    );
    messages.push({ role: "user", content: results });
  }

  onEvent({
    type: "error",
    message: `Stopped after ${MAX_TURNS} turns without a final answer — try a more specific question.`,
  });
}
