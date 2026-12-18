/**
 * The AI Overview shared by every search surface.
 *
 * AfuSearch and the chat search both show the same overview card, written by
 * the same assistant with the same grounding: the real results of the search
 * plus the platform's live public data (follower ranking, platform totals,
 * biggest channels, most-liked posts), so a question like "who is the most
 * followed user?" is answered from real numbers in both places.
 */

import { askAi, AiQuotaError } from "@/lib/aiHelper";
import { buildNavigationContext, detectNavIntent } from "@/lib/platformKnowledge";
import { isValidInternalRoute } from "@/lib/routeCatalog";
import { getAfuAiPlatformSnapshot } from "@/lib/afuAiLiveContext";

export type AiKeyDetail = { lead: string; detail: string };

export type AiInsight = {
  summary: string;
  suggestions: string[];
  intent: string;
  bestCategory: string;
  keyTerms: string[];
  explanation: string;
  actions: string[];
  navigateTo?: string;
  navigateLabel?: string;
  directAnswer?: string;
  keyDetails?: AiKeyDetail[];
  differentWords?: string[];
};

/**
 * What the search results actually contain, handed to the assistant so its
 * overview is grounded in real platform data instead of guesses. Only the
 * near-match case carries `originalQuery`.
 */
export type AiSearchContext = {
  originalQuery?: string;
  matchedQuery: string;
  resultCount: number;
  categoryCounts: string;
  topResults: string[];
};

function parseAiJson(raw: string): Record<string, any> | null {
  if (!raw) return null;
  // Strip markdown code fences if present (```json ... ``` or ``` ... ```)
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenceMatch ? fenceMatch[1].trim() : raw;
  // Find the outermost JSON object
  const objMatch = candidate.match(/\{[\s\S]*\}/);
  if (!objMatch) return null;
  try {
    return JSON.parse(objMatch[0]);
  } catch {
    return null;
  }
}

