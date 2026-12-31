"use client";

/** The name fields of a person or a company, and changing a saved name. */

import React, { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { Field, Modal, ModalActions, inputClass } from "@/components/admin/primitives";

export interface Name {
  first_name: string;
  middle_name: string;
  last_name: string;
  legal_name: string;
}

export const noName: Name = { first_name: "", middle_name: "", last_name: "", legal_name: "" };

export const nameReady = (person: boolean, n: Name) => !!(person ? n.first_name.trim() && n.last_name.trim() : n.legal_name.trim());

/** Only the names that belong to the kind: one typed before a switch is not sent. */
export const nameFor = (person: boolean, n: Name): Partial<Name> =>
  person ? { first_name: n.first_name, middle_name: n.middle_name, last_name: n.last_name } : { legal_name: n.legal_name };

export function NameFields({ person, value, onChange }: { person: boolean; value: Name; onChange: (n: Name) => void }) {
  const text = (key: keyof Name, label: string) => (
    <Field label={label}>
      <input aria-label={label} autoComplete="off" maxLength={100} value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} className={inputClass} />
    </Field>
  );
  if (!person) return text("legal_name", "Company's legal name");
  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {text("first_name", "First name")}
        {text("last_name", "Last name")}
      </div>
      {text("middle_name", "Middle name (optional)")}
    </>
  );
}

export function ChangeName({ partyId, person, onClose }: { partyId: string; person: boolean; onClose: () => void }) {
  const [name, setName] = useState(noName);
  const save = useMutation({
    mutationFn: () => api.patch("customer", `/v1/parties/${partyId}`, nameFor(person, name)),
    onSuccess: () => { toast.success("Name changed"); onClose(); },
    onError: (e) => toast.error(errMessage(e, "The name could not be changed.")),
  });
  return (
    <Modal title="Change the name" subtitle="Write the whole name. It replaces the one that is saved." onClose={onClose}
      footer={<ModalActions onCancel={onClose} onConfirm={() => save.mutate()} confirmLabel="Save" pending={save.isPending} disabled={!nameReady(person, name)} />}>
      <NameFields person={person} value={name} onChange={setName} />
    </Modal>
  );
}
