import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}", "./components/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#211d19",
        brand: {
          50: "#fbf1ef",
          100: "#f2dcd8",
          300: "#db948c",
          500: "#c3392e",
          600: "#b3261e",
          700: "#8f211b",
          800: "#711a16",
        },
      },
      boxShadow: { card: "0 2px 12px rgba(24,50,56,.06)" },
    },
  },
  plugins: [],
};
export default config;
