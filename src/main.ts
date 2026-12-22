import './styles/hud.css';
import { startAthleteDebug } from './athlete/AthleteDebug';
import { Game } from './game/Game';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud') as HTMLElement;
const screensRoot = document.getElementById('screens') as HTMLElement;

const params = new URLSearchParams(window.location.search);
if (params.get('debug') === 'athlete') {
  void startAthleteDebug(canvas);
} else {
  new Game(canvas, hudRoot, screensRoot);
}
