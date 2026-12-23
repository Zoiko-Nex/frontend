'use client';

import React, { Suspense, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

// Invite emails link here: {APP_BASE_URL}/accept-invite?token=... (backend #206).
// The invited person chooses a password; identity creates and activates the
// user, then they sign in normally.

const FONT = { fontFamily: "'Plus Jakarta Sans', sans-serif" };
const MIN_PASSWORD = 12; // identity refuses shorter passwords

function AcceptInviteForm() {
    const token = useSearchParams().get('token') || '';
    const [fullName, setFullName] = useState('');
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [done, setDone] = useState(false);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        if (password.length < MIN_PASSWORD) {
            setError(`Password must be at least ${MIN_PASSWORD} characters.`);
            return;
        }
        if (password !== confirm) {
            setError('The two passwords do not match.');
            return;
        }
        setLoading(true);
        try {
            const body: Record<string, string> = { token, password };
            if (fullName.trim()) body.full_name = fullName.trim();
            const res = await fetch('/api/proxy', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ port: 8080, method: 'POST', path: '/v1/invites/accept', body }),
            });
            const payload = await res.json();
            const data = payload.data || {};
            if (!res.ok || !payload.ok) {
                throw new Error(data.message || data.code || 'Could not accept the invitation.');
            }
            setDone(true);
        } catch (err: unknown) {
            setError(err instanceof Error ? err.message : 'Could not accept the invitation.');
        } finally {
            setLoading(false);
        }
    };

    if (!token) {
        return (
            <p role="alert" className="mt-8 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" style={FONT}>
                This invitation link is incomplete. Open the link from your invitation email again, or ask your administrator to send a new invitation.
            </p>
        );
    }

    if (done) {
        return (
            <div className="mt-8 space-y-6">
                <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900" style={FONT}>
                    Your account is ready. Sign in with your email and the password you just chose.
                </p>
                <Link href="/login" className="w-full h-12 bg-sky-700 hover:bg-sky-800 transition-colors text-white text-base font-bold rounded-xl flex items-center justify-center" style={FONT}>
                    Go to Login
                </Link>
            </div>
        );
    }

    const input = 'w-full h-12 bg-white rounded-xl border border-slate-300 px-4 text-slate-800 placeholder-slate-400 text-sm focus:outline-none focus:border-cyan-700 transition-colors';
    const label = 'flex items-center gap-0.5 mb-2 text-slate-500 text-sm font-semibold';

    return (
        <form className="mt-8 space-y-5" onSubmit={submit}>
            <div>
                <label htmlFor="full-name" className={label} style={FONT}>Full name (optional)</label>
                <input id="full-name" type="text" autoComplete="name" placeholder="As on your invitation if left empty" className={input} style={FONT} value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </div>
            <div>
                <label htmlFor="password" className={label} style={FONT}>Password <span className="text-red-500 font-bold">*</span></label>
                <input id="password" type="password" autoComplete="new-password" placeholder={`At least ${MIN_PASSWORD} characters`} className={input} style={FONT} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={MIN_PASSWORD} />
            </div>
            <div>
                <label htmlFor="confirm" className={label} style={FONT}>Confirm password <span className="text-red-500 font-bold">*</span></label>
                <input id="confirm" type="password" autoComplete="new-password" className={input} style={FONT} value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
            </div>
            {error && (
                <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" style={FONT}>{error}</p>
            )}
            <button type="submit" disabled={loading} className="w-full h-12 bg-sky-700 hover:bg-sky-800 disabled:opacity-60 transition-colors text-white text-base font-bold rounded-xl cursor-pointer" style={FONT}>
                {loading ? 'Setting up your account...' : 'Accept invitation'}
            </button>
        </form>
    );
}

export default function AcceptInvitePage() {
    return (
        <div className="w-full bg-[#030712] text-white flex items-center justify-center py-20 relative overflow-hidden font-sans">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_92%_8%,rgba(132,204,22,0.08),transparent_60%)] pointer-events-none" />
            <div className="relative w-[983px] min-h-[675px] flex rounded-2xl overflow-hidden border border-slate-800 shadow-2xl z-10">
                <div className="w-[483px] relative">
                    <Image src="/image/login/login.jpg" alt="ZoikoNex Professional Team" fill className="object-cover" priority />
                    <div className="absolute inset-0 bg-gradient-to-tr from-cyan-950/95 via-cyan-900/50 to-transparent" />
                    <div className="absolute left-[32px] bottom-[40px] max-w-[360px]">
                        <h2 className="text-blue-50 text-3xl font-bold leading-9 mb-4" style={{ fontFamily: "'Inter', sans-serif" }}>
                            Welcome to <br />ZoikoNex
                        </h2>
                        <p className="text-blue-100/90 text-sm font-normal leading-6" style={{ fontFamily: "'Inter', sans-serif" }}>
                            You have been invited to join your team&apos;s workspace.
                        </p>
                    </div>
                </div>
                <div className="w-[500px] bg-white text-slate-800 px-[30px] py-[37px]">
                    <h3 className="text-slate-700 text-2xl font-extrabold leading-tight" style={FONT}>Accept your invitation</h3>
                    <p className="mt-2 text-slate-500 text-sm leading-relaxed" style={FONT}>Choose a password to finish setting up your account.</p>
                    <Suspense fallback={null}>
                        <AcceptInviteForm />
                    </Suspense>
                </div>
            </div>
        </div>
    );
}
