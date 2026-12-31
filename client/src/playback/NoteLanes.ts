import type { Line } from "../api/types";
import { foldOctave } from "./timeline";

export const PLAYER_COLORS = ["#ff7a1a", "#5fd3e6", "#ff6fa5", "#b6e04c"];
const MAX_PLAYERS = PLAYER_COLORS.length;
/** Semitones visible at least, so that a monotone line is not drawn as a huge step. */
const MIN_RANGE = 12;
const MARGIN_MS = 250;

interface SungPoint {
  positionMs: number;
  midi: number;
  onPitch: boolean;
}

export interface LaneState {
  positionMs: number;
  lineIndex: number;
  line: Line | null;
  /** Players drawn; in turns mode only the one who sings. */
  players: number[];
}

/** Draws the notes of the current line and what each player sings, one lane per player. */
export class NoteLanes {
  private trails: SungPoint[][] = Array.from({ length: MAX_PLAYERS }, () => []);
  private trailLine = -1;

  constructor(private readonly canvas: HTMLCanvasElement) {}

  addSung(player: number, point: SungPoint): void {
    this.trails[player]?.push(point);
  }

  draw({ positionMs, lineIndex, line, players }: LaneState): void {
    const context = this.canvas.getContext("2d");
    if (!context) return;
    const ratio = window.devicePixelRatio || 1;
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(width * ratio)) this.canvas.width = width * ratio;
    if (this.canvas.height !== Math.round(height * ratio)) this.canvas.height = height * ratio;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);

    if (lineIndex !== this.trailLine) {
      this.trailLine = lineIndex;
      for (const trail of this.trails) trail.length = 0;
    }
    if (!line || line.notes.length === 0) return;
    const laneHeight = height / players.length;
    players.forEach((player, row) => {
      context.save();
      context.translate(0, row * laneHeight);
      this.drawLane(context, line, player, positionMs, width, laneHeight);
      context.restore();
    });
  }

  private drawLane(
    context: CanvasRenderingContext2D,
    line: Line,
    player: number,
    positionMs: number,
    width: number,
    height: number,
  ): void {
    const pitches = line.notes.map((note) => note.midi);
    const low = Math.min(...pitches);
    const high = Math.max(...pitches);
    const center = (low + high) / 2;
    const range = Math.max(MIN_RANGE, high - low + 4);
    const from = line.startMs - MARGIN_MS;
    const span = line.endMs - line.startMs + 2 * MARGIN_MS;
    const x = (ms: number) => ((ms - from) / span) * width;
    const thickness = Math.min(18, Math.max(6, (height / range) * 1.5));
    const y = (midi: number) => height / 2 - ((midi - center) / range) * (height - thickness * 2);
    const color = PLAYER_COLORS[player % MAX_PLAYERS] ?? "#fff";

    context.lineCap = "round";
    context.lineWidth = thickness;
    context.strokeStyle = "rgba(244, 241, 230, 0.34)";
    for (const note of line.notes) {
      stroke(context, x(note.startMs), x(note.endMs), y(note.midi), thickness);
    }

    context.strokeStyle = color;
    context.fillStyle = color;
    for (const point of this.trails[player] ?? []) {
      const target = line.notes.find(
        (note) => point.positionMs >= note.startMs && point.positionMs < note.endMs,
      );
      // Hits fill the note itself; misses are drawn where they were sung.
      const midi =
        point.onPitch && target ? target.midi : foldOctave(point.midi, target?.midi ?? center);
      const size = point.onPitch ? thickness * 0.8 : thickness * 0.35;
      context.globalAlpha = point.onPitch ? 1 : 0.65;
      context.beginPath();
      context.arc(x(point.positionMs), y(midi), size / 2, 0, 2 * Math.PI);
      context.fill();
    }
    context.globalAlpha = 1;

    if (positionMs >= from && positionMs <= from + span) {
      context.fillStyle = "rgba(244, 241, 230, 0.8)";
      context.fillRect(x(positionMs) - 1, 0, 2, height);
    }
  }
}

function stroke(
  context: CanvasRenderingContext2D,
  from: number,
  to: number,
  y: number,
  thickness: number,
): void {
  const radius = thickness / 2;
  context.beginPath();
  context.moveTo(Math.min(from + radius, to), y);
  context.lineTo(Math.max(to - radius, from + 1), y);
  context.stroke();
}
