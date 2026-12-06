import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { defineConfig, loadEnv } from 'vite'
import tsconfig from './tsconfig.json'

// Convert paths from tsconfig.json
function getAlias() {
  const paths = tsconfig.compilerOptions.paths as Record<string, string[]>
  const alias: Record<string, string> = {}
  for (const pathKey in paths) {
    const target = paths[pathKey][0]
    const key = pathKey.replace('/*', '')
    const value = target.replace('/*', '').replace('./', '').replace('../', '')

    // Handle relative paths
    if (target.startsWith('../')) {
      alias[key] = path.resolve(__dirname, target.replace('/*', ''))
    } else {
      alias[key] = path.resolve(__dirname, value)
    }
  }
  return alias
}

// Tunnel host for mobile device testing via Cloudflare tunnel (see afonsocrg/dev/mobile_debugging.md).
// Set TUNNEL_HOST in apps/dashboard/.env. Leave unset for normal local development.
const tunnelHost = process.env.TUNNEL_HOST

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Extra hostnames to serve on the network, comma-separated (e.g. a Tailscale
  // machine name, to open the dashboard from a phone). Setting it also makes the
  // dev server listen on all interfaces. Leave unset for normal local development.
  const devAllowedHosts = (loadEnv(mode, __dirname, '').DEV_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean)

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'markdown-loader',
        transform(code, id) {
          if (id.endsWith('.md')) {
            return {
              code: `export default ${JSON.stringify(code)}`,
              map: null
            }
          }
        }
      }
    ],
    server: {
      port: 5174,
      ...(devAllowedHosts.length ? { host: true } : {}),
      ...(tunnelHost || devAllowedHosts.length
        ? {
            allowedHosts: [
              ...(tunnelHost ? [tunnelHost] : []),
              ...devAllowedHosts
            ],
            // Proxies /api-proxy/* to the local API so dashboard and API share the same origin,
            // avoiding iOS ITP blocking cross-origin auth cookies. Pair with
            // VITE_API_BASE_URL=/api-proxy.
            proxy: {
              '/api-proxy': {
                target: 'http://localhost:3001',
                rewrite: (path) => path.replace(/^\/api-proxy/, ''),
                changeOrigin: true,
                // The API scopes the refresh cookie to Path=/auth/refresh. Behind the proxy
                // the browser calls /api-proxy/auth/refresh, so rewrite the path or the
                // refresh token is never sent and the session dies with the access token.
                cookiePathRewrite: {
                  '/auth/refresh': '/api-proxy/auth/refresh'
                }
              }
            }
          }
        : {})
    },
    optimizeDeps: {
      exclude: ['lucide-react']
    },
    build: {
      chunkSizeWarningLimit: 1000,
      minify: 'terser',
      terserOptions: {
        compress: {
          drop_console: true,
          drop_debugger: true
        }
      }
    },
    resolve: {
      alias: getAlias()
    }
  }
})
