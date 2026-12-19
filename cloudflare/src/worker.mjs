import { httpServerHandler } from 'cloudflare:node';
import { env as workerEnv } from 'cloudflare:workers';
import boot from './boot.cjs';

// O banco D1 vem do binding "DB" configurado no wrangler.toml
boot.dbm.setResolver(() => boot.dbm.fromD1(workerEnv.DB));
const handler = httpServerHandler({ port: 3000 });

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // Arquivos estáticos (css, js, fontes, imagens) vêm da pasta public/ via Workers Assets
    if (url.pathname.startsWith('/static/')) {
      const assetUrl = new URL(url);
      assetUrl.pathname = url.pathname.slice('/static'.length);
      const res = await env.ASSETS.fetch(new Request(assetUrl, request));
      const out = new Response(res.body, res);
      out.headers.set('cache-control', 'public, max-age=604800');
      return out;
    }
    return handler.fetch(request, env, ctx);
  },
};
