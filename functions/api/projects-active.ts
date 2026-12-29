import { createJsonResponse, createErrorResponse, handleOptions } from '../../src/runtime';
import { requireAuth } from '../_lib/authGuard';

// Proyek aktif di D1. Isi proyek disimpan JSON utuh supaya bentuknya sama
// persis dengan Firestore. Proyek selesai/minuta tetap arsip di Firestore.

async function ensureTable(db: any) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS active_projects (
    id TEXT PRIMARY KEY,
    status TEXT,
    updated_at TEXT,
    data TEXT NOT NULL
  )`).run();
}

export const onRequestGet = async (context: any) => {
  const { env } = context;
  if (!env.DB) return createErrorResponse('D1 binding belum dikonfigurasi.', 500);
  try {
    await ensureTable(env.DB);
    const rows = await env.DB.prepare(
      'SELECT data FROM active_projects ORDER BY updated_at DESC LIMIT 100'
    ).all();
    const projects = (rows.results || []).map((r: any) => {
      try { return JSON.parse(r.data); } catch { return null; }
    }).filter(Boolean);
    return createJsonResponse({ projects });
  } catch (e: any) {
    return createErrorResponse(e.message || 'Gagal membaca proyek aktif.', 500);
  }
};

export const onRequestPost = async (context: any) => {
  const { request, env } = context;
  if (!env.DB) return createErrorResponse('D1 binding belum dikonfigurasi.', 500);
  const auth = await requireAuth(request, env);
  if (auth instanceof Response) return auth;
  try {
    const body = await request.json();
    const project = body?.project;
    const id = project?.projectId || project?.id;
    if (!id) return createErrorResponse('projectId wajib ada.', 400);
    await ensureTable(env.DB);
    const status = String(project.status || '').toLowerCase();
    const category = String(project.statusCategory || '').toLowerCase();
    const archived = project.isArchived || status === 'selesai' || status === 'completed'
      || category === 'completed' || status === 'minuta' || category === 'minuta';
    if (archived) {
      await env.DB.prepare('DELETE FROM active_projects WHERE id = ?').bind(id).run();
      return createJsonResponse({ ok: true, archived: true });
    }
    // Tulis hanya bila data berubah, hemat kuota tulis D1.
    const dataJson = JSON.stringify(project);
    const existing = await env.DB.prepare('SELECT data FROM active_projects WHERE id = ?').bind(id).first();
    if (existing && existing.data === dataJson) {
      return createJsonResponse({ ok: true, unchanged: true });
    }
    await env.DB.prepare(
      `INSERT INTO active_projects (id, status, updated_at, data) VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at, data = excluded.data`
    ).bind(id, project.status || '', new Date().toISOString(), dataJson).run();
    return createJsonResponse({ ok: true });
  } catch (e: any) {
    return createErrorResponse(e.message || 'Gagal menyimpan proyek aktif.', 500);
  }
};

export const onRequestOptions = async () => handleOptions();
