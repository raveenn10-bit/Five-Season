import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Dark cinematic gold theme (original FiveSeason look): "obsidian" = page surfaces, "ivory" = ink (names kept for compatibility).
        obsidian: {
          DEFAULT: '#111111',
          soft: '#1A1A1A',
          elevated: '#222222',
        },
        champagne: {
          DEFAULT: '#D4AF37',
          light: '#F3CF5A',
          dark: '#A8892A',
        },
        ivory: {
          DEFAULT: '#F4F1EA',
          muted: '#B9B3A7',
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
        editorial: ['"Montserrat"', 'system-ui', 'sans-serif'],
        display: ['"Montserrat"', 'system-ui', 'sans-serif'],
        sans: ['"Outfit"', '"Manrope"', '"Noto Sans Sinhala"', 'system-ui', 'sans-serif'],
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
