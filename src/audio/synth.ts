/** Original Web Audio synthesis: no external samples or copyrighted music. */
export class RaceAudio {
    private ctx: AudioContext | null = null;
    private master: GainNode | null = null;
    private engine: OscillatorNode | null = null;
    private engineGain: GainNode | null = null;
    private muted = false;
    private active = true;
    private started = false;
    private musicTimer: number | null = null;
    private beat = 0;
    async start() {
        if (this.started) return;
        const Ctx = window.AudioContext;
        if (!Ctx) return;
        this.ctx = new Ctx();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.22;
        this.master.connect(this.ctx.destination);
        this.engine = this.ctx.createOscillator();
        this.engine.type = "sawtooth";
        this.engine.frequency.value = 55;
        this.engineGain = this.ctx.createGain();
        this.engineGain.gain.value = 0.035;
        const filter = this.ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 420;
        this.engine.connect(filter);
        filter.connect(this.engineGain);
        this.engineGain.connect(this.master);
        this.engine.start();
        this.started = true;
        const notes = [
            110, 164.81, 220, 164.81, 130.81, 196, 261.63, 196, 98, 146.83, 196, 146.83, 123.47, 185, 246.94, 185,
        ];
        this.musicTimer = window.setInterval(() => {
            if (!this.active || !this.ctx || !this.master) return;
            const t = this.ctx.currentTime,
                n = this.ctx.createOscillator(),
                g = this.ctx.createGain(),
                filter = this.ctx.createBiquadFilter();
            n.type = "triangle";
            n.frequency.value = notes[this.beat++ % notes.length];
            filter.type = "lowpass";
            filter.frequency.value = 680;
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(0.018, t + 0.025);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
            n.connect(filter);
            filter.connect(g);
            g.connect(this.master!);
            n.start(t);
            n.stop(t + 0.34);
        }, 240);
    }
    update(speed: number, boost: number) {
        if (!this.active || !this.ctx || !this.engine || !this.engineGain) return;
        const now = this.ctx.currentTime;
        this.engine.frequency.setTargetAtTime(48 + speed * 1.25 + boost * 34, now, 0.08);
        this.engineGain.gain.setTargetAtTime(0.025 + speed * 0.0007 + boost * 0.035, now, 0.1);
    }
    oneShot(frequency: number, duration = 0.12, wave: OscillatorType = "square") {
        if (!this.active || !this.ctx || !this.master) return;
        const osc = this.ctx.createOscillator(),
            gain = this.ctx.createGain(),
            now = this.ctx.currentTime;
        osc.type = wave;
        osc.frequency.setValueAtTime(frequency, now);
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, frequency * 0.55), now + duration);
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
        osc.connect(gain);
        gain.connect(this.master);
        osc.start(now);
        osc.stop(now + duration);
    }
    setActive(active: boolean) {
        this.active = active;
        if (this.engineGain && this.ctx)
            this.engineGain.gain.setTargetAtTime(active ? 0.035 : 0.0001, this.ctx.currentTime, 0.08);
    }
    setMuted(muted: boolean) {
        this.muted = muted;
        if (this.master && this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.22, this.ctx.currentTime, 0.04);
    }
    dispose() {
        if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
        this.musicTimer = null;
        this.engine?.stop();
        void this.ctx?.close();
        this.ctx = null;
        this.started = false;
    }
}
