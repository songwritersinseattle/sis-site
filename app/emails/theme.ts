import { pixelBasedPreset, type TailwindConfig } from "@react-email/components";

// Hand-declared, react-email-shaped copy of this project's brand tokens.
// Keep in sync by hand with app/styles/global.css's `@theme` block — that
// file is the real source of truth (Tailwind v4), but react-email's
// <Tailwind> wrapper needs a v3-shaped config object, and the repo's
// tailwind.config.js is a stale v3 leftover we don't want to import from an
// email-rendering module that must stay free of app-side dependencies.
//
// Email clients don't reliably load custom @font-face fonts (Gmail strips
// them entirely), so these use safe fallback stacks that echo the site's
// serif/sans-serif split instead of loading Libre Baskerville/Archivo.
//
// pixelBasedPreset swaps Tailwind's default rem-based font-size/spacing
// scale for px values — confirmed via a real send through mailpit's
// html-check that the rem units it otherwise emits aren't supported by
// several email clients (Outlook chief among them).
export const emailTheme: TailwindConfig = {
  theme: {
    extend: {
      ...pixelBasedPreset.theme?.extend,
      colors: {
        "sis-red": "#c43d00",
        "sis-gold": "#faeec4",
        "light-grey": "rgb(244, 245, 246)",
        "almost-black": "rgb(17, 17, 17)",
      },
      fontFamily: {
        serif: ["Georgia", "Times New Roman", "serif"],
        "sans-serif": ["Helvetica", "Arial", "sans-serif"],
      },
    },
  },
};
