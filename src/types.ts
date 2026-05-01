export type TransactionType = "🟢 Income" | "🔴 Expense";

export type PaymentSource = "SUPGB Bank" | "ICICI Bank" | "Cash" | "SBI Bank";

export type Category =
  | "Aesthetics"
  | "Transport"
  | "Entertainment"
  | "Food & Beverages"
  | "Allowance"
  | "Fitness & Healthcare"
  | "Utilities"
  | "Due"
  | "F&F"
  | "Debt"
  | "Donation"
  | "Skills & Knowledge"
  | "Train Ticket"
  | "Refund"
  | "Fruits & Veggies"
  | "Flat"
  | "Accodyn"
  | "AI"
  | "Investment"
  | "Transfer"
  | "Misc";

export type BudgetCategory =
  | "Rent"
  | "Food & Groceries"
  | "Transport"
  | "Fitness & Health"
  | "Entertainment"
  | "Utilities"
  | "Subscriptions"
  | "Personal Care"
  | "Learning & Tools"
  | "Friends & Family"
  | "Donation"
  | "Misc";

export interface SmsWebhookPayload {
  source: "macrodroid";
  receivedAt: string;
  sender: string;
  message: string;
}

export interface ParsedTransaction {
  ignored: false;
  amount: number;
  type: TransactionType;
  paymentSource: PaymentSource;
  date: string;
  merchant?: string;
  railName: string;
  category: Category;
  budgetCategory: BudgetCategory;
  ambiguous: boolean;
  ambiguityReasons: string[];
  rawMessage: string;
}

export interface IgnoredMessage {
  ignored: true;
  reason: "otp" | "security" | "balance_only" | "non_transaction";
}

export type ParseResult = ParsedTransaction | IgnoredMessage;

export interface MerchantRule {
  merchant: string;
  matchTerms: string[];
  category: Category;
  budgetCategory: BudgetCategory;
  defaultName?: string;
  active: boolean;
}

export interface Env {
  WEBHOOK_SECRET: string;
  NOTION_TOKEN: string;
  NOTION_TRANSACTIONS_DATA_SOURCE_ID: string;
  NOTION_MERCHANT_RULES_DATA_SOURCE_ID: string;
  NOTION_WEBHOOK_VERIFICATION_TOKEN?: string;
  MERCHANT_RULES_KV: KVNamespace;
}
