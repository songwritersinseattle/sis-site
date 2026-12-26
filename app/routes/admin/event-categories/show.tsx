import { createServerValidate } from "@tanstack/react-form-remix";
import { readDbContext } from "~/lib/db-context";
import { updateCategory } from "~/lib/events/categories.server";
import {
  addCategoryTier,
  deleteCategoryTier,
  updateCategoryTiers,
} from "~/lib/events/tiers.server";
import { registrationTiers } from "~/lib/db/schema";
import {
  addCategoryField,
  deleteCategoryField,
  getCategoryFields,
} from "~/lib/events/categoryFields.server";
import {
  addScopedCapabilityGrant,
  getScopedCapabilityGrantsTable,
  parseCapabilities,
  removeCapabilityGrant,
} from "~/lib/events/capabilityGrants.server";
import { CapabilityGrantsTable } from "~/components/CapabilityGrantsTable";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { formStateFromError } from "~/lib/formErrors";
import { slugify } from "~/lib/slugify";
import {
  CategoryInfoForm,
  categoryInfoFormOptions,
} from "./components/CategoryInfoForm";
import { FieldsPanel, addFieldFormOptions } from "./components/FieldsPanel";
import { TiersPanel, addTierFormOptions } from "./components/TiersPanel";
import {
  isPublicFieldName,
  requiresApprovalFieldName,
  showNamesOnCardsFieldName,
} from "~/components/events/tierIdentityColumns";
import { Route } from "./+types/show";
import { findCategoryById } from "~/lib/repositories/eventCategories.server";
import { listTiersOfCategory } from "~/lib/repositories/registrationTiers.server";

export async function loader({ params, context }: Route.LoaderArgs) {
  const db = context.get(readDbContext);
  const categoryId = Number(params.categoryId);
  if (isNaN(categoryId)) throw new Response("Not Found", { status: 404 });

  const category = await findCategoryById(db, categoryId);
  if (!category) throw new Response("Not Found", { status: 404 });

  const fields = await getCategoryFields(categoryId);

  const tiers = await listTiersOfCategory(db, categoryId);

  // Category scope is the broadest an admin can delegate review/manage
  // rights without going full site-wide — this whole route is already
  // superadmin-gated (event-categories-layout.tsx), so no extra permission
  // check is needed here beyond that (#269).
  const grantRows = await getScopedCapabilityGrantsTable(
    "category",
    categoryId,
  );

  return { category, fields, tiers, grantRows };
}

const serverValidateCategory = createServerValidate({
  ...categoryInfoFormOptions,
  onServerValidate: ({ value }) => {
    if (!value.name?.trim()) return "Name is required";
  },
});

const serverValidateAddField = createServerValidate({
  ...addFieldFormOptions,
  onServerValidate: ({ value }) => {
    if (!value.label?.trim()) return "Label is required";
  },
});

const serverValidateAddTier = createServerValidate({
  ...addTierFormOptions,
  onServerValidate: ({ value }) => {
    if (!value.name?.trim()) return "Name is required";
  },
});

