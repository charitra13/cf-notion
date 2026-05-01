import type {
  Category,
  IgnoredMessage,
  ParsedTransaction,
  PaymentSource,
  SmsWebhookPayload,
  TransactionType
} from "./types";
import { normalizeText, toDateOnly } from "./text";

const DEBIT_WORDS = [
  "debited",
  "debit",
  "spent",
  "paid",
  "withdrawn",
  "purchase",
  "sent",
  "transferred from",
  "transaction of"
];

const CREDIT_WORDS = [
  "credited",
  "credit",
  "received",
  "deposited",
  "refund",
  "reversed",
  "cashback",
  "transferred to"
];

const BALANCE_WORDS = ["balance", "bal", "available balance", "avl bal", "a/c bal"];

export function parseBankSms(payload: SmsWebhookPayload): ParsedTransaction | IgnoredMessage {
  const rawMessage = payload.message.trim();
  const normalized = normalizeText(rawMessage);

  if (isOtpOrSecurity(normalized)) {
    return { ignored: true, reason: normalized.includes("otp") ? "otp" : "security" };
  }

  const explicitType = inferTransactionType(normalized);
  const amountCandidates = extractAmounts(rawMessage);
  const transactionAmount = chooseTransactionAmount(rawMessage, amountCandidates);

  if (!explicitType && isBalanceOnly(normalized, amountCandidates.length)) {
    return { ignored: true, reason: "balance_only" };
  }

  if (!explicitType && transactionAmount == null) {
    return { ignored: true, reason: "non_transaction" };
  }

  const paymentSource = inferPaymentSource(payload.sender, rawMessage);
  const paymentSourceFallback = paymentSource == null;
  const type = explicitType ?? "🔴 Expense";
  const merchant = extractMerchant(rawMessage);
  const parsedDate = extractDate(rawMessage);
  const date = parsedDate ?? toDateOnly(payload.receivedAt);
  const category = defaultCategory(type, normalized);
  const ambiguityReasons = [
    ...(paymentSourceFallback ? ["payment_source_fallback"] : []),
    ...(explicitType == null ? ["type_fallback"] : []),
    ...(transactionAmount == null ? ["amount_missing"] : []),
    ...(amountCandidates.length > 1 ? ["multiple_amounts"] : []),
    ...(category === "Misc" ? ["category_fallback"] : []),
    ...(parsedDate == null ? ["date_fallback"] : [])
  ];

  return {
    ignored: false,
    amount: transactionAmount ?? 0,
    type,
    paymentSource: paymentSource ?? "ICICI Bank",
    date,
    merchant,
    railName: inferRailName(normalized, type),
    category,
    budgetCategory: "Misc",
    ambiguous: ambiguityReasons.length > 0,
    ambiguityReasons,
    rawMessage
  };
}

function isOtpOrSecurity(normalized: string): boolean {
  const hasOtp = /\botp\b|\bone time password\b|\bverification code\b/.test(normalized);
  const hasSecurityOnly =
    /\blogin\b|\bpassword\b|\bpin\b|\bblocked\b|\bsecurity\b/.test(normalized) &&
    !DEBIT_WORDS.some((word) => normalized.includes(word)) &&
    !CREDIT_WORDS.some((word) => normalized.includes(word));
  return hasOtp || hasSecurityOnly;
}

function inferTransactionType(normalized: string): TransactionType | undefined {
  if (CREDIT_WORDS.some((word) => normalized.includes(word))) {
    return "🟢 Income";
  }
  if (DEBIT_WORDS.some((word) => normalized.includes(word))) {
    return "🔴 Expense";
  }
  return undefined;
}

function isBalanceOnly(normalized: string, amountCount: number): boolean {
  return amountCount > 0 && BALANCE_WORDS.some((word) => normalized.includes(word));
}

interface AmountCandidate {
  amount: number;
  index: number;
  context: string;
}

