import { SingleImageEditor } from "~/components/SingleImageEditor";
import { ATTACHMENT_DEFINITIONS } from "~/lib/attachments";

/** A member's profile photo (see profilePhotoAction for the actions it posts). */
export function ProfilePhotoEditor({ image }: { image: string | null }) {
  return (
    <SingleImageEditor
      label="Photo"
      image={image}
      definition={ATTACHMENT_DEFINITIONS.user.photo}
      setAction="setPhoto"
      removeAction="removePhoto"
    />
  );
}