export async function action({ request, params, context }: Route.ActionArgs) {
  const db = context.get(readDbContext);
  const categoryId = Number(params.categoryId);
  if (isNaN(categoryId)) throw new Response("Not Found", { status: 404 });

  const formData = await request.formData();
  const actionType = formData.get("_action") as string;

  switch (actionType) {
    case "updateCategory": {
      try {
        const value = await serverValidateCategory(formData);
        await updateCategory(categoryId, {
          name: value.name.trim(),
          description: value.description || null,
          color: value.color || null,
          hostReviewDefault: value.hostReviewDefault,
        });
      } catch (e) {
        return { updateCategoryFormState: formStateFromError(e) };
      }
      return { ok: true };
    }

    case "addField": {
      let value;
      try {
        value = await serverValidateAddField(formData);
      } catch (e) {
        return { addFieldFormState: formStateFromError(e) };
      }

      const label = value.label.trim();
      const description = value.description.trim() || null;
      const fieldType = value.fieldType;
      const slug = slugify(label);

      await addCategoryField(categoryId, {
        slug,
        label,
        description,
        fieldType,
      });
      return { ok: true };
    }

    case "deleteField": {
      const id = Number(formData.get("id"));
      await deleteCategoryField(id);
      return { ok: true };
    }

    case "addTier": {
      let value;
      try {
        value = await serverValidateAddTier(formData);
      } catch (e) {
        return { addTierFormState: formStateFromError(e) };
      }

      const name = value.name.trim();
      const requiresApproval = value.requiresApproval === "true";
      const isPublic = value.isPublic !== "false";
      const showNamesOnCards = value.showNamesOnCards === "true";
      const slug = slugify(name);

      await addCategoryTier(categoryId, {
        slug,
        name,
        requiresApproval,
        isPublic,
        showNamesOnCards,
      });
      return { ok: true };
    }

    case "deleteTier": {
      const id = Number(formData.get("id"));
      await deleteCategoryTier(id);
      return { ok: true };
    }

    case "updateTiers": {
      const tiers = await listTiersOfCategory(db, categoryId);

      const tierUpdates: Parameters<typeof updateCategoryTiers>[0] = [];
      for (const tier of tiers) {
        const updates: Partial<typeof registrationTiers.$inferInsert> = {};

        const rawRequiresApproval = formData.get(
          requiresApprovalFieldName(tier.id),
        );
        if (rawRequiresApproval !== null) {
          updates.requiresApproval = rawRequiresApproval === "true";
        }

        const rawIsPublic = formData.get(isPublicFieldName(tier.id));
        if (rawIsPublic !== null) {
          updates.isPublic = rawIsPublic === "true";
        }

        const rawShowNames = formData.get(showNamesOnCardsFieldName(tier.id));
        if (rawShowNames !== null) {
          updates.showNamesOnCards = rawShowNames === "true";
        }

        if (Object.keys(updates).length > 0) {
          tierUpdates.push({ tierId: tier.id, values: updates });
        }
      }

      await updateCategoryTiers(tierUpdates);
      return { ok: true };
    }

    case "addGrant": {
      const userId = formData.get("userId") as string | null;
      const target = userId
        ? { userId }
        : { email: formData.get("email") as string };
      const capabilities = parseCapabilities(formData.get("capability"));
      const results = await Promise.all(
        capabilities.map((capability) =>
          addScopedCapabilityGrant(capability, "category", categoryId, target),
        ),
      );
      return results.find((r) => "error" in r) ?? { ok: true };
    }

    case "removeGrant": {
      const grantId = Number(formData.get("grantId"));
      return removeCapabilityGrant(grantId);
    }

    default:
      throw new Response("Bad Request", { status: 400 });
  }
}

export default function EventCategoryShow({
  loaderData,
}: Route.ComponentProps) {
  const { category, fields, tiers, grantRows } = loaderData;

  return (
    <div className="space-y-8">
      <Breadcrumbs
        items={[
          { label: "Admin", to: "/admin" },
          { label: "Event Categories", to: "/admin/events/categories" },
          { label: category.name },
        ]}
      />

      <div>
        <h2 className="font-serif text-2xl font-bold">{category.name}</h2>
        <p className="text-sm text-gray-500 font-mono mt-1">{category.slug}</p>
      </div>

      <CategoryInfoForm category={category} />

      <FieldsPanel fields={fields} />

      <TiersPanel categoryId={category.id} tiers={tiers} />

      <CapabilityGrantsTable
        title="Permissions"
        description={
          category.hostReviewDefault === "allowed"
            ? "Categories that let hosts approve/reject applications by default rarely need Review here — grant it to let someone review every event in this category's applications without being a host. Manage lets someone edit every series/event in this category and manage their hosts/grants."
            : "This category requires the Review permission to approve/reject applications — hosts can't review unless granted here or at the series/event level. Manage lets someone edit every series/event in this category and manage their hosts/grants. Grants here apply to every series and event in this category."
        }
        rows={grantRows}
        addFieldLabel="Add person"
        applicationsPossessive="this category's"
        manageSubject="this category"
      />
    </div>
  );
}
