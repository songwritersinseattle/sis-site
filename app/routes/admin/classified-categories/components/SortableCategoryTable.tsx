import { DragDropProvider } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { move } from "@dnd-kit/helpers";
import { Button } from "~/components/ui/Button";
import { TextLink } from "~/components/ui/TextLink";

export type SortableCategory = {
  id: number;
  name: string;
  adCount: number;
};

type Props = {
  categories: SortableCategory[];
  /** Called with every category id in its new order after a completed drag. */
  onReorder: (orderedIds: number[]) => void;
  onDelete: (category: SortableCategory) => void;
};

/**
 * The categories in display order; drag a row by its handle (or focus the
 * handle and use Space + arrow keys) to reorder. The parent owns the order,
 * so it can show the new order optimistically while the save is in flight.
 */
export function SortableCategoryTable({
  categories,
  onReorder,
  onDelete,
}: Props) {
  return (
    <DragDropProvider
      onDragEnd={(event) => {
        if (event.canceled) return;
        const ids = categories.map((c) => c.id);
        const reordered = move(ids, event);
        if (reordered.some((id, i) => id !== ids[i])) onReorder(reordered);
      }}
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-black text-left">
              <th className="pb-2 pr-2 w-10">
                <span className="sr-only">Reorder</span>
              </th>
              <th className="pb-2 pr-4">Category</th>
              <th className="pb-2 pr-4">Ads</th>
              <th className="pb-2">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {categories.map((category, index) => (
              <SortableCategoryRow
                key={category.id}
                category={category}
                index={index}
                onDelete={onDelete}
              />
            ))}
          </tbody>
        </table>
      </div>
    </DragDropProvider>
  );
}

function SortableCategoryRow({
  category,
  index,
  onDelete,
}: {
  category: SortableCategory;
  index: number;
  onDelete: (category: SortableCategory) => void;
}) {
  const { ref, handleRef, isDragging } = useSortable({
    id: category.id,
    index,
  });

  return (
    <tr
      ref={ref}
      className={`border-b border-gray-200 ${isDragging ? "bg-gray-100 shadow-md" : "bg-white"}`}
    >
      <td className="py-2 pr-2">
        <button
          type="button"
          ref={handleRef}
          aria-label={`Drag to reorder ${category.name}`}
          className="cursor-grab touch-none px-2 text-gray-500 hover:text-black"
        >
          <span aria-hidden="true">⠿</span>
        </button>
      </td>
      <td className="py-2 pr-4">
        <TextLink to={`/admin/classifieds/categories/${category.id}`}>
          {category.name}
        </TextLink>
      </td>
      <td className="py-2 pr-4 text-sm text-gray-600">{category.adCount}</td>
      <td className="py-2">
        <Button
          type="button"
          className="text-sm bg-red-600 hover:bg-red-800"
          onClick={() => onDelete(category)}
        >
          Delete
        </Button>
      </td>
    </tr>
  );
}
