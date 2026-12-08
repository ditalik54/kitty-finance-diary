/* Cat sounds for the memes, synthesised on the device with Web Audio: no audio files, nothing downloaded.
   Played as loud as a web page can (full gain, pushed through a compressor). The phone's own volume
   buttons still set the ceiling: a web page cannot change the system volume.
   The sounds never interrupt the person's music: the page asks iOS for an "ambient" audio session
   (mixes with other apps, like a game's sound effects), and the audio engine sleeps between sounds,
   so the site never shows up as "Now Playing". */

export type SoundKind = 'salary' | 'debt' | 'repay'

const KEY = 'kitty-meme-sound'
export const soundEnabled = () => localStorage.getItem(KEY) !== 'off'
export const setSoundEnabled = (on: boolean) => localStorage.setItem(KEY, on ? 'on' : 'off')

let ctx: AudioContext | null = null
let out: AudioNode | null = null

function audio(): AudioContext | null {
  if (ctx) return ctx
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AC) return null
  quietSession()
  ctx = new AC()
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -18
  comp.knee.value = 6
  comp.ratio.value = 8
  comp.attack.value = 0.002
  comp.release.value = 0.15
  const boost = ctx.createGain()
  boost.gain.value = 1.8
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -1
  limiter.ratio.value = 20
  limiter.attack.value = 0.001
  comp.connect(boost).connect(limiter).connect(ctx.destination)
  out = comp
  return ctx
}

/** iOS 16.4+: mix with other apps' audio instead of pausing it. */
function quietSession() {
  const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession
  if (session) try { session.type = 'ambient' } catch { /* older iOS */ }
  try {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = null
      navigator.mediaSession.playbackState = 'none'
    }
  } catch { /* not supported */ }
}

let sleepTimer: ReturnType<typeof setTimeout> | null = null
/** Puts the audio engine to sleep a moment after the last sound, so nothing keeps the audio session. */
function sleepSoon(ms = 3500) {
  if (sleepTimer) clearTimeout(sleepTimer)
  sleepTimer = setTimeout(() => { if (ctx && ctx.state === 'running') void ctx.suspend() }, ms)
}

/** iOS only lets sound start inside a tap. Nothing is created when the app opens: the engine wakes
    on a tap (only if meme sounds are on) and goes back to sleep a few seconds later. */
export function primeAudioOnFirstTouch() {
  quietSession()
  const wake = () => {
    if (!soundEnabled()) return
    const c = audio()
    if (c && c.state !== 'running') void c.resume()
    sleepSoon()
  }
  for (const ev of ['pointerdown', 'keydown'] as const) window.addEventListener(ev, wake, { passive: true })
}

/** One "meow": a buzzy voice whose pitch and vowel sweep m-e-o-w. */
function meow(c: AudioContext, at: number, { dur = 0.6, base = 520, peak = 820, end = 430, vol = 1 } = {}) {
  const o = c.createOscillator()
  o.type = 'sawtooth'
  o.frequency.setValueAtTime(base, at)
  o.frequency.exponentialRampToValueAtTime(peak, at + dur * 0.35)
  o.frequency.exponentialRampToValueAtTime(end, at + dur)
  // Vibrato makes it sound alive.
  const lfo = c.createOscillator()
  const lfoGain = c.createGain()
  lfo.frequency.value = 7
  lfoGain.gain.value = 12
  lfo.connect(lfoGain).connect(o.frequency)
  // Two formant filters sweep from a closed "m" through "e" to "ow".
  const f1 = c.createBiquadFilter()
  f1.type = 'bandpass'
  f1.Q.value = 6
  f1.frequency.setValueAtTime(700, at)
  f1.frequency.exponentialRampToValueAtTime(1900, at + dur * 0.3)
  f1.frequency.exponentialRampToValueAtTime(800, at + dur)
  const f2 = c.createBiquadFilter()
  f2.type = 'bandpass'
  f2.Q.value = 4
  f2.frequency.setValueAtTime(1400, at)
  f2.frequency.exponentialRampToValueAtTime(3000, at + dur * 0.3)
  f2.frequency.exponentialRampToValueAtTime(1100, at + dur)
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(vol, at + 0.06)
  g.gain.setValueAtTime(vol, at + dur * 0.7)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  o.connect(f1).connect(g)
  o.connect(f2).connect(g)
  g.connect(out!)
  o.start(at)
  lfo.start(at)
  o.stop(at + dur + 0.05)
  lfo.stop(at + dur + 0.05)
}

/** Coin "ka-ching". */
function coin(c: AudioContext, at: number) {
  ;[1976, 2637].forEach((hz, i) => {
    const o = c.createOscillator()
    o.type = 'square'
    o.frequency.value = hz
    const g = c.createGain()
    const t = at + i * 0.08
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.005)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35)
    o.connect(g).connect(out!)
    o.start(t)
    o.stop(t + 0.4)
  })
}

/** A contented purr: low rumble pulsing about 25 times a second. */
function purr(c: AudioContext, at: number, dur = 1.1) {
  const len = Math.floor(c.sampleRate * dur)
  const buf = c.createBuffer(1, len, c.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
  const src = c.createBufferSource()
  src.buffer = buf
  const lp = c.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 320
  const am = c.createGain()
  am.gain.value = 0
  const lfo = c.createOscillator()
  lfo.frequency.value = 26
  const depth = c.createGain()
  depth.gain.value = 0.9
  lfo.connect(depth).connect(am.gain)
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(1.4, at + 0.15)
  g.gain.setValueAtTime(1.4, at + dur - 0.25)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  src.connect(lp).connect(am).connect(g).connect(out!)
  src.start(at)
  lfo.start(at)
  src.stop(at + dur)
  lfo.stop(at + dur)
}

export function playMemeSound(kind: SoundKind) {
  if (!soundEnabled()) return
  const c = audio()
  if (!c) return
  if (c.state !== 'running') void c.resume()
  sleepSoon(3500)
  const t = c.currentTime + 0.03
  if (kind === 'salary') {
    // Happy double meow and a coin.
    meow(c, t, { dur: 0.28, base: 650, peak: 1000, end: 700 })
    meow(c, t + 0.32, { dur: 0.45, base: 700, peak: 1150, end: 600 })
    coin(c, t + 0.8)
  } else if (c && kind === 'debt') {
    // Long, dramatic, falling "meeeooow".
    meow(c, t, { dur: 1.3, base: 620, peak: 760, end: 260 })
  } else {
    // Relief: a short "mrrp" and a purr.
    meow(c, t, { dur: 0.22, base: 420, peak: 560, end: 480, vol: 0.8 })
    purr(c, t + 0.25)
  }
}
