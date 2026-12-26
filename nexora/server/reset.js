import fs from 'node:fs';
import { config } from './config.js';
if (!config.demo) throw new Error('Reset is disabled outside demo mode');
fs.rmSync(config.dataDir, { recursive: true, force: true });
console.log('Demo data deleted. It will be recreated on next start.');
