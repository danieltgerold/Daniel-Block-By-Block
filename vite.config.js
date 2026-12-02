import { defineConfig, loadEnv } from 'vite';
import { Readable } from 'node:stream';
import { COMPANION_ENDPOINT, handleCompanion } from './server/companion-api.js';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'GROQ_');
  const bindings = { GROQ_API_KEY:process.env.GROQ_API_KEY || env.GROQ_API_KEY };
  const configure = server => {
    server.middlewares.use((req, res, next) => {
      if (req.url?.split('?')[0] !== COMPANION_ENDPOINT) return next();
      const abort = new AbortController();
      res.once('close', () => abort.abort());
      const protocol = req.socket.encrypted ? 'https:' : 'http:';
      const request = new Request(protocol + '//' + req.headers.host + req.url,{
        method:req.method, headers:req.headers, signal:abort.signal,
        ...(!['GET','HEAD'].includes(req.method) && { body:Readable.toWeb(req),duplex:'half' }),
      });
      handleCompanion(request,bindings).then(async response => {
        if (res.destroyed) return;
        res.writeHead(response.status,Object.fromEntries(response.headers));
        res.end(await response.text());
      }).catch(next);
    });
  };
  return { plugins:[{ name:'templecraft-companion-api', configureServer:configure, configurePreviewServer:configure }] };
});
