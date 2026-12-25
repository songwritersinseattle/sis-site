/** Why the server turned a save down (see useFormFetcher). */
export function FormErrors({ errors }: { errors: string[] }) {
  return errors.map((error, i) => (
    <p key={i} role="alert" className="text-red-700 text-sm mb-3">
      {error}
    </p>
  ));
}
