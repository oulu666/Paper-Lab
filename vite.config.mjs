import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({base:'./',plugins:[react()],build:{target:'chrome128',chunkSizeWarningLimit:1000,rollupOptions:{output:{manualChunks:{math:['katex'],pdf:['pdfjs-dist'],editor:['@codemirror/state','@codemirror/view','@codemirror/commands','@codemirror/search','@codemirror/language','@codemirror/legacy-modes/mode/stex']}}}}})
