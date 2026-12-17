import type { RequestHandler } from 'express';
import type Database from 'better-sqlite3';
import { borrowBook } from '../services/loans.service.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function createLoanController(database: Database.Database): RequestHandler {
  return (request, response, next) => {
    const body: unknown = request.body;
    if (!isRecord(body)) {
      response.status(400).json({ error: 'Request body must include bookId and memberId.' });
      return;
    }

    const allowedFields = new Set(['bookId', 'memberId']);
    if (Object.keys(body).some((field) => !allowedFields.has(field))) {
      response.status(400).json({ error: 'Only bookId and memberId are allowed.' });
      return;
    }

    const bookId = body['bookId'];
    const memberId = body['memberId'];
    if (!isPositiveSafeInteger(bookId) || !isPositiveSafeInteger(memberId)) {
      response.status(400).json({ error: 'bookId and memberId must be positive integers.' });
      return;
    }

    try {
      const result = borrowBook(database, bookId, memberId);
      if (!result.success) {
        response.status(result.status).json({ error: result.error });
        return;
      }

      response.status(201).json(result.loan);
    } catch (error) {
      next(error);
    }
  };
}
