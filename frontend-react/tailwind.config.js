/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        maroon: {
          50:  '#fdf2f2',
          100: '#fde8e8',
          200: '#fbd5d5',
          300: '#f8b4b4',
          400: '#f98080',
          500: '#800000',
          600: '#6b0000',
          700: '#5a0000',
          800: '#4a0000',
          900: '#3b0000',
        }
      }
    }
  },
  plugins: []
}