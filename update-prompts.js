import fs from 'fs';
import db from './server/db.js';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const masterPrompt = fs.readFileSync(path.join(__dirname, '..', 'SEGUNDO ENTREGABLE PROYECTO IA - THE TURING ARENA', 'PROMPT_IA_Maestra.txt'), 'utf8');
const playerPrompt = fs.readFileSync(path.join(__dirname, '..', 'SEGUNDO ENTREGABLE PROYECTO IA - THE TURING ARENA', 'PROMPT_IA_Jugadora.txt'), 'utf8');

const updateConfig = db.prepare('UPDATE config SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = ?');
updateConfig.run(masterPrompt, 'prompt_master');
updateConfig.run(playerPrompt, 'prompt_player');

console.log('Prompts actualizados correctamente en la base de datos.');
