import { defineConfig } from 'vite'

// Relative asset paths, so the build works at a domain root (Netlify)
// and in a subfolder (GitHub Pages: /portfolio/).
export default defineConfig({ base: './' })
