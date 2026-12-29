"use client";

/**
 * What the write-off, refund and policy screens share: who is asking, for which
 * tenant, and the authenticator check before a write-off. The tenant console and
 * the super-admin console give it their own client, so there is one set of
 * screens for both.
 */

import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiException, api, type ApiOpts } from "@/lib/admin/client";
import { errMessage, listOf, shortId } from "@/lib/admin/envelope";
import { decodeJwt, getSession } from "@/lib/admin/session";
import { platformApi } from "@/lib/admin/platform/client";
import { getPlatformSession } from "@/lib/admin/platform/session";
import { Field, Modal, ModalActions, inputMonoClass } from "@/components/admin/primitives";

type Opts = Pick<ApiOpts, "idempotencyKey" | "stepUpToken">;

export interface RevenueClient {
  get<T>(service: string, path: string): Promise<T>;
  post<T>(service: string, path: string, body?: unknown, opts?: Opts): Promise<T>;
}

interface Revenue {
  client: RevenueClient;
  /** Tenant id, first in every query key so tenants never share cached rows. */
  tenant: string;
  userId: string;
  superAdmin: boolean;
  /** Runs an action with a fresh authenticator confirmation, asking if needed. */
  withStepUp<T>(run: (token: string) => Promise<T>): Promise<T>;
}

const Context = createContext<Revenue | null>(null);

export function useRevenue(): Revenue {
  const v = useContext(Context);
  if (!v) throw new Error("useRevenue needs a RevenueProvider");
  return v;
}

/** The person closed the authenticator dialog: not an error to report. */
class Cancelled extends Error {}

/** onError for a mutation that may have been cancelled. */
export const report = (fallback: string) => (e: unknown) => {
  if (!(e instanceof Cancelled)) toast.error(errMessage(e, fallback));
};

/** For a read of something that may not be set up yet: a 404 becomes null. */
export const nullIfMissing = (e: unknown): null => {
  if (e instanceof ApiException && e.status === 404) return null;
  throw e;
};

const subject = (token: string | undefined) => String((token && decodeJwt(token)?.sub) || "");

/** A super admin's client that acts for one tenant. */
function clientFor(tenant: string): RevenueClient {
  // /v1/me is the super admin's own login, never the tenant's.
  const scope = (path: string) => (path.startsWith("/v1/me/") ? {} : { asTenant: tenant });
  return {
    get: (service, path) => platformApi.get(service, path, scope(path)),
    post: (service, path, body, opts) => platformApi.post(service, path, body, { ...opts, ...scope(path) }),
  };
}

/** `asTenant` is set in the super-admin console only. Remount it (key) to switch tenant. */
export function RevenueProvider({ asTenant, children }: { asTenant?: string; children: React.ReactNode }) {
  const [identity] = useState(() => ({
    client: asTenant ? clientFor(asTenant) : (api as RevenueClient),
    tenant: asTenant ?? getSession()?.tenantId ?? "",
    userId: subject(asTenant ? getPlatformSession()?.accessToken : getSession()?.accessToken),
    superAdmin: !!asTenant,
  }));
  const held = useRef<{ token: string; until: number } | null>(null);
  const [asking, setAsking] = useState<{ done: (token: string) => void; cancel: () => void } | null>(null);

  const withStepUp = useCallback(async <T,>(run: (token: string) => Promise<T>): Promise<T> => {
    const ask = () =>
      new Promise<string>((resolve, reject) =>
        setAsking({
          done: (token) => { setAsking(null); resolve(token); },
          cancel: () => { setAsking(null); reject(new Cancelled()); },
        }),
      );
    const token = held.current && held.current.until > Date.now() ? held.current.token : await ask();
    try {
      return await run(token);
    } catch (e) {
      if (!(e instanceof ApiException) || e.code !== "STEP_UP_REQUIRED") throw e;
      held.current = null; // it ran out on the way
      return run(await ask());
    }
  }, []);

  return (
    <Context.Provider value={{ ...identity, withStepUp }}>
      {children}
      {asking && (
        <StepUpDialog
          client={identity.client}
          superAdmin={identity.superAdmin}
          onCancel={asking.cancel}
          onDone={(token, seconds) => {
            // Ten seconds early, so it does not run out between here and billing.
            held.current = { token, until: Date.now() + (seconds - 10) * 1000 };
            asking.done(token);
          }}
        />
      )}
    </Context.Provider>
  );
}

function StepUpDialog({ client, superAdmin, onDone, onCancel }: {
  client: RevenueClient;
  superAdmin: boolean;
  onDone: (token: string, seconds: number) => void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await client.post<{ step_up_token: string; expires_in: number }>("identity", "/v1/me/step-up", {
        code: code.trim(),
        purpose: "billing.write-off",
      });
      onDone(r.step_up_token, r.expires_in);
    } catch (e) {
      setCode("");
      setBusy(false);
      setError(
        e instanceof ApiException && e.code === "MFA_NOT_ENROLLED"
          ? `Your login has no authenticator app yet. Set one up in ${superAdmin ? "Settings" : "Admin Settings"} first.`
          : errMessage(e, "The code could not be checked."),
      );
    }
  };

  return (
    <Modal
      title="Confirm it is you"
      subtitle="Needed for every write-off. It lasts five minutes."
      onClose={onCancel}
      width="w-[380px]"
      footer={<ModalActions onCancel={onCancel} onConfirm={submit} confirmLabel="Confirm" pendingLabel="Checking…" pending={busy} disabled={!code.trim()} />}
    >
      <Field label="Code from your authenticator app" hint="A recovery code works too.">
        <input
          autoFocus
          aria-label="Code from your authenticator app"
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && code.trim() && !busy && submit()}
          className={inputMonoClass}
        />
      </Field>
      {error && <p role="alert" className="text-rose-600">{error}</p>}
    </Modal>
  );
}

/** Turns user ids into something readable: "You", an email, or a short id. */
export function usePeople(): (id: string | undefined, bySuperAdmin?: boolean) => string {
  const { client, tenant, userId } = useRevenue();
  const q = useQuery({
    queryKey: ["revenue", tenant, "people"],
    // Not everyone may list users; then ids are shown.
    queryFn: async () =>
      listOf<{ user_id: string; email: string }>(await client.get("identity", "/v1/users").catch(() => ({})), "users"),
    staleTime: 5 * 60_000,
  });
  return (id, bySuperAdmin) => {
    if (!id) return "—";
    if (id === userId) return "You";
    return q.data?.find((u) => u.user_id === id)?.email ?? (bySuperAdmin ? "ZoikoNex super admin" : shortId(id));
  };
}
