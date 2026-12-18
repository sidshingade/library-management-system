import { Router } from 'express';
import type Database from 'better-sqlite3';
import {
  createLoanController,
  createLibrarianReturnController,
  createReturnRequestController,
  getActiveLoansController,
  getMemberLoanHistoryController,
  getMemberLoansController,
  getPendingReturnRequestsController
} from '../controllers/loans.controller.js';

export function createLoansRouter(database: Database.Database): Router {
  const router = Router();

  router.get('/my', (_request, response) => {
    response.status(400).json({ error: 'userId path parameter is required.' });
  });
  router.get('/my/:userId', getMemberLoansController(database));
  router.get('/history/:userId', getMemberLoanHistoryController(database));
  router.get('/active', getActiveLoansController(database));
  router.get('/return-requests', getPendingReturnRequestsController(database));
  router.post('/:loanId/request-return', createReturnRequestController(database));
  router.post('/:loanId/return-by-librarian', createLibrarianReturnController(database));
  router.post('/', createLoanController(database));

  return router;
}
