import { describe, expect, it } from "vitest";
import { parseBankSms } from "../src/parseBankSms";

describe("parseBankSms", () => {
  it("parses debit messages and ignores available balance amounts", () => {
    const result = parseBankSms({
      source: "macrodroid",
      sender: "VM-ICICIB",
      receivedAt: "2026-05-01T12:34:56+05:30",
      message:
        "ICICI Bank Acct XX123 debited for Rs.392.65 on 01/05/2026 at ZOMATO via UPI. Avl Bal Rs.10,500.00"
    });

    expect(result.ignored).toBe(false);
    if (result.ignored) return;
    expect(result.amount).toBe(392.65);
    expect(result.type).toBe("🔴 Expense");
    expect(result.paymentSource).toBe("ICICI Bank");
    expect(result.date).toBe("2026-05-01");
    expect(result.merchant).toBe("ZOMATO");
  });

  it("parses credit messages and defaults category to Transfer", () => {
    const result = parseBankSms({
      source: "macrodroid",
      sender: "SBIINB",
      receivedAt: "2026-05-01T12:34:56+05:30",
      message: "SBI A/c credited by INR 5000.00 on 01-05-2026 from RAHUL UPI Ref 123"
    });

    expect(result.ignored).toBe(false);
    if (result.ignored) return;
    expect(result.type).toBe("🟢 Income");
    expect(result.category).toBe("Transfer");
    expect(result.paymentSource).toBe("SBI Bank");
    expect(result.amount).toBe(5000);
  });

  it("ignores OTP messages", () => {
    const result = parseBankSms({
      source: "macrodroid",
      sender: "VM-ICICIB",
      receivedAt: "2026-05-01T12:34:56+05:30",
      message: "123456 is your OTP for ICICI Bank login. Do not share it."
    });

    expect(result).toEqual({ ignored: true, reason: "otp" });
  });

  it("ignores true balance-only messages", () => {
    const result = parseBankSms({
      source: "macrodroid",
      sender: "VM-ICICIB",
      receivedAt: "2026-05-01T12:34:56+05:30",
      message: "Your ICICI Bank available balance is INR 10500.00 as of today."
    });

    expect(result).toEqual({ ignored: true, reason: "balance_only" });
  });

  it("uses receivedAt date when the SMS has no transaction date", () => {
    const result = parseBankSms({
      source: "macrodroid",
      sender: "SUPGB",
      receivedAt: "2026-05-01T23:59:00+05:30",
      message: "SUPGB account debited by Rs 100 at LOCAL STORE"
    });

    expect(result.ignored).toBe(false);
    if (result.ignored) return;
    expect(result.date).toBe("2026-05-01");
    expect(result.paymentSource).toBe("SUPGB Bank");
  });
});
