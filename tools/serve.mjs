/* Static dev server for the repo root. Run: node tools/serve.mjs  (PORT=8099) */
import { serve } from './harness.mjs';
const port = Number(process.env.PORT || 8099);
await serve(port);
console.log(`Emberwild on http://127.0.0.1:${port}/`);
