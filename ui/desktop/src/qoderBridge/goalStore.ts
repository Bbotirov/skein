import fs from 'node:fs';
import path from 'node:path';
import {
  applyTurnToGoal,
  createGoal,
  parseGoalsFile,
  serializeGoals,
  updateGoal,
  validateGoalInput,
  type GoalInput,
  type TaskGoal,
} from '../shared/goal';
import { writeUtf8NoBom } from './providerConfig';

/** `<dataDir>/goals.json`: one goal per task, kept across restarts. */
export class GoalStore {
  private readonly file: string;
  private goals: Record<string, TaskGoal>;

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'goals.json');
    this.goals = fs.existsSync(this.file) ? parseGoalsFile(fs.readFileSync(this.file, 'utf8')) : {};
  }

  public get(sessionId: string): TaskGoal | null {
    return this.goals[sessionId] ?? null;
  }

  public set(sessionId: string, input: GoalInput): TaskGoal {
    const valid = validateGoalInput(input);
    if (!valid.ok) throw new Error(valid.error);
    const prev = this.goals[sessionId];
    const goal = prev ? updateGoal(prev, valid.value) : createGoal(sessionId, valid.value);
    this.goals[sessionId] = goal;
    this.save();
    return goal;
  }

  public clear(sessionId: string): boolean {
    if (!this.goals[sessionId]) return false;
    delete this.goals[sessionId];
    this.save();
    return true;
  }

  public recordTurn(sessionId: string, usage: { inputTokens: number; outputTokens: number }): { goal: TaskGoal; reachedNow: boolean } | null {
    const prev = this.goals[sessionId];
    if (!prev) return null;
    const res = applyTurnToGoal(prev, usage);
    this.goals[sessionId] = res.goal;
    this.save();
    return res;
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    writeUtf8NoBom(this.file, serializeGoals(this.goals));
  }
}
