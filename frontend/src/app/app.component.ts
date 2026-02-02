import { CommonModule } from '@angular/common';
import { Component, computed, effect, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

type Player = { id: string; name: string };
type Chore = { id: string; title: string; points: number; done: boolean; doneBy?: string; doneAt?: number };

type SprintState = {
  version: 1;
  name: string;
  durationSec: number;
  players: Player[];
  chores: Chore[];
};

type RunState = {
  startedAt: number;
  endsAt: number;
  isFinished: boolean;
};

type Summary = {
  finishedAt: number;
  durationSec: number;
  choresDone: number;
  totalChores: number;
  pointsByPlayer: Record<string, number>;
  timeline: Array<{ choreTitle: string; playerName: string; points: number; at: number }>;
};

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent {
  // ----- v1: local sprint + scoreboard + shareable link -----
  readonly appVersion = '1.0.0';
  readonly confettiPieces = Array.from({ length: 60 }, (_, i) => i);

  readonly sprint = signal<SprintState>({
    version: 1,
    name: '10-Minute Chore Sprint',
    durationSec: 10 * 60,
    players: [
      { id: crypto.randomUUID(), name: 'You' },
      { id: crypto.randomUUID(), name: 'Roommate' }
    ],
    chores: [
      { id: crypto.randomUUID(), title: 'Dishes', points: 2, done: false },
      { id: crypto.randomUUID(), title: 'Trash', points: 1, done: false },
      { id: crypto.randomUUID(), title: 'Wipe counters', points: 2, done: false },
      { id: crypto.randomUUID(), title: 'Vacuum hotspot', points: 3, done: false }
    ]
  });

  readonly run = signal<RunState | null>(null);
  readonly now = signal(Date.now());
  private tickHandle: any = null;

  readonly ui = signal({
    newPlayerName: '',
    newChoreTitle: '',
    newChorePoints: 2,
    pendingAssignChoreId: null as string | null,
    showConfetti: false,
    toast: '' as string
  });

  readonly secondsLeft = computed(() => {
    const r = this.run();
    if (!r) return this.sprint().durationSec;
    const msLeft = r.endsAt - this.now();
    return Math.max(0, Math.ceil(msLeft / 1000));
  });

  readonly isActive = computed(() => {
    const r = this.run();
    return !!r && !r.isFinished && this.secondsLeft() > 0;
  });

  readonly isFinished = computed(() => {
    const r = this.run();
    if (!r) return false;
    return r.isFinished || this.secondsLeft() === 0;
  });

  readonly pointsByPlayer = computed(() => {
    const s = this.sprint();
    const points: Record<string, number> = {};
    for (const p of s.players) points[p.id] = 0;
    for (const c of s.chores) {
      if (!c.done || !c.doneBy) continue;
      points[c.doneBy] = (points[c.doneBy] ?? 0) + c.points;
    }
    return points;
  });

  readonly totalPoints = computed(() => Object.values(this.pointsByPlayer()).reduce((a, b) => a + b, 0));

  readonly summary = computed<Summary | null>(() => {
    if (!this.isFinished()) return null;
    const s = this.sprint();
    const points = this.pointsByPlayer();
    const done = s.chores.filter(c => c.done);
    const timeline = done
      .filter(c => c.doneBy && c.doneAt)
      .sort((a, b) => (a.doneAt ?? 0) - (b.doneAt ?? 0))
      .map(c => ({
        choreTitle: c.title,
        playerName: s.players.find(p => p.id === c.doneBy)!.name,
        points: c.points,
        at: c.doneAt!
      }));

    return {
      finishedAt: Date.now(),
      durationSec: s.durationSec,
      choresDone: done.length,
      totalChores: s.chores.length,
      pointsByPlayer: points,
      timeline
    };
  });

  constructor() {
    this.tryLoadFromShareLink();
    this.tryLoadFromLocal();

    effect(() => {
      // persist sprint configuration + progress locally
      const s = this.sprint();
      localStorage.setItem('choresprint:sprint', JSON.stringify(s));
    });

    effect(() => {
      // persist run state
      const r = this.run();
      localStorage.setItem('choresprint:run', r ? JSON.stringify(r) : '');

      // timer tick
      if (r && !r.isFinished) this.ensureTicking();
    });

    effect(() => {
      if (!this.isFinished()) return;
      const r = this.run();
      if (r && !r.isFinished) this.run.set({ ...r, isFinished: true });
      this.ensureTicking(false);

      // one-time celebration
      if (!this.ui().showConfetti) {
        this.partyPop();
        this.bumpWeeklyStats();
      }
    });
  }

  playerName(playerId?: string) {
    if (!playerId) return '';
    return this.sprint().players.find(p => p.id === playerId)?.name ?? '';
  }

  // ----- Setup actions -----
  setSprintName(name: string) {
    this.sprint.set({ ...this.sprint(), name });
  }

  setDurationSec(sec: number) {
    this.sprint.set({ ...this.sprint(), durationSec: sec });
  }

  setUi<K extends keyof ReturnType<typeof this.ui>>(key: K, value: ReturnType<typeof this.ui>[K]) {
    this.ui.set({ ...this.ui(), [key]: value } as any);
  }

  addPlayer() {
    const name = this.ui().newPlayerName.trim();
    if (!name) return;
    const s = this.sprint();
    this.sprint.set({ ...s, players: [...s.players, { id: crypto.randomUUID(), name }] });
    this.ui.set({ ...this.ui(), newPlayerName: '' });
  }

  removePlayer(id: string) {
    const s = this.sprint();
    if (s.players.length <= 1) return;
    const players = s.players.filter(p => p.id !== id);
    const chores = s.chores.map(c => (c.doneBy === id ? { ...c, doneBy: players[0]?.id } : c));
    this.sprint.set({ ...s, players, chores });
  }

  addChore() {
    const title = this.ui().newChoreTitle.trim();
    if (!title) return;
    const points = Math.max(1, Math.min(5, Number(this.ui().newChorePoints) || 1));
    const s = this.sprint();
    this.sprint.set({
      ...s,
      chores: [...s.chores, { id: crypto.randomUUID(), title, points, done: false }]
    });
    this.ui.set({ ...this.ui(), newChoreTitle: '', newChorePoints: 2 });
  }

  quickAddPack(kind: 'kitchen' | 'reset' | 'speed') {
    if (kind === 'reset') {
      const s = this.sprint();
      this.sprint.set({
        ...s,
        chores: s.chores.map(c => ({ ...c, done: false, doneBy: undefined, doneAt: undefined }))
      });
      this.run.set(null);
      this.ui.set({ ...this.ui(), showConfetti: false });
      return;
    }

    const packs: Record<string, Array<{ title: string; points: number }>> = {
      kitchen: [
        { title: 'Dishes', points: 2 },
        { title: 'Wipe counters', points: 2 },
        { title: 'Take out trash', points: 1 },
        { title: 'Sweep floor', points: 3 }
      ],
      speed: [
        { title: 'Make beds', points: 2 },
        { title: 'Laundry pile', points: 2 },
        { title: 'Clear table', points: 1 },
        { title: 'Put shoes away', points: 1 }
      ]
    };

    const s = this.sprint();
    const existing = new Set(s.chores.map(c => c.title.toLowerCase()));
    const toAdd = (packs[kind] ?? []).filter(x => !existing.has(x.title.toLowerCase()));
    this.sprint.set({
      ...s,
      chores: [...s.chores, ...toAdd.map(x => ({ id: crypto.randomUUID(), title: x.title, points: x.points, done: false }))]
    });
  }

  // ----- Run actions -----
  startSprint() {
    const s = this.sprint();
    const startedAt = Date.now();
    this.run.set({ startedAt, endsAt: startedAt + s.durationSec * 1000, isFinished: false });
    this.ui.set({ ...this.ui(), showConfetti: false });
    this.ensureTicking();
  }

  finishSprint() {
    const r = this.run();
    if (!r) return;
    this.run.set({ ...r, isFinished: true });
  }

  toggleDone(choreId: string) {
    const s = this.sprint();
    const target = s.chores.find(c => c.id === choreId);
    if (!target) return;

    if (!target.done) {
      // assignment step (fun > friction)
      this.ui.set({ ...this.ui(), pendingAssignChoreId: choreId });
      this.boop();
      return;
    }

    // undo
    const chores = s.chores.map(c => (c.id === choreId ? { ...c, done: false, doneBy: undefined, doneAt: undefined } : c));
    this.sprint.set({ ...s, chores });
  }

  assignDone(playerId: string) {
    const choreId = this.ui().pendingAssignChoreId;
    if (!choreId) return;

    const s = this.sprint();
    const chores = s.chores.map(c =>
      c.id === choreId ? { ...c, done: true, doneBy: playerId, doneAt: Date.now() } : c
    );
    this.sprint.set({ ...s, chores });
    this.ui.set({ ...this.ui(), pendingAssignChoreId: null });

    this.coin();

    // auto-finish if all done
    if (chores.every(c => c.done)) this.finishSprint();
  }

  cancelAssign() {
    this.ui.set({ ...this.ui(), pendingAssignChoreId: null });
  }

  // ----- Share (no backend) -----
  async shareSprintLink(mode: 'pack' | 'summary') {
    const s = this.sprint();
    const payload = {
      t: mode,
      v: 1,
      sprint: {
        name: s.name,
        durationSec: s.durationSec,
        players: s.players,
        chores: s.chores
      }
    };

    const encoded = this.base64UrlEncode(JSON.stringify(payload));
    const url = new URL(window.location.href);
    url.searchParams.set('s', encoded);

    const text = mode === 'summary'
      ? `We just ran a ChoreSprint: ${s.name} — ${this.totalPoints()} pts!`
      : `Join my ChoreSprint: ${s.name} — ready to race?`;

    try {
      // @ts-ignore
      if (navigator.share) {
        // @ts-ignore
        await navigator.share({ title: 'ChoreSprint', text, url: url.toString() });
        return;
      }
    } catch {
      // fall through to clipboard
    }

    await navigator.clipboard.writeText(url.toString());
    this.toast('Link copied. Drop it in your roommate group chat.');
  }

  // ----- Persistence -----
  private tryLoadFromLocal() {
    try {
      const sRaw = localStorage.getItem('choresprint:sprint');
      const rRaw = localStorage.getItem('choresprint:run');

      if (sRaw) {
        const parsed = JSON.parse(sRaw) as SprintState;
        if (parsed?.version === 1) this.sprint.set(parsed);
      }

      if (rRaw) {
        const parsed = JSON.parse(rRaw) as RunState;
        if (parsed?.startedAt && parsed?.endsAt) this.run.set(parsed);
      }
    } catch {
      // ignore
    }
  }

  private tryLoadFromShareLink() {
    const url = new URL(window.location.href);
    const sParam = url.searchParams.get('s');
    if (!sParam) return;

    try {
      const json = this.base64UrlDecode(sParam);
      const payload = JSON.parse(json) as any;
      if (!payload?.sprint) return;

      const shared = payload.sprint as SprintState;
      // normalize: ensure IDs exist
      const players = (shared.players ?? []).map((p: any) => ({ id: p.id || crypto.randomUUID(), name: String(p.name || 'Player') }));
      const chores = (shared.chores ?? []).map((c: any) => ({
        id: c.id || crypto.randomUUID(),
        title: String(c.title || 'Chore'),
        points: Number(c.points || 1),
        done: !!c.done,
        doneBy: c.doneBy,
        doneAt: c.doneAt
      }));

      this.sprint.set({
        version: 1,
        name: String(shared.name || 'Shared Sprint'),
        durationSec: Number(shared.durationSec || 600),
        players: players.length ? players : [{ id: crypto.randomUUID(), name: 'You' }],
        chores: chores.length ? chores : [{ id: crypto.randomUUID(), title: 'Quick tidy', points: 1, done: false }]
      });

      this.run.set(null);
      this.ui.set({ ...this.ui(), showConfetti: false });

      // clean URL (keep it pretty)
      url.searchParams.delete('s');
      window.history.replaceState({}, '', url.toString());

      this.toast('Loaded shared sprint pack. Smash Start when ready.');
    } catch {
      // ignore
    }
  }

  // ----- Weekly stats (v2-ish) -----
  weekly = computed(() => {
    const weekKey = this.isoWeekKey(new Date());
    try {
      const raw = localStorage.getItem(`choresprint:week:${weekKey}`);
      if (!raw) return { weekKey, points: 0, chores: 0, sprints: 0 };
      return { weekKey, ...JSON.parse(raw) };
    } catch {
      return { weekKey, points: 0, chores: 0, sprints: 0 };
    }
  });

  private bumpWeeklyStats() {
    const sum = this.summary();
    if (!sum) return;
    const weekKey = this.isoWeekKey(new Date());

    const current = this.weekly();
    const next = {
      points: (current.points ?? 0) + this.totalPoints(),
      chores: (current.chores ?? 0) + sum.choresDone,
      sprints: (current.sprints ?? 0) + 1
    };
    localStorage.setItem(`choresprint:week:${weekKey}`, JSON.stringify(next));
  }

  // ----- Tiny UX helpers -----
  private ensureTicking(on = true) {
    if (!on) {
      if (this.tickHandle) clearInterval(this.tickHandle);
      this.tickHandle = null;
      return;
    }

    if (this.tickHandle) return;
    this.tickHandle = setInterval(() => this.now.set(Date.now()), 250);
  }

  toast(msg: string) {
    this.ui.set({ ...this.ui(), toast: msg });
    setTimeout(() => {
      if (this.ui().toast === msg) this.ui.set({ ...this.ui(), toast: '' });
    }, 2500);
  }

  private partyPop() {
    this.ui.set({ ...this.ui(), showConfetti: true });
    this.fanfare();
    setTimeout(() => this.ui.set({ ...this.ui(), showConfetti: false }), 2200);
  }

  private base64UrlEncode(text: string) {
    const b64 = btoa(unescape(encodeURIComponent(text)));
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  private base64UrlDecode(text: string) {
    const padded = text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=');
    return decodeURIComponent(escape(atob(padded)));
  }

  private isoWeekKey(d: Date) {
    // https://en.wikipedia.org/wiki/ISO_week_date
    const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  }

  // ----- “Arcade” sounds (no deps) -----
  private playTone(freq: number, ms: number, type: OscillatorType = 'square') {
    try {
      const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioCtx();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.value = freq;
      g.gain.value = 0.06;
      o.connect(g);
      g.connect(ctx.destination);
      o.start();
      setTimeout(() => {
        o.stop();
        ctx.close();
      }, ms);
    } catch {
      // ignore
    }
  }

  private boop() { this.playTone(220, 70, 'square'); }
  private coin() { this.playTone(660, 80, 'triangle'); setTimeout(() => this.playTone(880, 70, 'triangle'), 60); }
  private fanfare() {
    const seq = [523, 659, 784, 1046];
    seq.forEach((f, i) => setTimeout(() => this.playTone(f, 90, 'triangle'), i * 90));
  }
}

