import '@fontsource/share-tech-mono';
import './styles/style.css';

import { applyQueryParams } from './settings.ts';
import { Game } from './Game.ts';

applyQueryParams();

const game = new Game();

const start = () => game.load();
if (document.readyState === 'complete') start();
else window.addEventListener('load', start);
