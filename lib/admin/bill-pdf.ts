/** Saves a bill's PDF. `get` is the client of the console that asks. */
export async function downloadBillPdf(get: <T>(service: string, path: string) => Promise<T>, id: string, number: string): Promise<void> {
  const { content_base64 } = await get<{ content_base64: string }>("billing", `/v1/invoices/${id}/pdf`);
  const bytes = Uint8Array.from(atob(content_base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${number || "bill"}.pdf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
