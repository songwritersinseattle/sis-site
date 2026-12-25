import { PersonIcon } from "@radix-ui/react-icons";

/** A poster's avatar (or a placeholder) and name, as shown on an ad. */
export function PosterByline({
  name,
  image,
}: {
  name: string;
  image: string | null;
}) {
  return (
    <span className="flex items-center gap-2">
      {image ? (
        <img src={image} alt="" className="w-6 h-6 rounded-full object-cover" />
      ) : (
        <PersonIcon className="w-6 h-6 rounded-full bg-gray-200 p-1 text-gray-400" />
      )}
      {name}
    </span>
  );
}
