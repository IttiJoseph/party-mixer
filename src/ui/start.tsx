import { render } from 'preact';
import { App } from '../app';
import { Home } from './Home';
import './main.css';

const app = new App();
render(<Home app={app} />, document.querySelector('#app')!);
void app.start();
