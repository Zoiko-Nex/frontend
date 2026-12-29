'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AuthCard, AuthNote, AUTH_FONT, authButton, authInput, authLabel, NewPasswordFields, newPasswordProblem } from '@/app/components/auth/AuthCard';
import { MIN_PASSWORD } from '@/lib/admin/password-reset';

// Invite emails link here: {APP_BASE_URL}/accept-invite?token=... (backend #206).
// The invited person chooses a password; identity creates and activates the
// user, then they sign in normally.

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
        const problem = newPasswordProblem(password, confirm, MIN_PASSWORD);
        if (problem) {
            setError(problem);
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
            <div className="mt-8">
                <AuthNote tone="warn">This invitation link is incomplete. Open the link from your invitation email again, or ask your administrator to send a new invitation.</AuthNote>
            </div>
        );
    }

    if (done) {
        return (
            <div className="mt-8 space-y-6">
                <AuthNote tone="ok">Your account is ready. Sign in with your email and the password you just chose.</AuthNote>
                <Link href="/login" className={authButton} style={AUTH_FONT}>Go to Login</Link>
            </div>
        );
    }

    return (
        <form className="mt-8 space-y-5" onSubmit={submit}>
            <div>
                <label htmlFor="full-name" className={authLabel} style={AUTH_FONT}>Full name (optional)</label>
                <input id="full-name" type="text" autoComplete="name" placeholder="As on your invitation if left empty" className={authInput} style={AUTH_FONT} value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </div>
            <NewPasswordFields password={password} setPassword={setPassword} confirm={confirm} setConfirm={setConfirm} min={MIN_PASSWORD} />
            {error && <AuthNote tone="error">{error}</AuthNote>}
            <button type="submit" disabled={loading} className={authButton} style={AUTH_FONT}>
                {loading ? 'Setting up your account...' : 'Accept invitation'}
            </button>
        </form>
    );
}

export default function AcceptInvitePage() {
    return (
        <AuthCard
            headline={<>Welcome to <br />ZoikoNex</>}
            note="You have been invited to join your team's workspace."
            title="Accept your invitation"
            intro="Choose a password to finish setting up your account."
        >
            <Suspense fallback={null}>
                <AcceptInviteForm />
            </Suspense>
        </AuthCard>
    );
}
