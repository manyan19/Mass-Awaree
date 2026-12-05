/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      colors: {
        navy: {
          950: '#040712',
          900: '#070c1c',
          850: '#0b1228',
          800: '#0f1836',
        },
      },
      boxShadow: {
        glow: '0 0 25px -5px rgba(6, 182, 212, 0.25)',
        'glow-red': '0 0 30px -5px rgba(239, 68, 68, 0.35)',
        'glow-violet': '0 0 25px -5px rgba(139, 92, 246, 0.28)',
      },
    },
  },
  plugins: [],
}
