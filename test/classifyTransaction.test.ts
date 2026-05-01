import { describe, expect, it } from "vitest";
import { applyMerchantRules, transactionName, transactionNotes } from "../src/classifyTransaction";
import type { MerchantRule, ParsedTransaction } from "../src/types";

const baseTransaction: ParsedTransaction = {
  ignored: false,
  amount: 100,
  type: "🔴 Expense",
  paymentSource: "ICICI Bank",
  date: "2026-05-01",
  merchant: "RAPIDO",
  railName: "UPI Payment",
  category: "Misc",
  budgetCategory: "Misc",
  ambiguous: false,
  ambiguityReasons: [],
  rawMessage: "raw sms"
};

describe("applyMerchantRules", () => {
  it("applies comma-separated merchant rules to category, budget category, and default name", () => {
    const rules: MerchantRule[] = [
      {
        merchant: "Rapido",
        matchTerms: ["rapido"],
        category: "Transport",
        budgetCategory: "Transport",
        defaultName: "Auto",
        active: true
      }
    ];

    const classified = applyMerchantRules(baseTransaction, rules);

    expect(classified.category).toBe("Transport");
    expect(classified.budgetCategory).toBe("Transport");
    expect(transactionName(classified)).toBe("Auto");
    expect(transactionNotes(classified)).toBe("RAPIDO");
  });

  it("stores raw SMS in notes for ambiguous transactions", () => {
    const classified = applyMerchantRules({
      ...baseTransaction,
      ambiguous: true,
      ambiguityReasons: ["date_fallback"]
    }, []);

    expect(transactionNotes(classified)).toBe("raw sms");
  });

  it("only clears category fallback ambiguity when a merchant rule matches", () => {
    const rules: MerchantRule[] = [
      {
        merchant: "Rapido",
        matchTerms: ["rapido"],
        category: "Transport",
        budgetCategory: "Transport",
        defaultName: "Auto",
        active: true
      }
    ];
    const classified = applyMerchantRules({
      ...baseTransaction,
      ambiguous: true,
      ambiguityReasons: ["category_fallback", "date_fallback"]
    }, rules);

    expect(classified.ambiguous).toBe(true);
    expect(classified.ambiguityReasons).toEqual(["date_fallback"]);
    expect(transactionNotes(classified)).toBe("raw sms");
  });

  it("keeps notes blank when clean parse has no merchant", () => {
    const classified = applyMerchantRules({ ...baseTransaction, merchant: undefined, railName: "Card Payment" }, []);

    expect(transactionName(classified)).toBe("Card Payment");
    expect(transactionNotes(classified)).toBe("");
  });
});
