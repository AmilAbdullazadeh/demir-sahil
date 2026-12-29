import './style.css';
import { Game } from './core/Game';

const root = document.getElementById('app');
if (!root) {
  throw new Error('Root #app container not found.');
}

const game = new Game(root);
game.init().catch((err) => {
  console.error('Failed to initialize DEMIR SAHIL:', err);
});

window.addEventListener('beforeunload', () => {
  game.dispose();
});
