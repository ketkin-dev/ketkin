/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: {
          dark: 'var(--c-primary-dark)',
          main: 'var(--c-primary-main)',
          light: 'var(--c-primary-light)',
          mist: 'var(--c-primary-mist)',
          glow: 'var(--c-primary-glow)',
        },
        accent: {
          dark: 'var(--c-accent-dark)',
          main: 'var(--c-accent-main)',
          light: 'var(--c-accent-light)',
          foil: 'var(--c-accent-foil)',
        },
        surface: {
          deep: 'var(--c-surface-deep)',
          dark: 'var(--c-surface-dark)',
          main: 'var(--c-surface-main)',
          light: 'var(--c-surface-light)',
        },
        text: {
          dark: 'var(--c-text-dark)',
          main: 'var(--c-text-main)',
          light: 'var(--c-text-light)',
          white: '#ffffff',
        },
        danger: 'var(--c-danger)',
        well: 'var(--c-well)',
        'well-soft': 'var(--c-well-soft)',
        chip: 'var(--c-chip)',
        'chip-strong': 'var(--c-chip-strong)',
        'chip-faint': 'var(--c-chip-faint)',
        line: 'var(--c-line)',
        'line-soft': 'var(--c-line-soft)',
        'line-strong': 'var(--c-line-strong)',
        scrim: 'var(--c-scrim)',
      },
      fontFamily: {
        title: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
        body: ['"Be Vietnam Pro"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      animation: {
        float: 'float 7s ease-in-out infinite',
        'glow-pulse': 'glow-pulse 3s ease-in-out infinite',
        shimmer: 'shimmer 3s linear infinite',
        'fade-up': 'fade-up 0.7s ease-out both',
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-14px)' },
        },
        'glow-pulse': {
          '0%, 100%': { opacity: '0.35' },
          '50%': { opacity: '1' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(22px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      backgroundImage: {
        'gradient-radial': 'radial-gradient(var(--tw-gradient-stops))',
      },
    },
  },
  plugins: [],
};
