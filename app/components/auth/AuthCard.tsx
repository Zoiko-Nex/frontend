import React from "react";
import Image from "next/image";

export const AUTH_FONT = { fontFamily: "'Plus Jakarta Sans', sans-serif" };
export const authInput =
  "w-full h-12 bg-white rounded-xl border border-slate-300 px-4 text-slate-800 placeholder-slate-400 text-sm focus:outline-none focus:border-cyan-700 transition-colors";
export const authLabel = "flex items-center gap-0.5 mb-2 text-slate-500 text-sm font-semibold";
export const authButton =
  "w-full h-12 bg-sky-700 hover:bg-sky-800 disabled:opacity-60 transition-colors text-white text-base font-bold rounded-xl cursor-pointer flex items-center justify-center";

/** The card shared by the pages a person opens without being signed in. */
export function AuthCard({ headline, note, title, intro, children }: {
  headline: React.ReactNode;
  note: string;
  title: string;
  intro?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="w-full bg-[#030712] text-white flex items-center justify-center px-4 py-12 md:py-20 relative overflow-hidden font-sans">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_92%_8%,rgba(132,204,22,0.08),transparent_60%)] pointer-events-none" />
      <div className="relative w-full max-w-[983px] md:min-h-[600px] flex rounded-2xl overflow-hidden border border-slate-800 shadow-2xl z-10">
        <div className="hidden md:block w-1/2 relative">
          <Image src="/image/login/login.jpg" alt="ZoikoNex Professional Team" fill sizes="492px" className="object-cover" priority />
          <div className="absolute inset-0 bg-gradient-to-tr from-cyan-950/95 via-cyan-900/50 to-transparent" />
          <div className="absolute left-8 bottom-10 max-w-[360px]" style={{ fontFamily: "'Inter', sans-serif" }}>
            <h2 className="text-blue-50 text-3xl font-bold leading-9 mb-4">{headline}</h2>
            <p className="text-blue-100/90 text-sm font-normal leading-6">{note}</p>
          </div>
        </div>
        <div className="w-full md:w-1/2 bg-white text-slate-800 px-6 md:px-[30px] py-9" style={AUTH_FONT}>
          <h1 className="text-slate-700 text-2xl font-extrabold leading-tight">{title}</h1>
          {intro && <p className="mt-2 text-slate-500 text-sm leading-relaxed">{intro}</p>}
          {children}
        </div>
      </div>
    </div>
  );
}

const TONES = {
  ok: "border-emerald-200 bg-emerald-50 text-emerald-900",
  warn: "border-amber-200 bg-amber-50 text-amber-900",
  error: "border-red-200 bg-red-50 text-red-800",
};

export function AuthNote({ tone, children }: { tone: keyof typeof TONES; children: React.ReactNode }) {
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`rounded-xl border px-4 py-3 text-sm ${TONES[tone]}`} style={AUTH_FONT}>
      {children}
    </p>
  );
}

/** Password and its confirmation, with the rule both pages apply. */
export function NewPasswordFields({ password, setPassword, confirm, setConfirm, min }: {
  password: string;
  setPassword: (v: string) => void;
  confirm: string;
  setConfirm: (v: string) => void;
  min: number;
}) {
  return (
    <>
      <div>
        <label htmlFor="password" className={authLabel} style={AUTH_FONT}>Password <span className="text-red-500 font-bold">*</span></label>
        <input id="password" type="password" autoComplete="new-password" placeholder={`At least ${min} characters`} className={authInput} style={AUTH_FONT} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={min} maxLength={72} />
      </div>
      <div>
        <label htmlFor="confirm" className={authLabel} style={AUTH_FONT}>Confirm password <span className="text-red-500 font-bold">*</span></label>
        <input id="confirm" type="password" autoComplete="new-password" className={authInput} style={AUTH_FONT} value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
      </div>
    </>
  );
}

export function newPasswordProblem(password: string, confirm: string, min: number): string {
  if (password.length < min) return `Password must be at least ${min} characters.`;
  if (password !== confirm) return "The two passwords do not match.";
  return "";
}