function extractAmounts(message: string): AmountCandidate[] {
  const candidates: AmountCandidate[] = [];
  const patterns = [
    /(?:inr|rs\.?|₹)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/gi,
    /([0-9][0-9,]*(?:\.\d{1,2})?)\s*(?:inr|rs\.?|₹)/gi
  ];

  for (const pattern of patterns) {
    for (const match of message.matchAll(pattern)) {
      const rawAmount = match[1];
      const amount = Number(rawAmount.replace(/,/g, ""));
      if (!Number.isFinite(amount)) continue;
      const index = match.index ?? 0;
      const context = message.slice(Math.max(0, index - 35), index + match[0].length + 35);
      candidates.push({ amount, index, context });
    }
  }

  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = `${candidate.index}:${candidate.amount}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function chooseTransactionAmount(message: string, candidates: AmountCandidate[]): number | undefined {
  if (candidates.length === 0) return undefined;
  const nonBalance = candidates.filter((candidate) => !isBalanceContext(candidate.context));
  if (nonBalance.length > 0) return nonBalance[0].amount;
  return candidates[0].amount;
}

function isBalanceContext(context: string): boolean {
  const normalized = normalizeText(context);
  return BALANCE_WORDS.some((word) => normalized.includes(word));
}

function inferPaymentSource(sender: string, message: string): PaymentSource | undefined {
  const haystack = normalizeText(`${sender} ${message}`);
  if (haystack.includes("icici")) return "ICICI Bank";
  if (/\bsbi\b|state bank/.test(haystack)) return "SBI Bank";
  if (haystack.includes("supgb") || haystack.includes("sarva up gramin")) return "SUPGB Bank";
  return undefined;
}

function extractMerchant(message: string): string | undefined {
  const patterns = [
    /\b(?:at|to|towards|paid to|sent to|transfer(?:red)? to|from)\s+([A-Z0-9][A-Z0-9 .&'_-]{2,}?)(?:\s+on|\s+via|\s+ref|\s+upi|\s+avl|\s+bal|\.|,|$)/i,
    /\b(?:merchant|payee)\s*[:\-]\s*([A-Z0-9][A-Z0-9 .&'_-]{2,}?)(?:\.|,|$)/i
  ];

  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (!match?.[1]) continue;
    const merchant = cleanMerchant(match[1]);
    if (merchant) return merchant;
  }

  return undefined;
}

function cleanMerchant(value: string): string | undefined {
  const merchant = value
    .replace(/\b(?:upi|ref|txn|id|no|avl|bal|a c|account)\b.*$/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.,;:-]+$/g, "")
    .trim();
  if (!merchant || merchant.length < 3) return undefined;
  return merchant;
}

function extractDate(message: string): string | undefined {
  const ddmmyyyy = message.match(/\b([0-3]?\d)[/-]([01]?\d)[/-]((?:20)?\d{2})\b/);
  if (ddmmyyyy) {
    const day = ddmmyyyy[1].padStart(2, "0");
    const month = ddmmyyyy[2].padStart(2, "0");
    const year = ddmmyyyy[3].length === 2 ? `20${ddmmyyyy[3]}` : ddmmyyyy[3];
    return `${year}-${month}-${day}`;
  }

  const ddMon = message.match(/\b([0-3]?\d)[ -]([A-Za-z]{3,9})[ -]((?:20)?\d{2})\b/);
  if (ddMon) {
    const month = monthNumber(ddMon[2]);
    if (!month) return undefined;
    const day = ddMon[1].padStart(2, "0");
    const year = ddMon[3].length === 2 ? `20${ddMon[3]}` : ddMon[3];
    return `${year}-${month}-${day}`;
  }

  return undefined;
}

function monthNumber(value: string): string | undefined {
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const index = months.findIndex((month) => value.toLowerCase().startsWith(month));
  return index >= 0 ? String(index + 1).padStart(2, "0") : undefined;
}

function inferRailName(normalized: string, type: TransactionType): string {
  if (normalized.includes("upi")) return "UPI Payment";
  if (normalized.includes("card") || normalized.includes("debit card")) return "Card Payment";
  if (normalized.includes("atm") || normalized.includes("withdrawn")) return "ATM Withdrawal";
  if (type === "🟢 Income") return "Bank Credit";
  return "Expense";
}

function defaultCategory(type: TransactionType, normalized: string): Category {
  if (type === "🟢 Income") {
    if (normalized.includes("refund") || normalized.includes("reversal") || normalized.includes("reversed")) {
      return "Refund";
    }
    return "Transfer";
  }
  if (normalized.includes("atm") || normalized.includes("withdrawn")) return "Transfer";
  return "Misc";
}
