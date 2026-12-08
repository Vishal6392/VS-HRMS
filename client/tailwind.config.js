/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: 'rgb(var(--brand-50-rgb, 238 242 255) / <alpha-value>)',
          100: 'rgb(var(--brand-100-rgb, 224 231 255) / <alpha-value>)',
          200: 'rgb(var(--brand-200-rgb, 199 210 254) / <alpha-value>)',
          500: 'rgb(var(--brand-500-rgb, 79 70 229) / <alpha-value>)',
          600: 'rgb(var(--brand-600-rgb, 67 56 202) / <alpha-value>)',
          700: 'rgb(var(--brand-700-rgb, 55 48 163) / <alpha-value>)',
          800: 'rgb(var(--brand-800-rgb, 49 46 129) / <alpha-value>)',
          900: 'rgb(var(--brand-900-rgb, 30 27 75) / <alpha-value>)',
          navy: '#0F172A',
        },
        surface: {
          bg: '#F8FAFC',
          card: '#FFFFFF',
          border: '#E2E8F0',
          subtle: '#F1F5F9',
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        'card': '0 1px 3px 0 rgba(0, 0, 0, 0.05), 0 1px 2px -1px rgba(0, 0, 0, 0.05)',
        'card-hover': '0 4px 6px -1px rgba(0, 0, 0, 0.07), 0 2px 4px -2px rgba(0, 0, 0, 0.05)',
        'modal': '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
      }
    },
  },
  plugins: [],
}
