import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const root = path.dirname(fileURLToPath(import.meta.url))

function copyVisionWasm(): void {
  const srcDir = path.join(root, 'node_modules/@mediapipe/tasks-vision/wasm')
  const destDir = path.join(root, 'public/mediapipe/wasm')
  if (!existsSync(srcDir)) return
  mkdirSync(destDir, { recursive: true })
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.startsWith('vision_wasm')) continue
    cpSync(path.join(srcDir, entry.name), path.join(destDir, entry.name))
  }
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'copy-mediapipe-wasm',
      buildStart() {
        copyVisionWasm()
      },
      configureServer() {
        copyVisionWasm()
      },
    },
  ],
})
