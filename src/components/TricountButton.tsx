"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { createTricountForEvent, type FormState } from "@/app/actions";
import { FieldError } from "./Field";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn-quiet" disabled={pending}>
      {pending ? "Création en cours…" : "Créer le tricount"}
    </button>
  );
}

/** Also the retry: a failed creation leaves the event intact and this button here. */
export function TricountButton({ slug }: { slug: string }) {
  const [state, action] = useActionState<FormState, FormData>(createTricountForEvent, {});

  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="slug" value={slug} />
      <Submit />
      <p className="text-muted text-sm text-pretty">
        Toi et les personnes qui ont répondu oui y serez ajoutés, celles qui
        répondront oui ensuite aussi. Les dépenses se saisissent dans
        l&apos;app Tricount ; qui doit combien s&apos;affichera sur la page de
        l&apos;événement.
      </p>
      <FieldError message={state.errors?.form} />
    </form>
  );
}
