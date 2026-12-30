import type { Metadata } from "next";
import { ReportFraud } from "./ReportFraud";

export const metadata: Metadata = { title: "Report fraud", description: "Report fraud on your phone line or account. It is free.", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ form: string }> }) {
  return <ReportFraud form={(await params).form} />;
}
