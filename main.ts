// Sandbox entrypoint: copy the bind receipt to /output. Nothing else
// written here is scored. The output directory itself is never removed.
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
const src = existsSync('/bot/PREDICTED.json') ? '/bot/PREDICTED.json' : 'PREDICTED.json';
mkdirSync('/output', { recursive: true });
copyFileSync(src, '/output/PREDICTED.json');
console.log('copied PREDICTED.json to /output/PREDICTED.json');
