import { useState } from "react";
import { redirect } from "react-router";
import { createServerValidate } from "@tanstack/react-form-remix";
import { assertCanOne, getAbility } from "~/lib/ability.server";
import { readDbContext } from "~/lib/db-context";
import { formStateFromError } from "~/lib/formErrors";
import {
  findLinksToTerm,
  getTerm,
  isTermSlugTakenError,
  listMergeTargets,
  mergeTerms,
  updateTerm,
} from "~/lib/termAdmin.server";
import { Box } from "~/components/ui/Box";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { Button } from "~/components/ui/Button";
import { ConfirmDialog } from "~/components/ui/ConfirmDialog";
import { SelectInput } from "~/components/forms/Forms";
import { useFormFetcher } from "~/lib/useFormFetcher";
import { termFormOptions, termFormSchema } from "./termForm";
import { validateTermFormValues } from "./termValidation.server";
import { TermForm } from "./components/TermForm";
import { Route } from "./+types/show";

const serverValidate = createServerValidate({
  ...termFormOptions,
  onServerValidate: () => undefined,
});

async function loadTerm(context: Route.LoaderArgs["context"], termId: string) {
  const id = Number(termId);
  const term = Number.isInteger(id)
    ? await getTerm(context.get(readDbContext), id)
    : undefined;
  if (!term) throw new Response("Not Found", { status: 404 });
  return term;
}

export async function loader({ params, context }: Route.LoaderArgs) {
  const term = await loadTerm(context, params.termId);
  assertCanOne(await getAbility(context), "update", "Term", term);

  const db = context.get(readDbContext);
  return {
    term,
    mergeTargets: await listMergeTargets(db, term),
    linkers: await findLinksToTerm(db, term.kind, term.slug),
  };
}

export async function action({ params, request, context }: Route.ActionArgs) {
  const term = await loadTerm(context, params.termId);
  assertCanOne(await getAbility(context), "update", "Term", term);

  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "updateTerm": {
      let values;
      try {
        values = await serverValidate(formData);
      } catch (e) {
        return { formState: formStateFromError(e) };
      }
      // A kind that isn't a tag or category only comes from a doctored request.
      const parsed = termFormSchema.safeParse(values);
      if (!parsed.success) throw new Response("Bad Request", { status: 400 });
      const parsedData = parsed.data;
      const result = validateTermFormValues(parsedData, { editing: true });
      if ("error" in result) return { error: result.error };

      try {
        await updateTerm(term.id, result.data);
      } catch (e) {
        if (isTermSlugTakenError(e)) {
          return {
            error: `A ${term.kind} at /${term.kind}/${result.data.slug} already exists.`,
          };
        }
        throw e;
      }
      return { ok: true };
    }
    case "mergeTerm": {
      const targetId = Number(formData.get("targetId"));
      if (!Number.isInteger(targetId) || targetId === term.id) {
        return { error: "Pick the one to merge this into" };
      }
      const target = await getTerm(context.get(readDbContext), targetId);
      if (!target || target.kind !== term.kind) {
        return { error: "Pick the one to merge this into" };
      }
      // Merging deletes this term, so it needs the delete ability too.
      assertCanOne(await getAbility(context), "delete", "Term", term);

      await mergeTerms(term.id, target.id);
      return redirect(`/admin/cms/terms/${target.id}`);
    }
    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

function MergePanel({
  term,
  mergeTargets,
}: {
  term: { name: string; kind: string; postCount: number };
  mergeTargets: { id: number; name: string }[];
}) {
  const { fetcher, errors } = useFormFetcher();
  const [targetId, setTargetId] = useState("");
  const [confirming, setConfirming] = useState(false);
  const target = mergeTargets.find((t) => String(t.id) === targetId);

  return (
    <Box>
      <h3 className="font-bold text-lg mb-2">Merge into another {term.kind}</h3>
      <p className="text-sm text-gray-600 mb-4">
        Moves every post using {term.name} over to the {term.kind} you pick,
        then deletes {term.name}. Use it for duplicates and misspellings.
      </p>
      {mergeTargets.length === 0 ? (
        <p>There is no other {term.kind} to merge into.</p>
      ) : (
        <div className="space-y-4">
          <SelectInput
            aria-label={`Merge ${term.name} into`}
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            options={[
              { value: "", label: `Choose a ${term.kind}…` },
              ...mergeTargets.map((t) => ({
                value: String(t.id),
                label: t.name,
              })),
            ]}
          />
          {errors.map((message) => (
            <p key={message} role="alert" className="text-red-700 text-sm">
              {message}
            </p>
          ))}
          <Button
            type="button"
            disabled={!target}
            onClick={() => setConfirming(true)}
          >
            Merge
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Merge ${term.name}?`}
        description={
          <>
            <strong>{term.name}</strong> will be deleted, and its{" "}
            {term.postCount} {term.postCount === 1 ? "post" : "posts"} tagged
            with <strong>{target?.name}</strong> instead. Its page at its old
            address will stop working.
          </>
        }
        confirmLabel="Merge"
        destructive
        onConfirm={async () => {
          await fetcher.submit(
            { _action: "mergeTerm", targetId },
            { method: "post" },
          );
        }}
      />
    </Box>
  );
}

export default function AdminTermShow({ loaderData }: Route.ComponentProps) {
  const { term, mergeTargets, linkers } = loaderData;
  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: "Tags and categories", to: "/admin/cms/terms" },
          { label: term.name },
        ]}
      />
      <div className="space-y-1">
        <h2 className="font-serif text-2xl font-bold">{term.name}</h2>
        <p className="text-sm text-gray-600">
          Used by {term.postCount} {term.postCount === 1 ? "post" : "posts"}
        </p>
      </div>
      <TermForm
        actionName="updateTerm"
        submitLabel="Save"
        initialValues={{ kind: term.kind, name: term.name, slug: term.slug }}
        savedSlug={term.slug}
        linkers={linkers}
      />
      <MergePanel term={term} mergeTargets={mergeTargets} />
    </div>
  );
}
