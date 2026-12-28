/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#F4F1EA',
        sepia: '#EDE3D2',
        ink: '#222222',
        muted: '#6B6860',
        hairline: '#DDD7CB',
      },
      fontFamily: {
        serif: ['"Newsreader"', '"Charter"', '"Georgia"', 'serif'],
        sans: ['"Inter"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"Fira Code"', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};
