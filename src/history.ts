import { Difficulty } from './bot';

export interface MatchRecord {
  id: string;
  timestamp: number;
  difficulty: Difficulty;
  playerScore: number;
  botScore: number;
  won: boolean;
  accuracy: number;
  headshotPct: number;
  shotsFired: number;
  shotsHit: number;
  headshots: number;
  durationSec: number;
}

const STORAGE_KEY = 'aim_arena_match_history_v1';
const MAX_RECORDS = 50;

export function loadMatchHistory(): MatchRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMatchRecord(record: MatchRecord): MatchRecord[] {
  const history = loadMatchHistory();
  history.push(record);
  if (history.length > MAX_RECORDS) {
    history.splice(0, history.length - MAX_RECORDS);
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
  } catch {
    // Ignore storage quota errors
  }
  return history;
}

export function clearMatchHistory(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function renderProgressGraph(svgEl: SVGSVGElement, history: MatchRecord[]): void {
  const width = 700;
  const height = 210;
  const padLeft = 40;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);

  if (history.length === 0) {
    svgEl.innerHTML = `
      <rect x="0" y="0" width="${width}" height="${height}" fill="transparent" />
      <text x="${width / 2}" y="${height / 2}" text-anchor="middle" fill="#66758c" font-size="14" font-family="Outfit, sans-serif" font-weight="600">
        Complete a session to unlock your progress graph
      </text>
    `;
    return;
  }

  const recent = history.slice(-20);
  const count = recent.length;

  let html = '';

  for (const pct of [0, 25, 50, 75, 100]) {
    const y = padTop + plotH - (pct / 100) * plotH;
    html += `<line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="#d7dde7" stroke-width="1" />`;
    html += `<text x="${padLeft - 8}" y="${y + 4}" text-anchor="end" fill="#66758c" font-size="11" font-family="Outfit, sans-serif" font-weight="600">${pct}%</text>`;
  }

  const getX = (idx: number) =>
    count === 1 ? padLeft + plotW / 2 : padLeft + (idx / (count - 1)) * plotW;
  const getY = (val: number) => padTop + plotH - (Math.max(0, Math.min(100, val)) / 100) * plotH;

  const accPoints = recent.map((m, i) => `${getX(i).toFixed(1)},${getY(m.accuracy).toFixed(1)}`);
  const hsPoints = recent.map((m, i) => `${getX(i).toFixed(1)},${getY(m.headshotPct).toFixed(1)}`);

  if (count > 1) {
    const firstX = getX(0).toFixed(1);
    const lastX = getX(count - 1).toFixed(1);
    const baseY = (padTop + plotH).toFixed(1);
    html += `<polygon points="${firstX},${baseY} ${accPoints.join(' ')} ${lastX},${baseY}" fill="rgba(31, 143, 255, 0.12)" />`;
    html += `<polyline fill="none" stroke="#1f8fff" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${accPoints.join(' ')}" />`;
    html += `<polyline fill="none" stroke="#ff6a00" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${hsPoints.join(' ')}" />`;
  }

  recent.forEach((m, i) => {
    const x = getX(i);
    const yAcc = getY(m.accuracy);
    const yHs = getY(m.headshotPct);
    const matchNum = history.length - recent.length + i + 1;

    html += `<circle cx="${x}" cy="${yAcc}" r="4" fill="#1f8fff" stroke="#ffffff" stroke-width="1.5"><title>Match #${matchNum}: ${m.accuracy}% Accuracy</title></circle>`;
    html += `<circle cx="${x}" cy="${yHs}" r="4" fill="#ff6a00" stroke="#ffffff" stroke-width="1.5"><title>Match #${matchNum}: ${m.headshotPct}% Headshot</title></circle>`;

    if (count <= 10 || i === 0 || i === count - 1 || i % Math.ceil(count / 6) === 0) {
      html += `<text x="${x}" y="${height - 8}" text-anchor="middle" fill="#66758c" font-size="11" font-family="Outfit, sans-serif" font-weight="600">#${matchNum}</text>`;
    }
  });

  svgEl.innerHTML = html;
}
