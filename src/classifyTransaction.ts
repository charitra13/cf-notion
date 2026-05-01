import type { MerchantRule, ParsedTransaction } from "./types";
import { matchMerchantRule } from "./merchantRules";

export function applyMerchantRules(transaction: ParsedTransaction, rules: MerchantRule[]): ParsedTransaction {
  const matchedRule = matchMerchantRule(transaction.merchant, rules);
  if (!matchedRule) return transaction;
  const ambiguityReasons = transaction.ambiguityReasons.filter((reason) => reason !== "category_fallback");

  return {
    ...transaction,
    category: matchedRule.category,
    budgetCategory: matchedRule.budgetCategory,
    railName: matchedRule.defaultName || transaction.merchant || transaction.railName,
    ambiguityReasons,
    ambiguous: ambiguityReasons.length > 0
  };
}

export function transactionName(transaction: ParsedTransaction): string {
  if (transaction.merchant) return transaction.railName || transaction.merchant;
  return transaction.railName;
}

export function transactionNotes(transaction: ParsedTransaction): string {
  if (transaction.ambiguous) return transaction.rawMessage;
  return transaction.merchant ?? "";
}
