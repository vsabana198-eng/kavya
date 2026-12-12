/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        cream: '#F7F6F2',
        ink: '#14213D',
        accent: {
          DEFAULT: '#0F766E',
          dark: '#0B5A54',
          light: '#14B8A6',
          wash: '#E6F2F0',
        },
        success: { DEFAULT: '#2F9E44', wash: '#E7F5EA' },
        warn: { DEFAULT: '#B45309', wash: '#FDF3E3' },
        danger: { DEFAULT: '#C0392B', wash: '#FBEAE8' },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      borderRadius: {
        card: '20px',
      },
      boxShadow: {
        soft: '0 2px 16px rgba(20, 33, 61, 0.08)',
        lift: '0 6px 24px rgba(20, 33, 61, 0.12)',
      },
      keyframes: {
        'pulse-ring': {
          '0%': { transform: 'scale(1)', opacity: '0.55' },
          '100%': { transform: 'scale(1.75)', opacity: '0' },
        },
        wave: {
          '0%, 100%': { transform: 'scaleY(0.35)' },
          '50%': { transform: 'scaleY(1)' },
        },
        'fade-up': {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'pulse-ring': 'pulse-ring 1.6s ease-out infinite',
        wave: 'wave 0.9s ease-in-out infinite',
        'fade-up': 'fade-up 220ms ease-out',
      },
    },
  },
  plugins: [],
};
