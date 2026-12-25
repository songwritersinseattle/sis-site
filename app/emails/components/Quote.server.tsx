import { Text } from "@react-email/components";

// A visually offset block for quoting someone else's text verbatim (e.g. the
// comment a notification is about) — distinct from Paragraph's plain body
// copy, so the reader can tell "the app is telling you X" from "here's
// exactly what they wrote".
export function Quote({ children }: { children: string }) {
  return (
    <Text className="font-sans-serif text-almost-black italic border-l-4 border-gray-300 pl-4 whitespace-pre-wrap">
      {children}
    </Text>
  );
}
