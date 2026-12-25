function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
}

/** A person's avatar, or their initials in a gray circle when they have none. */
export function PersonAvatar({
  name,
  image,
}: {
  name: string;
  image: string | null;
}) {
  return image ? (
    <img
      src={image}
      alt=""
      className="w-8 h-8 rounded-full object-cover shrink-0"
    />
  ) : (
    <span className="w-8 h-8 rounded-full bg-gray-300 flex items-center justify-center text-xs font-medium text-gray-700 shrink-0">
      {initials(name)}
    </span>
  );
}
