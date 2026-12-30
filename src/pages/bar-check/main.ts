/**
 * A listening check of the bar finder, for songs that nobody has marked. Only the development
 * server serves it: it isn't part of the published site.
 */
import { SURE, reasonAt } from '../../analysis/points';
import { barLength, barTime } from '../../audio/tempo';
import { readSong, type Song } from '../../song';

const BARS = 8;

interface Question {
  song: Song;
  from: number;
  /** How late the beeps come in each version, in beats. The app's own answer is 0. */
  late: [number, number];
}

const find = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const context = new AudioContext();
const questions: Question[] = [];
const report: string[] = [];
let at = 0;
let playing: AudioScheduledSourceNode[] = [];

function stop(): void {
  for (const source of playing) source.stop();
  playing = [];
}

async function play({ song, from, late }: Question, version: 0 | 1): Promise<void> {
  stop();
  await context.resume();
  const { grid, buffer, gain } = song;
  const bar = barLength(grid);
  const beat = bar / 4;
  // Starts a beat early in both versions, so that where the sound starts gives nothing away.
  const start = Math.max(0, barTime(grid, from) - beat);
  const now = context.currentTime + 0.1;
  const source = new AudioBufferSourceNode(context, { buffer });
  source.connect(new GainNode(context, { gain: gain * 0.6 })).connect(context.destination);
  source.start(now, start, (BARS + 1) * bar);
  playing.push(source);
  for (let i = 0; i < BARS; i++) {
    const when = now + barTime(grid, from + i) + late[version] * beat - start;
    const beep = new OscillatorNode(context, { frequency: 1500 });
    const volume = new GainNode(context, { gain: 0.5 });
    volume.gain.setValueAtTime(0.5, when);
    volume.gain.exponentialRampToValueAtTime(0.001, when + 0.09);
    beep.connect(volume).connect(context.destination);
    beep.start(when);
    beep.stop(when + 0.1);
    playing.push(beep);
  }
}

/** Where to listen: a sure bar with sure bars after it, as near to two fifths of the way through as there is. */
function spot(song: Song): number | undefined {
  const middle = 0.4 * song.sure.length;
  return song.sure
    .map((_, i) => i + 1)
    .filter((bar) => song.sure.slice(bar - 1, bar - 1 + BARS).filter((chance) => chance >= SURE).length >= BARS / 2)
    .filter((bar) => reasonAt(song, bar) !== 'unsure')
    .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
}

function show(): void {
  const question = questions[at];
  find('#question').hidden = !question;
  if (question) {
    find('#title').textContent = `Song ${at + 1} of ${questions.length}: ${question.song.file}`;
    return;
  }
  find('#results').hidden = false;
  find('#report').textContent = report.join('\n');
}

find<HTMLInputElement>('#files').addEventListener('change', async (event) => {
  const files = [...(event.target as HTMLInputElement).files!];
  stop();
  questions.length = report.length = at = 0;
  find('#question').hidden = find('#results').hidden = true;
  for (const [i, file] of files.entries()) {
    find('#state').textContent = `Reading ${i + 1} of ${files.length}…`;
    try {
      const song = await readSong(context, file, file.name);
      const from = spot(song);
      if (from === undefined) {
        report.push(`${file.name}: the app wasn't sure, so it didn't answer`);
        continue;
      }
      const wrong = 1 + Math.floor(Math.random() * 3);
      questions.push({ song, from, late: Math.random() < 0.5 ? [0, wrong] : [wrong, 0] });
    } catch {
      report.push(`${file.name}: couldn't be read`);
    }
  }
  find('#state').textContent = `${questions.length} of ${files.length} songs have an answer to check.`;
  show();
});

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-play]')) {
  button.addEventListener('click', () => void play(questions[at], Number(button.dataset.play) as 0 | 1));
}
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-answer]')) {
  button.addEventListener('click', () => {
    const { song, late } = questions[at];
    const { answer } = button.dataset;
    const right = late[0] === 0 ? 'A' : 'B';
    const verdict = answer === right ? 'app right' : answer === 'A' || answer === 'B' ? 'app WRONG' : answer;
    report.push(`${song.file}: ${verdict} (${Math.round(song.grid.bpm)} BPM, other version ${late[0] || late[1]} beats late)`);
    stop();
    at++;
    show();
  });
}
find('#stop').addEventListener('click', stop);
