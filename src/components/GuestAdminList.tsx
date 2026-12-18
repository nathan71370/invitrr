"use client";

import { useActionState, useId, useState } from "react";
import { useFormStatus } from "react-dom";
import { Select } from "@azrodorza/inkrr/react";
import { type FormState, removeGuestRsvp, setGuestRsvp } from "@/app/actions";
import { Avatar } from "./Avatar";
import { ConfirmSubmit } from "./ConfirmSubmit";
import type { RsvpStatus } from "@/db/schema";
import type { RsvpView } from "@/lib/rsvp";
import { MAX_PLUS_ONES } from "@/lib/validation";

const LABELS: Record<RsvpStatus, string> = {
  yes: "Présent",
  maybe: "Peut-être",
  no: "Absent",
};

const STATUS_OPTIONS = (Object.keys(LABELS) as RsvpStatus[]).map((value) => ({
  value,
  label: LABELS[value],
}));

function SaveButton({ dirty }: { dirty: boolean }) {
  const { pending } = useFormStatus();
  if (!dirty) return null;
  return (
    <button type="submit" className="btn btn-sm" disabled={pending}>
      {pending ? "…" : "Enregistrer"}
    </button>
  );
}

function Row({ guest, slug }: { guest: RsvpView; slug: string }) {
  const [state, action] = useActionState<FormState, FormData>(setGuestRsvp, {});
  const id = useId();

  const [status, setStatus] = useState<RsvpStatus>(guest.status);
  const [plusOnes, setPlusOnes] = useState(guest.plusOnes);

  const dirty = status !== guest.status || plusOnes !== guest.plusOnes;

  return (
    <li className="border-line border-t py-4 first:border-t-0">
      <form action={action} className="flex flex-wrap items-center gap-x-3 gap-y-3">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="rsvpId" value={guest.id} />
        <input type="hidden" name="plusOnes" value={plusOnes} />

        <Avatar name={guest.name} photo={guest.photo} size={36} />

        <div className="min-w-[9rem] flex-1">
          <p className="leading-tight font-semibold">
            {guest.name}
            {guest.hostEditedAt ? (
              <span className="text-muted ml-2 text-xs font-normal">
                modifié par toi
              </span>
            ) : null}
          </p>
          {guest.message ? (
            <p className="text-muted text-sm text-pretty">« {guest.message} »</p>
          ) : null}
        </div>

        <label className="sr-only" htmlFor={`${id}-status`}>
          Réponse de {guest.name}
        </label>
        <Select
          id={`${id}-status`}
          name="status"
          value={status}
          onChange={(value) => setStatus(value as RsvpStatus)}
          options={STATUS_OPTIONS}
          className="select-pill"
        />

        {status === "yes" ? (
          <span className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label={`Un accompagnant de moins pour ${guest.name}`}
              className="btn btn-quiet btn-sm btn-round"
              onClick={() => setPlusOnes((n) => Math.max(0, n - 1))}
            >
              −
            </button>
            <span className="w-10 text-center text-sm tabular-nums">
              {plusOnes === 0 ? "seul" : `+${plusOnes}`}
            </span>
            <button
              type="button"
              aria-label={`Un accompagnant de plus pour ${guest.name}`}
              className="btn btn-quiet btn-sm btn-round"
              onClick={() => setPlusOnes((n) => Math.min(MAX_PLUS_ONES, n + 1))}
            >
              +
            </button>
          </span>
        ) : null}

        <SaveButton dirty={dirty} />

        <ConfirmSubmit
          label="Retirer"
          confirmLabel="Retirer la réponse"
          formAction={removeGuestRsvp}
          className="link text-muted hover:text-danger min-h-10 font-medium"
          confirmClassName="btn btn-sm btn-danger"
        />
      </form>

      {state.errors?.form ? (
        <p className="text-danger mt-1 text-sm font-semibold" role="alert">
          {state.errors.form}
        </p>
      ) : null}
    </li>
  );
}

export function GuestAdminList({
  guests,
  slug,
}: {
  guests: RsvpView[];
  slug: string;
}) {
  if (guests.length === 0) {
    return (
      <p className="text-muted text-sm">
        Personne n&apos;a encore répondu.
      </p>
    );
  }

  return (
    <>
      <ul>
        {guests.map((guest) => (
          <Row key={guest.id} guest={guest} slug={slug} />
        ))}
      </ul>
      <p className="text-muted mt-4 text-sm text-pretty">
        Changer une réponse ici la marque comme modifiée par toi, et la personne
        le voit sur sa page. Son mot reste intact : il ne t&apos;appartient pas
        de le réécrire.
      </p>
    </>
  );
}
