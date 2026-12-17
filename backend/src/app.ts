import express, { type ErrorRequestHandler } from 'express';
import type Database from 'better-sqlite3';
import { createBooksRouter } from './routes/books.routes.js';
import { createLoansRouter } from './routes/loans.routes.js';

export function createApp(database: Database.Database) {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_request, response) => {
    response.json({ status: 'ok' });
  });

  app.use('/api/books', createBooksRouter(database));
  app.use('/api/loans', createLoansRouter(database));
  app.use('/api', (_request, response) => {
    response.status(404).json({ error: 'Not found' });
  });

  const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
    if (
      typeof error === 'object' &&
      error !== null &&
      'status' in error &&
      error.status === 400
    ) {
      response.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }

    console.error('Request failed:', error);
    response.status(500).json({ error: 'Internal server error' });
  };

  app.use(errorHandler);
  return app;
}
