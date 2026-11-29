/* ธีมสีแบรนด์ W PAT สำหรับ Tailwind CDN — โหลดต่อจาก <script src="https://cdn.tailwindcss.com"> ทุกหน้า */
tailwind.config = {
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: '#0B234A', 50: '#EEF3FA', 700: '#12356B', 900: '#071833' },
        gold: { DEFAULT: '#EAB338', 50: '#FDF6E3', 600: '#D49B1D' },
        ink: '#1E293B'
      },
      fontFamily: {
        display: ['Prompt', 'Sarabun', 'sans-serif'],
        sans: ['Sarabun', 'Noto Sans Thai', 'system-ui', 'sans-serif']
      }
    }
  }
};
