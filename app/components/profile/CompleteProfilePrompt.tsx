import { z } from "zod";
import { Link } from "react-router";
import { CurrentUserResponseData } from "~/lib/api-types/current-user";
import { Box } from "../ui/Box";
import { Heading3 } from "../ui/Typography";

type Props = {
  currentUser: z.infer<typeof CurrentUserResponseData>;
};

export default function CompleteProfilePrompt({ currentUser }: Props) {
  const missingBio = !currentUser.bio;
  const missingPhoto = !currentUser.image;

  if (!missingBio && !missingPhoto) {
    return null;
  }

  const missing =
    missingBio && missingPhoto
      ? "a photo and a short bio"
      : missingBio
        ? "a short bio"
        : "a photo";

  return (
    <Box variant="secondary" className="mb-16">
      <Heading3 className="mb-2">Complete your profile</Heading3>
      <p className="text-sm mb-4">
        Add {missing} so you can be part of showcases and other performance
        opportunities.
      </p>
      <Link
        to="/my-account"
        className="inline-block bg-almost-black text-white rounded-full px-6 py-2 text-center font-semibold hover:bg-gray-700 transition-colors"
      >
        Update your profile
      </Link>
    </Box>
  );
}
