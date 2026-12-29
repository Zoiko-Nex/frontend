"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AuthCard, AuthNote, AUTH_FONT, authButton, authInput, authLabel, NewPasswordFields, newPasswordProblem } from "@/app/components/auth/AuthCard";
import { checkPasswordLink, MIN_PASSWORD, setPassword as savePassword, type PasswordLink } from "@/lib/admin/password-reset";
import { ApiException } from "@/lib/admin/client";

// Password emails link here: {APP_BASE_URL}/set-password#token=... The token
// is after '#', so it is in no server log, and leaves the address bar at once.

type State =
  | { step: "checking" }
  | { step: "bad"; message: string; retry?: string }
  | { step: "form"; token: string; link: PasswordLink }
  | { step: "done"; platform: boolean };

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

async function open(token: string): Promise<State> {
  try {
    return { step: "form", token, link: await checkPasswordLink(token) };
  } catch (e) {
    // Only a link the service refused is finished; anything else can be tried again.
    const refused = e instanceof ApiException && e.code === "LINK_INVALID";
    return { step: "bad", message: messageOf(e), retry: refused ? undefined : token };
  }
}

export default function SetPasswordPage() {
  const [state, setState] = useState<State>({ step: "checking" });
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const taken = useRef(false);

  useEffect(() => {
    const read = async () => {
      const token = new URLSearchParams(window.location.hash.slice(1)).get("token") || "";
      if (!token) {
        if (!taken.current) setState({ step: "bad", message: "This link is incomplete. Open it from your email again." });
        return;
      }
      taken.current = true;
      window.history.replaceState(null, "", window.location.pathname);
      setState(await open(token));
    };
    void read();
    // Another link opened in this same tab changes only the part after '#'.
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state.step !== "form") return;
    const problem = newPasswordProblem(password, confirm, MIN_PASSWORD);
    setError(problem);
    if (problem) return;
    setSaving(true);
    try {
      const done = await savePassword(state.token, password, code);
      setState({ step: "done", platform: done.platform });
    } catch (err) {
      if (err instanceof ApiException && err.code === "LINK_INVALID") setState({ step: "bad", message: err.message });
      else if (err instanceof ApiException && err.code === "MFA_REQUIRED") setState({ ...state, link: { ...state.link, needs_code: true } });
      setError(messageOf(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AuthCard
      headline={<>Choose a <br />new password</>}
      note="Every open session ends when you save, on all devices."
      title="Set your password"
      intro={state.step === "form" ? `For ${state.link.email}` : undefined}
    >
      <div className="mt-8">
        {state.step === "checking" && <p role="status" className="text-sm text-slate-500">Checking your link...</p>}
        {state.step === "bad" && (
          <div className="space-y-6">
            <AuthNote tone="warn">{state.message}</AuthNote>
            {state.retry ? (
              <button type="button" className={authButton} style={AUTH_FONT} onClick={async () => { const t = state.retry!; setState({ step: "checking" }); setState(await open(t)); }}>Try again</button>
            ) : (
              <Link href="/password-reset" className={authButton} style={AUTH_FONT}>Ask for a new link</Link>
            )}
          </div>
        )}
        {state.step === "done" && (
          <div className="space-y-6">
            <AuthNote tone="ok">Your password is saved. Sign in with it now.</AuthNote>
            {/* A full page load: the site sends this address to the super-admin host. */}
            {state.platform ? (
              <a href="/Super-admin/login" className={authButton} style={AUTH_FONT}>Go to Login</a>
            ) : (
              <Link href="/login" className={authButton} style={AUTH_FONT}>Go to Login</Link>
            )}
          </div>
        )}
        {state.step === "form" && (
          <form className="space-y-5" onSubmit={submit}>
            <NewPasswordFields password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} min={MIN_PASSWORD} />
            {state.link.needs_code && (
              <div>
                <label htmlFor="code" className={authLabel} style={AUTH_FONT}>Authenticator code <span className="text-red-500 font-bold">*</span></label>
                <input id="code" type="text" autoComplete="one-time-code" placeholder="6 digits, or a recovery code" className={authInput} style={AUTH_FONT} value={code} onChange={(e) => setCode(e.target.value)} required />
              </div>
            )}
            {error && <AuthNote tone="error">{error}</AuthNote>}
            <button type="submit" disabled={saving} className={authButton} style={AUTH_FONT}>{saving ? "Saving..." : "Save password"}</button>
          </form>
        )}
      </div>
    </AuthCard>
  );
}
