"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Field, Modal, ModalActions, inputClass } from "@/components/admin/primitives";
import { ReasonDialog } from "@/components/admin/revenue/shared";
import { ApiException } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { PasswordLinkButton } from "./PasswordLinkButton";

export interface StaffAccount {
  id: string;
  email: string;
  status?: string;
  hasSecondFactor?: boolean;
}

/** Posts to identity-tenancy, for the tenant whose list this is. */
export type StaffPost = (path: string, body: unknown, opts?: { stepUpToken?: string }) => Promise<unknown>;

/** What an administrator can do with a staff member's account. The server checks who may do it. */
export function StaffAccountButtons({ person, selfId, post, onChanged, className }: {
  person: StaffAccount;
  selfId?: string;
  post: StaffPost;
  onChanged: () => void;
  className?: string;
}) {
  const [dialog, setDialog] = useState<"suspend" | "restore" | "factor" | null>(null);
  const [code, setCode] = useState("");
  const path = `/v1/users/${person.id}`;
  const status = (person.status ?? "").toLowerCase();
  const close = () => { setDialog(null); setCode(""); };

  const change = useMutation({
    mutationFn: async (run: { done: string; work: () => Promise<unknown> }) => { await run.work(); return run.done; },
    onSuccess: (done) => { toast.success(done); close(); onChanged(); },
    onError: (e) => {
      setCode("");
      toast.error(errMessage(e, "The account could not be changed."));
    },
  });

  const turnOffFactor = async () => {
    let token: string;
    try {
      token = ((await post("/v1/me/step-up", { code: code.trim(), purpose: "identity.staff-second-factor" })) as { step_up_token: string }).step_up_token;
    } catch (e) {
      if (e instanceof ApiException && e.code === "MFA_NOT_ENROLLED") {
        throw new Error("Set up an authenticator app for your own account first. This step needs a code from it.");
      }
      throw e;
    }
    await post(`${path}/mfa/disable`, {}, { stepUpToken: token });
  };

  const mine = !!selfId && selfId === person.id;
  return (
    <>
      {status === "active" && <PasswordLinkButton email={person.email} className={className} send={() => post(`${path}/password-reset`, {})} />}
      {status === "active" && !mine && (
        <button type="button" className={className} aria-label={`Suspend ${person.email}`} onClick={() => setDialog("suspend")}>Suspend</button>
      )}
      {status === "suspended" && !mine && (
        <button type="button" className={className} aria-label={`Restore ${person.email}`} onClick={() => setDialog("restore")}>Restore</button>
      )}
      {person.hasSecondFactor && !mine && (
        <button type="button" className={className} aria-label={`Turn off the lost authenticator of ${person.email}`} onClick={() => setDialog("factor")}>Lost authenticator</button>
      )}

      {/* The lists do not wrap their cells and align them right. */}
      <div className="whitespace-normal text-left">
        {dialog === "suspend" && (
          <ReasonDialog
            title="Suspend this person"
            subtitle={`${person.email} is signed out and cannot sign in until someone restores the account. A page they already have open can keep working for up to 15 minutes.`}
            confirmLabel="Suspend"
            destructive
            pending={change.isPending}
            onClose={close}
            onConfirm={(reason) => change.mutate({ done: `${person.email} is suspended`, work: () => post(`${path}/suspend`, { reason }) })}
          />
        )}
        {dialog === "restore" && (
          <Modal
            title="Restore this person"
            onClose={close}
            footer={<ModalActions onCancel={close} pending={change.isPending} confirmLabel="Restore"
              onConfirm={() => change.mutate({ done: `${person.email} can sign in again`, work: () => post(`${path}/restore`, {}) })} />}
          >
            <p>{person.email} can sign in again with the same password and the same access as before.</p>
          </Modal>
        )}
        {dialog === "factor" && (
          <Modal
            title="Turn off a lost authenticator"
            subtitle="Only after you are sure it is really this person asking."
            onClose={close}
            footer={<ModalActions onCancel={close} pending={change.isPending} disabled={code.trim().length < 6} destructive confirmLabel="Turn it off"
              onConfirm={() => change.mutate({ done: `The authenticator of ${person.email} is off`, work: turnOffFactor })} />}
          >
            <p>{person.email} is signed out. If your company requires an authenticator, they set up a new one at their next sign-in. If not, they can sign in with only their password, so ask them to set one up straight away.</p>
            <Field label="Code from your own authenticator app">
              <input aria-label="Code from your own authenticator app" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} className={inputClass} />
            </Field>
          </Modal>
        )}
      </div>
    </>
  );
}
