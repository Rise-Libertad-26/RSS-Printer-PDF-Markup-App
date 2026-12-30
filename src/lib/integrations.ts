export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim());
}

export function mondayConfigured(): boolean {
  return Boolean(process.env.MONDAY_API_TOKEN?.trim());
}

export async function sendEmailWithPdf(input: {
  to: string;
  filename: string;
  pdf: Uint8Array;
  documentName: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim() ?? "";
  const from = process.env.EMAIL_FROM?.trim() ?? "";
  if (!apiKey || !from) {
    return {
      ok: false,
      message:
        "Email is not set up yet. Ask Matt to add RESEND_API_KEY and EMAIL_FROM in App Secrets. You can still download the PDF.",
    };
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: input.filename,
      text: `Attached is ${input.documentName} from Rise Specialised Services Print & Markup.`,
      attachments: [
        {
          filename: input.filename,
          content: Buffer.from(input.pdf).toString("base64"),
        },
      ],
    }),
  });
  if (!response.ok) {
    return { ok: false, message: "The email could not be sent. Try again, or download the PDF." };
  }
  return { ok: true };
}

async function mondayQuery(query: string, variables?: Record<string, unknown>) {
  const token = process.env.MONDAY_API_TOKEN?.trim() ?? "";
  const response = await fetch("https://api.monday.com/v2", {
    method: "POST",
    headers: {
      authorization: token,
      "content-type": "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });
  const data = (await response.json()) as {
    data?: unknown;
    errors?: { message: string }[];
  };
  if (!response.ok || data.errors?.length) {
    throw new Error(data.errors?.[0]?.message || "Monday.com request failed");
  }
  return data.data;
}

export async function listMondayBoards() {
  const data = (await mondayQuery(
    `query { boards(limit: 50, state: active) { id name } }`,
  )) as { boards: { id: string; name: string }[] };
  return data.boards ?? [];
}

export async function listMondayItems(boardId: string) {
  const data = (await mondayQuery(
    `query ($ids: [ID!]) {
      boards(ids: $ids) {
        items_page(limit: 50) { items { id name } }
      }
    }`,
    { ids: [boardId] },
  )) as { boards: { items_page: { items: { id: string; name: string }[] } }[] };
  return data.boards?.[0]?.items_page?.items ?? [];
}

export async function savePdfToMondayItem(input: {
  itemId: string;
  filename: string;
  pdf: Uint8Array;
}): Promise<void> {
  const token = process.env.MONDAY_API_TOKEN?.trim() ?? "";
  const created = (await mondayQuery(
    `mutation ($itemId: ID!, $body: String!) {
      create_update(item_id: $itemId, body: $body) { id }
    }`,
    {
      itemId: input.itemId,
      body: `RSS Print & Markup saved ${input.filename}`,
    },
  )) as { create_update: { id: string } };
  const updateId = created.create_update.id;
  const form = new FormData();
  form.set(
    "query",
    `mutation ($file: File!, $updateId: ID!) { add_file_to_update(update_id: $updateId, file: $file) { id } }`,
  );
  form.set("variables", JSON.stringify({ updateId }));
  form.set("map", JSON.stringify({ file: "variables.file" }));
  form.set("file", new Blob([Buffer.from(input.pdf)], { type: "application/pdf" }), input.filename);
  const response = await fetch("https://api.monday.com/v2/file", {
    method: "POST",
    headers: { authorization: token },
    body: form,
  });
  const data = (await response.json()) as { errors?: { message: string }[] };
  if (!response.ok || data.errors?.length) {
    throw new Error(data.errors?.[0]?.message || "Could not attach the PDF to Monday.com");
  }
}

export function validEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
