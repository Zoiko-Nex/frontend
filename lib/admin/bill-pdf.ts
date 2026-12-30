type Get = <T>(service: string, path: string) => Promise<T>;

/** Saves a bill's PDF. `get` is the client of the console that asks. */
export const downloadBillPdf = (get: Get, id: string, number: string) => save(get, `/v1/invoices/${id}/pdf`, number || "bill");

export const downloadNotePdf = (get: Get, invoice: string, kind: "CREDIT" | "DEBIT", id: string, number: string) =>
  save(get, `/v1/invoices/${invoice}/${kind.toLowerCase()}-notes/${id}/pdf`, number);

async function save(get: Get, path: string, name: string): Promise<void> {
  const { content_base64 } = await get<{ content_base64: string }>("billing", path);
  const bytes = Uint8Array.from(atob(content_base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}.pdf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
