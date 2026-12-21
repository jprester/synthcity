import { AudioLoader, Audio } from 'three';
import type { AudioListener } from 'three';
import type { PlayerController } from './PlayerController.ts';

interface Track {
  path: string;
  audio: Audio | null; // while it is the current track
}

// Music playlist: shuffled, ] skips, P pauses.
class Radio {
  audioListener: AudioListener;
  controller: PlayerController;
  volume = 0.5;
  audioLoader = new AudioLoader();
  trackIndex = 0;
  paused = false;
  failures = 0; // tracks in a row that did not load
  tracks: Track[];

  constructor(params: { audioListener: AudioListener; controller: PlayerController }) {
    this.audioListener = params.audioListener;
    this.controller = params.controller;

    this.tracks = [
      {
        path: 'assets/music/cybertruck-mood-maze-main-version-15624-02-20.mp3',
        audio: null,
      },
      {
        path: 'assets/music/enchanted-luminescence-pecan-pie-main-version-26358-02-51.mp3',
        audio: null,
      },
      {
        path: 'assets/music/golden-hour-vens-adams-main-version-27949-02-32.mp3',
        audio: null,
      },
      {
        path: 'assets/music/hyperdrive-d0d-main-version-28328-02-37.mp3',
        audio: null,
      },
      {
        path: 'assets/music/interstellar-vens-adams-main-version-27940-02-27.mp3',
        audio: null,
      },
      {
        path: 'assets/music/jetlag-mountaineer-main-version-20406-02-17.mp3',
        audio: null,
      },
      {
        path: 'assets/music/lost-dream-tatami-main-version-26162-02-40.mp3',
        audio: null,
      },
      {
        path: 'assets/music/messier-prigida-main-version-28473-03-00.mp3',
        audio: null,
      },
      {
        path: 'assets/music/outgoing-era-bosnow-main-version-02-42-14264.mp3',
        audio: null,
      },
      {
        path: 'assets/music/polarity-prigida-main-version-25317-02-47.mp3',
        audio: null,
      },
      {
        path: 'assets/music/star-champion-prigida-main-version-28474-02-28.mp3',
        audio: null,
      },
      {
        path: 'assets/music/sunset-horizon-tecnosine-main-version-03-19-13879.mp3',
        audio: null,
      },
      {
        path: 'assets/music/volt-fass-main-version-28511-02-26.mp3',
        audio: null,
      },
      {
        path: 'assets/music/we-fly-kaleidoscope-main-version-22558-02-32.mp3',
        audio: null,
      },
      {
        path: 'assets/music/1980-miracle-noise-cake-main-version-16821-02-26.mp3',
        audio: null,
      },
      {
        path: 'assets/music/continual-prigida-main-version-25319-02-39.mp3',
        audio: null,
      },
    ];

    this.shuffle();

    this.play();
  }

  update(): void {
    // skip song
    if (this.controller.key_pressed_right_bracket) {
      this.playNext();
    }

    // pause (also while the track is still loading)
    if (this.controller.key_pressed_p) {
      this.paused = !this.paused;
      const audio = this.tracks[this.trackIndex].audio;
      if (audio?.buffer) {
        if (this.paused) audio.pause();
        else audio.play();
      }
    }
  }

  play(): void {
    const track = this.tracks[this.trackIndex];
    const audio = (track.audio = new Audio(this.audioListener));
    this.audioLoader.load(
      track.path,
      (buffer) => {
        if (track.audio !== audio) return; // skipped while loading
        this.failures = 0;
        audio.setBuffer(buffer);
        audio.setVolume(this.volume);
        audio.onEnded = () => this.playNext();
        if (!this.paused) audio.play();
      },
      undefined,
      () => {
        // try the next track, unless none of them load
        if (track.audio === audio && ++this.failures < this.tracks.length) this.playNext();
      },
    );
  }

  playNext(): void {
    // Let go of the finished track: decoded, each takes some 50 MB.
    const track = this.tracks[this.trackIndex];
    if (track.audio?.buffer) track.audio.stop();
    track.audio?.gain.disconnect();
    track.audio = null;
    this.paused = false;

    this.trackIndex++;
    if (this.trackIndex == this.tracks.length) {
      this.shuffle();
      this.trackIndex = 0;
    }

    this.play();
  }

  shuffle(): void {
    let currentIndex = this.tracks.length,
      randomIndex;
    while (currentIndex > 0) {
      randomIndex = Math.floor(Math.random() * currentIndex);
      currentIndex--;
      [this.tracks[currentIndex], this.tracks[randomIndex]] = [
        this.tracks[randomIndex],
        this.tracks[currentIndex],
      ];
    }
  }
}

export { Radio };
