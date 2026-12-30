import { cpSync, existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const root = path.dirname(fileURLToPath(import.meta.url))

const WASM_FILES = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_module_internal.js',
  'vision_wasm_module_internal.wasm',
] as const

function copyVisionWasm(): void {
  const srcDir = path.join(root, 'node_modules/@mediapipe/tasks-vision/wasm')
  const destDir = path.join(root, 'public/mediapipe/wasm')
  if (!existsSync(srcDir)) return
  mkdirSync(destDir, { recursive: true })
  for (const name of WASM_FILES) {
    const from = path.join(srcDir, name)
    if (existsSync(from)) cpSync(from, path.join(destDir, name))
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
