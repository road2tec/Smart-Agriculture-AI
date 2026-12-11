import { z } from 'zod';
import { getMode } from '../services/settings.js';

export const listQuery = z.object({
  source: z.enum(['real', 'simulation']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(25),
});

/** Records are always scoped to one source so simulation and real data never mix. */
export async function scope(query, dateField) {
  const filter = { source: query.source ?? (await getMode()) };
  if (query.from || query.to) {
    filter[dateField] = { ...(query.from && { $gte: query.from }), ...(query.to && { $lte: query.to }) };
  }
  return filter;
}

export async function paginate(Model, filter, sort, { page, limit }) {
  const [items, total] = await Promise.all([
    Model.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    Model.countDocuments(filter),
  ]);
  return { items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)), source: filter.source };
}

export function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`; // spreadsheet formula injection
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function sendCsv(res, filename, header, cursor, toRow) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.write(`﻿${header.join(',')}\r\n`);
  for await (const document of cursor) {
    if (res.destroyed) break;
    if (!res.write(`${toRow(document).map(csvCell).join(',')}\r\n`)) {
      await new Promise((resolve) => { res.once('drain', resolve); res.once('close', resolve); });
    }
  }
  res.end();
}
