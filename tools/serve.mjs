/* Static dev server for the repo root. Run: node tools/serve.mjs  (PORT=8099, HOST=0.0.0.0) */
import { serve } from './static-server.mjs';
const port = Number(process.env.PORT || 8099);
await serve(port);
console.log(`Emberwild on http://${process.env.HOST || '127.0.0.1'}:${port}/`);
