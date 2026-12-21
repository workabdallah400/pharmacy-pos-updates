/** @type {import('tailwindcss').Config} */
import animate from 'tailwindcss-animate';

export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      keyframes: {
        fadeIn: {
          from: { opacity: '0', transform: 'translateY(-4px)' },
          to: { opacity: '1', transform: 'translateY(0)' }
        },
        shake: {
          '0%, 100%': { transform: 'translateX(0)' },
          '20%, 60%': { transform: 'translateX(-4px)' },
          '40%, 80%': { transform: 'translateX(4px)' }
        }
      },
      animation: {
        fadeIn: 'fadeIn 0.2s ease-out',
        shake: 'shake 0.35s ease-in-out'
      },
      colors: {
        /* iOS system palette — every accent maps to an Apple semantic color */
        teal: {
          50: '#F2F8FF',
          100: '#E5F1FF',
          200: '#CCE4FF',
          300: '#99CBFF',
          400: '#66B2FF',
          500: '#3399FF',
          600: '#007AFF',
          700: '#0062CC',
          800: '#004C99',
          900: '#003D7A',
          950: '#00254D'
        },
        emerald: {
          50: '#F0FBF3',
          100: '#DEF7E5',
          200: '#BFEFCC',
          300: '#8FE3A6',
          400: '#5FD47E',
          500: '#34C759',
          600: '#28A745',
          700: '#1F8A38',
          800: '#186E2D',
          900: '#125423',
          950: '#083415'
        },
        amber: {
          50: '#FFF8EE',
          100: '#FFEFD6',
          200: '#FFDFAD',
          300: '#FFCB7A',
          400: '#FFB547',
          500: '#FF9500',
          600: '#E07F00',
          700: '#B86700',
          800: '#8F5000',
          900: '#6B3C00',
          950: '#402400'
        },
        rose: {
          50: '#FFF3F2',
          100: '#FFE5E3',
          200: '#FFC9C6',
          300: '#FFA29D',
          400: '#FF6F68',
          500: '#FF3B30',
          600: '#E02E24',
          700: '#B8241C',
          800: '#8F1C16',
          900: '#6B1510',
          950: '#400C09'
        },
        purple: {
          50: '#FBF4FE',
          100: '#F6E8FD',
          200: '#EDD0FB',
          300: '#DFAEF7',
          400: '#CE84F0',
          500: '#AF52DE',
          600: '#9638C4',
          700: '#7A2CA0',
          800: '#5F227D',
          900: '#471A5E',
          950: '#2A0F38'
        },
        app: {
          bg: '#0B1220',
          surface: '#111A2B',
          surfaceAlt: '#17233A',
          border: '#23324D',
          borderHover: '#33476B',
          primary: '#007AFF',
          primaryHover: '#0062CC',
          primaryLight: 'rgba(0, 122, 255, 0.12)',
          success: '#34C759',
          successLight: 'rgba(52, 199, 89, 0.12)',
          text: '#FFFFFF',
          textMuted: '#E2E8F0',
          textDim: '#94A3B8'
        }
      },
      fontFamily: {
        cairo: ['Cairo', '-apple-system', 'BlinkMacSystemFont', 'SF Pro Text', 'Segoe UI', 'Tahoma', 'sans-serif']
      },
      boxShadow: {
        'glow-teal': '0 6px 18px -6px rgba(0, 122, 255, 0.45)',
        'glow-teal-lg': '0 12px 30px -10px rgba(0, 122, 255, 0.50)',
        'card-dark': '0 10px 30px -5px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(35, 50, 77, 0.6)'
      }
    },
  },
  plugins: [animate],
}
