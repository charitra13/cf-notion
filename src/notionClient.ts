import type { Env, ParsedTransaction } from "./types";
import { transactionName, transactionNotes } from "./classifyTransaction";

const NOTION_VERSION = "2026-03-11";
const NOTION_BASE_URL = "https://api.notion.com/v1";

export interface NotionPage {
  id: string;
  properties?: Record<string, Record<string, unknown>>;
}

export async function createTransaction(env: Env, transaction: ParsedTransaction): Promise<void> {
  await notionRequest(env, "/pages", {
    method: "POST",
    body: {
      parent: {
        type: "data_source_id",
        data_source_id: env.NOTION_TRANSACTIONS_DATA_SOURCE_ID
      },
      properties: {
        Name: {
          title: [{ text: { content: transactionName(transaction) } }]
        },
        Type: {
          select: { name: transaction.type }
        },
        Amount: {
          number: transaction.amount
        },
        Category: {
          select: { name: transaction.category }
        },
        "Budget Category": {
          select: { name: transaction.budgetCategory }
        },
        "Payment in/out": {
          select: { name: transaction.paymentSource }
        },
        Date: {
          date: {
            start: transaction.date
          }
        },
        Notes: {
          rich_text: notesRichText(transactionNotes(transaction))
        }
      }
    }
  });
}

export async function queryDataSource(
  env: Env,
  dataSourceId: string,
  body: Record<string, unknown>
): Promise<NotionPage[]> {
  const pages: NotionPage[] = [];
  let startCursor: string | undefined;

  do {
    const response = (await notionRequest(env, `/data_sources/${dataSourceId}/query`, {
      method: "POST",
      body: {
        ...body,
        ...(startCursor ? { start_cursor: startCursor } : {})
      }
    })) as { results?: NotionPage[]; has_more?: boolean; next_cursor?: string };

    pages.push(...(response.results ?? []));
    startCursor = response.has_more ? response.next_cursor : undefined;
  } while (startCursor);

  return pages;
}

async function notionRequest(
  env: Env,
  path: string,
  options: { method: "POST"; body: Record<string, unknown> }
): Promise<unknown> {
  const response = await fetch(`${NOTION_BASE_URL}${path}`, {
    method: options.method,
    headers: {
      Authorization: `Bearer ${env.NOTION_TOKEN}`,
      "Content-Type": "application/json",
      "Notion-Version": NOTION_VERSION
    },
    body: JSON.stringify(options.body)
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Notion request failed: ${response.status} ${body.slice(0, 300)}`);
  }

  return response.json();
}

function notesRichText(notes: string): Array<{ text: { content: string } }> {
  return notes ? [{ text: { content: notes.slice(0, 1900) } }] : [];
}
