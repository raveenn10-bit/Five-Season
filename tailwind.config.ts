import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Light luxury theme: "obsidian" = page surfaces, "ivory" = ink (names kept for compatibility).
        obsidian: {
          DEFAULT: '#FFFFFF',
          soft: '#FAF7F2',
          elevated: '#F3EEE6',
        },
        champagne: {
          DEFAULT: '#946B12',
          light: '#B8861B',
          dark: '#6F500D',
        },
        ivory: {
          DEFAULT: '#17151F',
          muted: '#4B4658',
        },
        ink: '#17151F',
        rose: { fs: '#E8578A' },
        iris: '#6C5CE7',
        lagoon: '#0EA5A4',
        sunset: '#F59E0B',
        botanical: {
          DEFAULT: '#33483D',
          deep: '#24342C',
        },
        taupe: {
          DEFAULT: '#6B6478',
          muted: '#8A8496',
        },
      },
      fontFamily: {
        editorial: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['"Manrope"', '"Noto Sans Sinhala"', 'system-ui', 'sans-serif'],
        sinhala: ['"Noto Sans Sinhala"', '"Manrope"', 'sans-serif'],
      },
      letterSpacing: {
        editorial: '0.18em',
        widest: '0.28em',
      },
    },
  },
  plugins: [],
};

export default config;
