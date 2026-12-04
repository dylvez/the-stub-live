import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

// Local development only. In production the site's /api/* addresses go to this app's Cloud
// Functions, which hold the keys. Here, the dev server adds them itself, read from .env.local on
// this machine. They never reach the browser: only names the app's code reads as
// import.meta.env.VITE_* are built into the site, and these are not read there any more.
const env = loadEnv(process.env.NODE_ENV === 'production' ? 'production' : 'development', process.cwd(), '')
const setlistfmKey = env.SETLISTFM_API_KEY || env.VITE_SETLISTFM_API_KEY || ''

// Custom middleware to proxy setlist.fm with correct Accept header
function setlistFmProxy(): Plugin {
  return {
    name: 'setlistfm-proxy',
    configureServer(server) {
      server.middlewares.use('/api/setlistfm', async (req, res) => {
        const targetUrl = 'https://api.setlist.fm' + req.url;
        try {
          const headers: Record<string, string> = {
            'Accept': 'application/json',
          };
          if (setlistfmKey) headers['x-api-key'] = setlistfmKey;
          const response = await fetch(targetUrl, { headers });
          res.writeHead(response.status, {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
          });
          const body = await response.text();
          res.end(body);
        } catch {
          res.writeHead(502);
          res.end(JSON.stringify({ error: 'Proxy failed' }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), setlistFmProxy()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
