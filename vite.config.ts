import { defineConfig, Plugin } from 'vite';

/** The redirect in index.html is only for hosts serving the raw source file; drop it from builds. */
function stripDevRedirect(): Plugin {
  return {
    name: 'strip-dev-redirect',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(/<!--dev-redirect-->[\s\S]*?<!--\/dev-redirect-->/, '');
    },
  };
}

export default defineConfig({
  // relative asset paths so the build works from any sub-path (static hosts, artifact pages)
  base: './',
  plugins: [stripDevRedirect()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
  worker: { format: 'es' },
});
