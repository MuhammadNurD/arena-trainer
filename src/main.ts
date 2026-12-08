import './style.css';
import { ArenaGame } from './game';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
new ArenaGame(canvas);
