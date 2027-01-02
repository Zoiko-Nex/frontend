"use client";

/**
 * Setting up an authenticator app: on the security screen, and on both sign-in
 * pages when the tenant requires a second factor and the person has none.
 */

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { ApiException } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { beginSignInSetup, confirmSignInSetup, type Enrolment, type SignedIn } from "@/lib/admin/sign-in-api";

/** Renders the otpauth:// URI as a scannable QR code on a canvas. */
function QrCanvas({ value }: { value: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!ref.current) return;
    QRCode.toCanvas(ref.current, value, { width: 188, margin: 1 }).catch(() => setFailed(true));
  }, [value]);

  if (failed) {
    return (
      <p className="text-slate-500 text-xs leading-5">
        The QR code could not be drawn. Use the setup key below to add the account by hand.
      </p>
    );
  }
  return <canvas ref={ref} className="rounded-lg border border-slate-200" />;
}

/**
 * Recovery codes are shown once, at the moment they are generated — the server
 * keeps only hashes, so this panel is the single opportunity to save them.
 */
export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  // Said on the button: the sign-in pages have no pop-up messages.
  const [copied, setCopied] = useState("Copy");
  const copy = () => {
    navigator.clipboard.writeText(codes.join("\n")).then(() => setCopied("Copied"), () => setCopied("Could not copy"));
  };

  const download = () => {
    const blob = new Blob([`ZoikoNex recovery codes\n\n${codes.join("\n")}\n`], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "zoikonex-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mt-4 p-4 bg-amber-50 border border-amber-200 rounded-xl">
      <p className="text-amber-900 text-xs font-bold leading-5">Save your recovery codes now</p>
      <p className="text-amber-800 text-xs leading-5 mt-1">
        Each code signs you in once if you lose your phone. They are not stored in a form anyone can read
        back to you, so this is the only time they will be shown.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-xs text-slate-800">
        {codes.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <button onClick={copy} className="px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-semibold text-amber-900">
          {copied}
        </button>
        <button onClick={download} className="px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-semibold text-amber-900">
          Download
        </button>
        <button onClick={onDone} className="px-3 py-1.5 bg-amber-600 text-white rounded-lg text-xs font-semibold">
          I have saved them
        </button>
      </div>
    </div>
  );
}

/** The QR code, the same key in text, and the first code from the app. */
export function AuthenticatorForm({ enrolment, code, onCode, busy, confirmLabel, onConfirm, onCancel }: {
  enrolment: Enrolment;
  code: string;
  onCode: (code: string) => void;
  busy: boolean;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); onConfirm(); }}>
      <p className="text-slate-500 text-xs leading-5">
        Scan this with your authenticator app, then enter the 6-digit code it shows to finish.
      </p>
      <div className="flex flex-wrap gap-5 items-start">
        <QrCanvas value={enrolment.provisioning_uri} />
        <div className="flex-1 min-w-[160px]">
          <p className="text-slate-600 text-xs font-semibold">Can&apos;t scan it?</p>
          <p className="text-slate-500 text-xs leading-5 mt-1">Add the account by hand with this setup key:</p>
          <code className="mt-2 block break-all bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 font-mono text-[11px] text-slate-800">
            {enrolment.secret}
          </code>
          <p className="text-slate-500 text-[11px] mt-1 break-all">{enrolment.issuer} · {enrolment.account}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        <input
          value={code}
          onChange={(e) => onCode(e.target.value)}
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-label="Code from your authenticator app"
          placeholder="123456"
          className="h-10 px-3 w-36 border border-slate-200 rounded-xl font-mono tracking-[0.2em] text-sm text-slate-800 focus:outline-none focus:border-[#1664B1]"
        />
        <button
          type="submit"
          disabled={busy || code.trim().length < 6}
          className="px-4 py-2 bg-[#1664B1] text-white rounded-xl text-xs font-semibold disabled:bg-slate-400"
        >
          {busy ? "Verifying…" : confirmLabel}
        </button>
        <button type="button" onClick={onCancel} className="px-3 py-2 text-slate-500 text-xs font-semibold">
          Cancel
        </button>
      </div>
    </form>
  );
}

/** The sign-in page's set-up step. The person is signed in once the recovery codes are saved. */
export function SignInAuthenticatorSetup({ token, onSignedIn, onStartAgain }: {
  token: string;
  onSignedIn: (session: SignedIn) => void;
  /** Back to email and password, with the reason when there is one. */
  onStartAgain: (reason?: string) => void;
}) {
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<(SignedIn & { recovery_codes: string[] }) | null>(null);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      const said = errMessage(e, "That did not work. Please try again.");
      const canRetry = !(e instanceof ApiException) || e.code === "MFA_INVALID_CODE" || e.status >= 500;
      if (!canRetry) return onStartAgain(said);
      setError(said);
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  if (done) return <RecoveryCodes codes={done.recovery_codes} onDone={() => onSignedIn(done)} />;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-slate-800 text-sm font-bold">Set up your authenticator app</p>
      {error && <p role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-600 text-xs font-semibold leading-5">{error}</p>}
      {enrolment ? (
        <AuthenticatorForm
          enrolment={enrolment}
          code={code}
          onCode={setCode}
          busy={busy}
          confirmLabel="Verify and sign in"
          onConfirm={() => run(async () => setDone(await confirmSignInSetup(token, code)))}
          onCancel={() => onStartAgain()}
        />
      ) : (
        <>
          <p className="text-slate-500 text-xs leading-5">
            Your company requires a code from an authenticator app at sign-in. Install one on your phone first, such as
            Google Authenticator, Microsoft Authenticator or 1Password. You have 15 minutes.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => run(async () => setEnrolment(await beginSignInSetup(token)))}
              className="px-4 py-2 bg-[#1664B1] text-white rounded-xl text-xs font-semibold disabled:bg-slate-400"
            >
              {busy ? "Working…" : "Show the QR code"}
            </button>
            <button type="button" onClick={() => onStartAgain()} className="px-3 py-2 text-slate-500 text-xs font-semibold">
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}
