"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ApiException } from "@/lib/admin/client";

/** Emails a staff member a link to choose a new password. The person pressing it never sees the link. */
export function PasswordLinkButton({ email, send, className }: { email: string; send: () => Promise<unknown>; className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className={className}
      aria-label={`Email a password link to ${email}`}
      onClick={async () => {
        setBusy(true);
        try {
          await send();
          toast.success(`A link to choose a new password was emailed to ${email}`);
        } catch (e) {
          toast.error(e instanceof ApiException ? e.message : "The link could not be sent.");
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? "Sending..." : "Reset password"}
    </button>
  );
}
