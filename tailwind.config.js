/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["'Segoe UI Variable'", "'Segoe UI'", "Inter", "system-ui", "sans-serif"],
      },
      colors: {
        glass: {
          50: "rgba(255,255,255,0.05)",
          100: "rgba(255,255,255,0.10)",
          200: "rgba(255,255,255,0.18)",
          300: "rgba(255,255,255,0.28)",
        },
      },
      keyframes: {
        floaty: {
          "0%,100%": { transform: "translate3d(0,0,0) scale(1)" },
          "50%": { transform: "translate3d(20px,-30px,0) scale(1.08)" },
        },
        pulseRing: {
          "0%": { transform: "scale(0.9)", opacity: "0.8" },
          "100%": { transform: "scale(1.8)", opacity: "0" },
        },
      },
      animation: {
        floaty: "floaty 14s ease-in-out infinite",
        pulseRing: "pulseRing 1.6s ease-out infinite",
      },
    },
  },
  plugins: [],
};
