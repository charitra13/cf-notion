import type { BudgetCategory, Category, Env, MerchantRule } from "./types";
import { normalizeText } from "./text";
import { queryDataSource } from "./notionClient";

const CACHE_KEY = "merchant-rules:v1";
const CACHE_TTL_SECONDS = 60 * 60 * 24;

export async function getMerchantRules(env: Env): Promise<MerchantRule[]> {
  const cached = await env.MERCHANT_RULES_KV.get(CACHE_KEY, "json");
  if (Array.isArray(cached)) return cached as MerchantRule[];

  const rules = await loadMerchantRules(env);
  await env.MERCHANT_RULES_KV.put(CACHE_KEY, JSON.stringify(rules), {
    expirationTtl: CACHE_TTL_SECONDS
  });
  return rules;
}

export async function invalidateMerchantRules(env: Env): Promise<void> {
  await env.MERCHANT_RULES_KV.delete(CACHE_KEY);
}

export function matchMerchantRule(merchant: string | undefined, rules: MerchantRule[]): MerchantRule | undefined {
  if (!merchant) return undefined;
  const normalizedMerchant = normalizeText(merchant);
  return rules.find((rule) =>
    rule.matchTerms.some((term) => {
      const normalizedTerm = normalizeText(term);
      return normalizedTerm.length > 0 && normalizedMerchant.includes(normalizedTerm);
    })
  );
}

async function loadMerchantRules(env: Env): Promise<MerchantRule[]> {
  const pages = await queryDataSource(env, env.NOTION_MERCHANT_RULES_DATA_SOURCE_ID, {
    filter: {
      property: "Active",
      checkbox: {
        equals: true
      }
    },
    page_size: 100
  });

  return pages.flatMap((page) => {
    const properties = page.properties ?? {};
    const merchant = readTitle(properties.Merchant);
    const category = readSelect(properties.Category) as Category | undefined;
    const budgetCategory = readSelect(properties["Budget Category"]) as BudgetCategory | undefined;
    const matchTermsText = readRichText(properties["Match Terms"]);
    const defaultName = readRichText(properties["Default Name"]);
    const matchTerms = matchTermsText
      .split(",")
      .map((term) => term.trim())
      .filter(Boolean);

    if (!merchant || !category || !budgetCategory || matchTerms.length === 0) return [];
    return [
      {
        merchant,
        category,
        budgetCategory,
        matchTerms,
        defaultName: defaultName || undefined,
        active: true
      }
    ];
  });
}

type NotionProperty = Record<string, unknown>;

function readTitle(property: NotionProperty | undefined): string {
  const title = property?.title;
  if (!Array.isArray(title)) return "";
  return title.map((entry) => readPlainText(entry)).join("").trim();
}

function readRichText(property: NotionProperty | undefined): string {
  const richText = property?.rich_text;
  if (!Array.isArray(richText)) return "";
  return richText.map((entry) => readPlainText(entry)).join("").trim();
}

function readSelect(property: NotionProperty | undefined): string | undefined {
  const select = property?.select as { name?: string } | undefined;
  return select?.name;
}

function readPlainText(entry: unknown): string {
  if (typeof entry !== "object" || entry === null) return "";
  const maybePlain = (entry as { plain_text?: unknown }).plain_text;
  return typeof maybePlain === "string" ? maybePlain : "";
}
