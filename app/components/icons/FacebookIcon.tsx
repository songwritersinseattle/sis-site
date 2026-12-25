import type { ComponentProps } from "react";

export function FacebookIcon(props: ComponentProps<"svg">) {
  return (
    <svg viewBox="0 0 18 18" width="18" height="18" {...props}>
      <path
        fill="#1877F2"
        d="M18 9a9 9 0 1 0-10.406 8.89v-6.29H5.309V9h2.285V7.017c0-2.256 1.343-3.502 3.4-3.502.985 0 2.014.176 2.014.176v2.215h-1.135c-1.118 0-1.467.694-1.467 1.406V9h2.496l-.399 2.6h-2.097v6.29A9.002 9.002 0 0 0 18 9Z"
      />
      <path
        fill="#FFFFFF"
        d="M12.505 11.6 12.904 9h-2.496V7.312c0-.712.349-1.406 1.467-1.406h1.135V3.69s-1.029-.176-2.014-.176c-2.057 0-3.4 1.246-3.4 3.502V9H5.31v2.6h2.285v6.29a9.09 9.09 0 0 0 2.812 0V11.6h2.098Z"
      />
    </svg>
  );
}
