import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        navy: "#171738",
        "navy-soft": "#25254f",
        "sikka-blue": "#3b82f6",
        "cool-gray": "#f3f4f8",
        "cool-line": "#e4e6ee",
        ink: "#14251f",
        forest: "#174c3c",
        mint: "#e9f4ed",
        canvas: "#f5f7f5",
        line: "#e4e9e5"
      },
      boxShadow: {
        card: "0 2px 12px rgba(20,37,31,.045)"
      }
    }
  },
  plugins: []
};
export default config;
