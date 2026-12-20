import { reactRouter } from '@react-router/dev/vite'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import devtoolsJson from 'vite-plugin-devtools-json'
import { plugin as markdown, Mode } from 'vite-plugin-markdown'

// Extra hostnames the dev server answers to, comma-separated (e.g. a Tailscale
// machine name, to open the dev site from a phone). Vite rejects unknown Host
// headers by default. Leave unset for normal local development.
const devAllowedHosts = process.env.DEV_ALLOWED_HOSTS?.split(',')
  .map((host) => host.trim())
  .filter(Boolean)

// The HMR websocket's port (Vite's default is 24678). Set it to run a second
// dev server beside the first, from a git worktree.
const devHmrPort = process.env.DEV_HMR_PORT
  ? Number.parseInt(process.env.DEV_HMR_PORT)
  : undefined

export default defineConfig(({ isSsrBuild }) => ({
  server: {
    ...(devAllowedHosts?.length ? { allowedHosts: devAllowedHosts } : {}),
    ...(devHmrPort ? { hmr: { port: devHmrPort } } : {})
  },
  build: {
    rolldownOptions: isSsrBuild
      ? { input: './server/app.ts' }
      : {
          output: {
            manualChunks(id) {
              if (id.includes('@radix-ui/')) return 'vendor-radix'
              if (
                id.includes('react-markdown') ||
                id.includes('/remark-') ||
                id.includes('/rehype-') ||
                id.includes('/micromark') ||
                id.includes('/unified') ||
                id.includes('/mdast-') ||
                id.includes('/hast-') ||
                id.includes('/unist-')
              )
                return 'vendor-markdown'
            }
          }
        }
  },
  plugins: [
    tailwindcss(),
    reactRouter(),
    devtoolsJson(),
    markdown({ mode: [Mode.MARKDOWN] })
  ],
  ssr: {
    noExternal: [
      'posthog-js',
      '@tiptap/react',
      '@tiptap/starter-kit',
      '@tiptap/extensions',
      '@tiptap/extension-bubble-menu',
      '@tiptap/pm',
      '@tiptap/core',
      'tiptap-markdown'
    ]
  },
  resolve: {
    tsconfigPaths: true,
    alias: {
      // Ensure we use the correct React Router v7 packages
      'react-router-dom': 'react-router'
    }
  }
}))
