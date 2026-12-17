import type { RequestHandler } from 'express';
import type Database from 'better-sqlite3';
import { getBooks } from '../services/books.service.js';

const maximumSearchLength = 100;

export function getBooksController(database: Database.Database): RequestHandler {
  return (request, response) => {
    const hasUnexpectedParameter = Object.keys(request.query).some(
      (parameter) => parameter !== 'search'
    );

    if (hasUnexpectedParameter) {
      response.status(400).json({ error: 'Only the search query parameter is supported.' });
      return;
    }

    const rawSearch = request.query['search'];
    if (rawSearch !== undefined && typeof rawSearch !== 'string') {
      response.status(400).json({ error: 'The search query parameter must be a single string.' });
      return;
    }

    const search = rawSearch?.trim();
    if (search !== undefined && search.length > maximumSearchLength) {
      response.status(400).json({ error: 'The search query parameter must be 100 characters or fewer.' });
      return;
    }

    response.json(getBooks(database, search || undefined));
  };
}
