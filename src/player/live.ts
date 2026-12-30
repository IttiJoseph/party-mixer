/** Playing out loud: the speakers, pause, and what keeps the computer from falling asleep. */
import type { Sounds } from '../media/media';
import { RATE } from '../media/resample';
import type { Row } from '../night/night';
import { Player, type Host } from './player';

const TICK_MS = 200;

export class Live {
  /** Undefined until something is played, because the browser wants a click first. */
  player?: Player;
  /** Whether it should be playing. */
  isOn = false;
  private ctx?: AudioContext;
  private lock?: WakeLockSentinel;

  constructor(
    private readonly sounds: Sounds,
    private readonly host: Host,
    private readonly onTick: () => void,
  ) {
    setInterval(() => this.tick(), TICK_MS);
    document.addEventListener('visibilitychange', () => void this.stayAwake());
    window.addEventListener('beforeunload', (event) => {
      if (this.isOn) event.preventDefault();
    });
  }

  /** False if the song can't be played. */
  async start(row: Row, from?: number): Promise<boolean> {
    this.isOn = true;
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'playback' });
      // Two songs at once can add up to more than the speakers take.
      const limiter = new DynamicsCompressorNode(this.ctx, { threshold: -3, knee: 0, ratio: 20, attack: 0.003, release: 0.25 });
      limiter.connect(this.ctx.destination);
      this.player = new Player(this.ctx, limiter, this.sounds, this.host);
    }
    await this.ctx.resume();
    void this.stayAwake();
    const started = await this.player!.start(row, from);
    if (!started) this.isOn = false;
    return started;
  }

  pause(): void {
    this.isOn = false;
    void this.ctx?.suspend();
    void this.stayAwake();
    this.host.changed();
  }

  resume(): void {
    this.isOn = true;
    void this.ctx?.resume();
    void this.stayAwake();
    this.host.changed();
  }

  private tick(): void {
    if (!this.player?.on || !this.isOn) return;
    // Another program or a sleeping computer may have stopped the sound.
    if (this.ctx!.state !== 'running') void this.ctx!.resume();
    this.player.tick();
    if (!this.player.on) {
      this.isOn = false;
      void this.stayAwake();
    }
    this.onTick();
  }

  private async stayAwake(): Promise<void> {
    if (!this.isOn) {
      await this.lock?.release();
      this.lock = undefined;
    } else if (document.visibilityState === 'visible' && (!this.lock || this.lock.released)) {
      // Not every computer allows it, and the music plays either way.
      this.lock = await navigator.wakeLock?.request('screen').catch(() => undefined);
    }
  }
}
