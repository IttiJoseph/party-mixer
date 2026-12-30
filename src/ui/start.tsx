import { render } from 'preact';
import { App } from '../app';
import { Home } from './Home';
import './main.css';

const app = new App();
render(<Home app={app} />, document.querySelector('#app')!);
app.start().catch((error: unknown) => {
  console.error(error);
  app.say("Couldn't bring back what was saved.");
});
