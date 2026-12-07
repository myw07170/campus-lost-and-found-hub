import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { createApp } from './app.js'
import { openDatabase, reseed } from './db.js'

const production = process.env.NODE_ENV === 'production'
const port = Number(process.env.PORT ?? 3000)
const root = fileURLToPath(new URL('..', import.meta.url))
const db = openDatabase()

if (process.argv.includes('--reseed')) {
  reseed(db)
  console.log('Database restored to the starter data.')
  process.exit(0)
}

const app = createApp({ db, secureCookies: production })

if (production) {
  const dist = fileURLToPath(new URL('../dist', import.meta.url))
  if (!existsSync(dist)) throw new Error('Run `npm run build` before starting in production.')
  app.use(express.static(dist, { index: 'index.html', maxAge: '1h' }))
} else {
  // One process in development: Vite serves the React app with hot reload, Express serves /api.
  const { createServer } = await import('vite')
  const vite = await createServer({ root, server: { middlewareMode: true }, appType: 'spa' })
  app.use(vite.middlewares)
}

app.listen(port, () => {
  console.log(`Campus Lost & Found running at http://localhost:${port}`)
})