export async function fetchAiOverviewInsight(
  query: string,
  context?: AiSearchContext,
): Promise<AiInsight | null> {
  // Fast path: check for navigation intent locally before hitting AI
  const navIntent = detectNavIntent(query);

  // What the search actually returned, so the overview never invents data.
  const contextBlock = context
    ? `

REAL SEARCH DATA for "${context.matchedQuery || query}" — ground every overview claim in it, never invent names, counts or numbers:
${context.originalQuery ? `- typed words: "${context.originalQuery}" (no exact match found for them)` : ""}
- total results: ${context.resultCount}
- results by category: ${context.categoryCounts || "none"}
- top results: ${context.topResults.length > 0 ? context.topResults.join("; ") : "none"}`
    : "";

  // Live public platform data: the ranking and totals questions search results
  // cannot answer on their own.
  const platformSnapshot = await getAfuAiPlatformSnapshot().catch(() => "");
  const platformBlock = platformSnapshot
    ? `

PLATFORM DATA — live, authoritative public AfuChat data. Answer ranking and size questions ("who is the most followed user?", "most followers", "biggest channel", "how many users/posts are there?") directly from it. Never say you have no access to live platform data while this block is present, and never invent a name, handle or number it does not list:
${platformSnapshot}`
    : "";

  try {
    const raw = await askAi(
      `Search query: "${query}"${contextBlock}${platformBlock}`,
      `You are AfuChat's intelligent search and navigation assistant. Analyze the user's query in context of the AfuChat platform and return a JSON object that helps them find what they need OR navigate directly to the right screen.

${buildNavigationContext()}

AfuChat search categories (for content search):
- people: user profiles, @handles, bios, organisations
- posts: text posts, articles, photo posts with hashtags/mentions
- videos: short and long video content, tutorials, vlogs
- channels: broadcast feeds by creators/brands (like Telegram channels)
- events: ticketed or free real-world/virtual events
- gifts: virtual digital gifts users send each other
- market: products, freelance services, paid communities
- jobs: job and internship listings by companies

IMPORTANT — detect the query type:
1. If the query is a NAVIGATION request ("go to wallet", "open settings", "how do I top up") → set navigateTo to the exact route path and navigateLabel to a short name, and set directAnswer to a 1-2 sentence how-to.
2. If the query is a FEATURE QUESTION ("how do I send money", "what is Nexa") → set directAnswer to a concise 2-3 sentence answer using platform knowledge, and set navigateTo if relevant.
3. If the query is a CONTENT SEARCH (looking for users/posts/videos) → set bestCategory and leave navigateTo empty.
4. If the query asks about PUBLIC PLATFORM DATA (most followed/most followers, biggest channel, platform size, most liked post) → set directAnswer to the answer taken from PLATFORM DATA, and put the ranked entries in keyDetails. Answer these inside the JSON object like every other query — never reply with bare prose.

Reply ONLY with a single JSON object — no markdown, no code fences, no explanation outside JSON:
{"summary":"1-2 sentences on what the user wants","intent":"navigation|question|person|content|video|topic|product|service|event|job|gift|community|mixed","bestCategory":"people|posts|videos|channels|events|gifts|market|jobs|all","keyTerms":["term1","term2"],"suggestions":["refined search 1","related search 2"],"explanation":"one sentence on why bestCategory is best","actions":["specific step 1","specific step 2","specific step 3"],"keyDetails":[{"lead":"short bold lead-in","detail":"one concrete sentence grounded in the real search data"}],"differentWords":["matched word"],"navigateTo":"","navigateLabel":"","directAnswer":""}

- navigateTo: exact route path like /app/afupay or /app/afupay?section=airtime (empty string if not a nav query)
- navigateLabel: short human name for the destination (empty if no nav)
- directAnswer: concise answer if this is a how-to, feature or public-data question (empty if pure content search)
- actions: 2-3 concrete steps the user should take in AfuChat
- keyDetails: 2-5 entries that summarise what the search actually found (result counts, best category, notable results with their follower/subscriber/view counts). Use ONLY the real search data and PLATFORM DATA provided; when neither is provided, describe what the platform has for these key terms. Leave [] if there is nothing concrete to say.
- differentWords: when the typed words had no exact match and the results were found for other words, list those matched words (max 4). Otherwise leave [].`,
      { fast: true, maxTokens: 700, feature: "search" },
    );
    const parsed = parseAiJson(raw);
    if (!parsed) {
      // A public-data question is often answered in plain prose instead of the
      // requested JSON. The answer is still the overview — show it rather than
      // dropping the card.
      const plain = raw.trim();
      if (plain && !navIntent && !plain.startsWith("{")) {
        return {
          summary: "",
          intent: "question",
          bestCategory: "all",
          keyTerms: [],
          suggestions: [],
          explanation: "",
          actions: [],
          directAnswer: plain.slice(0, 700),
          keyDetails: [],
          differentWords: [],
        };
      }
      return navIntent
        ? {
          summary: `Navigate to ${navIntent.label}`,
          intent: "navigation",
          bestCategory: "all",
          keyTerms: [],
          suggestions: [],
          explanation: "",
          actions: [],
          navigateTo: navIntent.route,
          navigateLabel: navIntent.label,
        }
        : null;
    }
    const modelRoute =
      typeof parsed.navigateTo === "string" &&
      parsed.navigateTo &&
      isValidInternalRoute(parsed.navigateTo)
        ? parsed.navigateTo
        : undefined;
    const destination = modelRoute ?? navIntent?.route;
    return {
      summary:       typeof parsed.summary       === "string" ? parsed.summary       : "",
      intent:        typeof parsed.intent         === "string" ? parsed.intent         : "mixed",
      bestCategory:  typeof parsed.bestCategory   === "string" ? parsed.bestCategory   : "all",
      keyTerms:      Array.isArray(parsed.keyTerms)    ? parsed.keyTerms    : [],
      suggestions:   Array.isArray(parsed.suggestions)  ? parsed.suggestions  : [],
      explanation:   typeof parsed.explanation    === "string" ? parsed.explanation    : "",
      actions:       Array.isArray(parsed.actions)     ? parsed.actions     : [],
      navigateTo:    destination,
      navigateLabel: modelRoute
        ? (typeof parsed.navigateLabel === "string" && parsed.navigateLabel ? parsed.navigateLabel : undefined)
        : (destination ? navIntent?.label : undefined),
      directAnswer:  typeof parsed.directAnswer   === "string" && parsed.directAnswer ? parsed.directAnswer : undefined,
      keyDetails:    Array.isArray(parsed.keyDetails)
        ? parsed.keyDetails
            .filter((item: any) => item && typeof item === "object"
              && typeof item.detail === "string" && item.detail.trim().length > 0)
            .map((item: any) => ({ lead: typeof item.lead === "string" ? item.lead : "", detail: item.detail }))
            .slice(0, 6)
        : [],
      differentWords: Array.isArray(parsed.differentWords)
        ? parsed.differentWords.filter((word: any): word is string => typeof word === "string" && word.trim().length > 0).slice(0, 4)
        : [],
    } as AiInsight;
  } catch (error) {
    // A spent AI allowance is not a failure of search — the caller keeps the
    // plain results and simply skips the assistant card.
    if (error instanceof AiQuotaError) throw error;
    return navIntent
      ? {
        summary: `Navigate to ${navIntent.label}`,
        intent: "navigation",
        bestCategory: "all",
        keyTerms: [],
        suggestions: [],
        explanation: "",
        actions: [],
        navigateTo: navIntent.route,
        navigateLabel: navIntent.label,
      }
      : null;
  }
}
