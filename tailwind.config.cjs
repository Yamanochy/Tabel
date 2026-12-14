// npx tailwindcss@3.4.17 -c tailwind.config.cjs -o utilities.css --minify
module.exports = {
  content: ["./index.html", "./*.js"],
  theme: {
    extend: {
      colors: {
        diesel: { DEFAULT: "#14213D", 700: "#1B2C50", 500: "#26406E" },
        route: { DEFAULT: "#F2A93B", 600: "#D98F1F" },
        brick: { DEFAULT: "#C6432B" },
        shift: { DEFAULT: "#2F9E64" },
      },
      fontFamily: {
        display: ["'Space Grotesk'", "sans-serif"],
        sans: ["Inter", "-apple-system", "BlinkMacSystemFont", "sans-serif"],
        mono: ["'JetBrains Mono'", "monospace"],
      },
    },
  },
};
