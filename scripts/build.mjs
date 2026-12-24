// Depois do `vite build`: dev.html vira index.html. Com --publicar, copia o jogo pronto para a raiz.
import { cpSync, existsSync, renameSync, rmSync } from 'node:fs';

if (existsSync('dist/dev.html')) renameSync('dist/dev.html', 'dist/index.html');
if (process.argv.includes('--publicar')) {
  rmSync('jogo', { recursive: true, force: true });
  cpSync('dist/jogo', 'jogo', { recursive: true });
  cpSync('dist/index.html', 'index.html');
}
