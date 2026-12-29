"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AuthCard, AuthNote, AUTH_FONT, authButton, authInput, authLabel } from "@/app/components/auth/AuthCard";
import { LINK_ON_ITS_WAY, requestPasswordLink } from "@/lib/admin/password-reset";
import { SHARED_EMAIL_DOMAINS } from "@/lib/admin/shared-email-domains";
import { resolveTenant, type ResolvedTenant } from "@/lib/admin/tenant-resolver";

export default function PasswordResetPage() {
  const [tenant, setTenant] = useState<ResolvedTenant | null>(null);
  const [workspace, setWorkspace] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  // The same order as the sign-in page: this address, then the workspace used last.
  useEffect(() => {
    let gone = false;
    (async () => {
      const last = localStorage.getItem("zx_tenant_workspace") || "";
      const found = (await resolveTenant()) || (last ? await resolveTenant(last) : null);
      if (!gone && found) setTenant(found);
    })().catch(() => {});
    return () => {
      gone = true;
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSending(true);
    try {
      let to = tenant;
      if (!to) {
        const domain = email.split("@")[1]?.trim().toLowerCase() || "";
        const typed = workspace.trim() || (SHARED_EMAIL_DOMAINS.has(domain) ? "" : domain);
        to = typed ? await resolveTenant(typed) : null;
        if (!to) {
          setError(workspace.trim() ? `No workspace was found for "${workspace.trim()}".` : "Enter your workspace, for example yourcompany.zoikonex.com.");
          return;
        }
      }
      await requestPasswordLink(to.tenant_id, email);
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The link could not be requested.");
    } finally {
      setSending(false);
    }
  };

  return (
    <AuthCard
      headline={<>Back to your <br />workspace</>}
      note="We email you a link. No password is ever sent by email."
      title="Forgot your password?"
      intro={sent ? undefined : "Enter your work email and we will send you a link to choose a new one."}
    >
      {sent ? (
        <div className="mt-8 space-y-6">
          <AuthNote tone="ok">{LINK_ON_ITS_WAY}</AuthNote>
          <p className="text-sm text-slate-500">No email after a few minutes? Ask your administrator to check your account.</p>
          <Link href="/login" className={authButton} style={AUTH_FONT}>Back to Login</Link>
        </div>
      ) : (
        <form className="mt-8 space-y-5" onSubmit={submit}>
          {tenant ? (
            <p className="text-sm text-slate-500">
              Workspace: <strong className="text-slate-700">{tenant.name}</strong>{" "}
              <button type="button" onClick={() => setTenant(null)} className="ml-1 text-sky-700 font-semibold hover:underline cursor-pointer">Change</button>
            </p>
          ) : (
            <div>
              <label htmlFor="workspace" className={authLabel} style={AUTH_FONT}>Workspace</label>
              <input id="workspace" type="text" placeholder="yourcompany.zoikonex.com" className={authInput} style={AUTH_FONT} value={workspace} onChange={(e) => setWorkspace(e.target.value)} />
            </div>
          )}
          <div>
            <label htmlFor="email" className={authLabel} style={AUTH_FONT}>Work email <span className="text-red-500 font-bold">*</span></label>
            <input id="email" type="email" autoComplete="email" placeholder="alex@company.com" className={authInput} style={AUTH_FONT} value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          {error && <AuthNote tone="error">{error}</AuthNote>}
          <button type="submit" disabled={sending} className={authButton} style={AUTH_FONT}>{sending ? "Sending..." : "Email me a link"}</button>
          <Link href="/login" className="block text-center text-sm font-semibold text-sky-700 hover:underline">Back to Login</Link>
        </form>
      )}
    </AuthCard>
  );
}
