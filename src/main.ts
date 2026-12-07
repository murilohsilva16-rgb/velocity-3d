import 'bootstrap/dist/css/bootstrap.min.css';
import 'bootstrap-icons/font/bootstrap-icons.css';
import 'bootstrap/dist/js/bootstrap.bundle.min.js';
import './style.css';
import { GameEngine } from './game/GameEngine';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
if (canvas) {
  new GameEngine(canvas);
}
