import { Router } from 'express';
import type Database from 'better-sqlite3';
import { createLoanController } from '../controllers/loans.controller.js';

export function createLoansRouter(database: Database.Database): Router {
  const router = Router();

  router.post('/', createLoanController(database));

  return router;
}
