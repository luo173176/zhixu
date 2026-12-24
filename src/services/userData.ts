import { db } from '../db/database';
import type { ModuleId } from '../types';

export async function isFavorited(moduleId: ModuleId, itemKey: string): Promise<boolean> {
  return Boolean(await db.favorites.get(`${moduleId}:${itemKey}`));
}

export async function toggleFavorite(moduleId: ModuleId, itemKey: string, title: string, subtitle: string, payload: any): Promise<boolean> {
  const id = `${moduleId}:${itemKey}`;
  const existing = await db.favorites.get(id);
  if (existing) {
    await db.favorites.delete(id);
    return false;
  }
  await db.favorites.add({ id, moduleId, itemKey, title, subtitle, payload, createdAt: new Date().toISOString() });
  return true;
}

export async function removeFavorite(id: string): Promise<void> {
  await db.favorites.delete(id);
}

export async function addWrongQuestion(params: {
  moduleId: ModuleId;
  itemKey: string;
  title: string;
  question: string;
  userAnswer: string;
  correctAnswer: string;
  analysis: string;
  payload: any;
}): Promise<void> {
  const id = `${params.moduleId}:${params.itemKey}`;
  const prev = await db.wrongQuestions.get(id);
  await db.wrongQuestions.put({
    id,
    ...params,
    wrongCount: (prev?.wrongCount || 0) + 1,
    lastWrongAt: new Date().toISOString(),
    mastered: false,
  });
}

export async function toggleWrongMastered(id: string, mastered: boolean): Promise<void> {
  await db.wrongQuestions.update(id, { mastered });
}

export async function deleteWrongQuestion(id: string): Promise<void> {
  await db.wrongQuestions.delete(id);
}

export async function recordStudy(moduleId: ModuleId, type: string, refId: string, summary: string, detail?: string, durationSec?: number) {
  await db.studyRecords.add({
    moduleId,
    type,
    refId,
    summary,
    detail,
    durationSec,
    createdAt: new Date().toISOString(),
  });
}
