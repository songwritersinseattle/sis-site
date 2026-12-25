/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      colors: {
        "sis-red": "#c43d00",
        "sis-gold": "#faeec4",
        "light-grey": "rgb(244, 245, 246)",
        "almost-black": "rgb(17, 17, 17)",
      },
      fontFamily: {
        serif: ["Libre Baskerville", "serif"],
        "sans-serif": ["Archivo", "sans-serif"],
      },
      typography: () => ({
        DEFAULT: {
          css: {
            a: {
              "text-decoration": "none",
              "&:hover": {
                "text-decoration": "underline",
              },
            },
          },
        },
        "sis-red": {
          css: {
            "--tw-prose-links": "#c43d00",
            "--tw-prose-invert-links": "#faeec4",
          },
        },
      }),
    },
  },
};
