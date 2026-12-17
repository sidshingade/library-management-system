import { Router } from 'express';
import type Database from 'better-sqlite3';
import { getBooksController } from '../controllers/books.controller.js';

export function createBooksRouter(database: Database.Database): Router {
  const router = Router();

  router.get('/', getBooksController(database));

  return router;
}
