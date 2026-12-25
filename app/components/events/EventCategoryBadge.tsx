import { contrastingTextColor } from "~/lib/color";

export type EventCategoryBadgeProps = {
  categoryName: string;
  categoryColor?: string | null;
};

export default function EventCategoryBadge({
  categoryName,
  categoryColor,
}: EventCategoryBadgeProps) {
  const backgroundColor = categoryColor ?? "#6b7280";
  return (
    <span
      className="inline-block mt-1 text-xs font-semibold px-2 py-0.5 rounded-full"
      style={{ backgroundColor, color: contrastingTextColor(backgroundColor) }}
    >
      {categoryName}
    </span>
  );
}
