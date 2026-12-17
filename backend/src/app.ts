import express, { type ErrorRequestHandler } from 'express';
import type Database from 'better-sqlite3';
import { createBooksRouter } from './routes/books.routes.js';

export function createApp(database: Database.Database) {
  const app = express();

  app.get('/api/health', (_request, response) => {
    response.json({ status: 'ok' });
  });

  app.use('/api/books', createBooksRouter(database));
  app.use('/api', (_request, response) => {
    response.status(404).json({ error: 'Not found' });
  });

  const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
    console.error('Request failed:', error);
    response.status(500).json({ error: 'Internal server error' });
  };

  app.use(errorHandler);
  return app;
}
