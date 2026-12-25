import { z } from "zod";
import { CurrentUserResponseData } from "~/lib/api-types/current-user";

type Props = {
  currentUser: z.infer<typeof CurrentUserResponseData>;
};

function HomeMemberIntro({ currentUser }: Props) {
  return (
    <h1 className="font-serif text-4xl sm:text-5xl font-bold mb-8">
      Welcome, {currentUser.name}
    </h1>
  );
}

export default HomeMemberIntro;
