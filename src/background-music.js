const tracks = [
  new URL('./assets/audio/music/regret.mp3', import.meta.url).href,
  new URL('./assets/audio/music/gymnopedie-1.mp3', import.meta.url).href,
  new URL('./assets/audio/music/a-new-start.wav', import.meta.url).href,
  new URL('./assets/audio/music/gymnopedie-3.mp3', import.meta.url).href,
  new URL('./assets/audio/music/cursed-light.mp3', import.meta.url).href,
];

const delay = (min, max) => (min + Math.random() * (max - min)) * 1000;

export class BackgroundMusic {
  constructor(document) {
    this.document = document;
    this.audio = document.createElement('audio');
    this.audio.preload = 'none';
    this.volume = 0;
    this.audio.addEventListener('ended', () => {
      if (this.audio.ended) this.finish();
    });
    this.audio.addEventListener('error', () => this.finish(true));
    document.addEventListener('visibilitychange', () => this.sync());
  }

  unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    this.sync();
  }

  setScene(scene) {
    if (this.scene === scene) return;
    this.stopTimer();
    this.playing = false;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.scene = scene;
    this.remaining = scene === 'title' ? 0 : delay(30,90);
    this.sync();
  }

  setVolume(volume) {
    this.volume = volume;
    this.audio.volume = volume;
    this.sync();
  }

  get enabled() {
    return this.scene && this.unlocked && this.volume > 0 && !this.document.hidden;
  }

  stopTimer() {
    if (this.timer === undefined) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.remaining = Math.max(0,this.deadline - performance.now());
  }

  sync() {
    if (!this.enabled) {
      this.stopTimer();
      this.audio.pause();
      return;
    }
    if (this.playing) {
      if (this.audio.paused) this.playTrack();
    } else if (this.timer === undefined) {
      if (!this.remaining) this.startTrack();
      else {
        this.deadline = performance.now() + this.remaining;
        this.timer = setTimeout(() => {
          this.timer = undefined;
          this.remaining = 0;
          if (this.enabled) this.startTrack();
        }, this.remaining);
      }
    }
  }

  startTrack() {
    const list = this.scene === 'title' ? [tracks[4],tracks[1],tracks[2]] : tracks;
    const choices = list.filter(track => track !== this.last);
    const next = choices[Math.floor(Math.random() * choices.length)];
    this.last = next;
    this.playing = true;
    this.audio.src = next;
    this.playTrack();
  }

  playTrack() {
    const source = this.audio.src;
    this.audio.play().catch(error => {
      if (this.audio.src !== source || !this.playing || error.name === 'AbortError') return;
      if (error.name === 'NotAllowedError') this.unlocked = false;
      else this.finish(true);
    });
  }

  finish(failed = false) {
    if (!this.playing) return;
    this.playing = false;
    this.remaining = failed ? delay(20,40) : this.scene === 'title' ? delay(1,30) : delay(600,1200);
    this.sync();
  }
}
