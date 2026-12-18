import type { RequestHandler } from 'express';
import type Database from 'better-sqlite3';
import {
  borrowBook,
  getAllActiveLoans,
  getMemberLoanHistory,
  getPendingReturnRequests,
  getMemberActiveLoans,
  requestLoanReturn,
  confirmLoanReturn
} from '../services/loans.service.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function parsePositiveSafeInteger(value: unknown): number | undefined {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    return undefined;
  }

  const parsedValue = Number(value);
  return Number.isSafeInteger(parsedValue) && parsedValue > 0 ? parsedValue : undefined;
}

function getReturnActorId(body: unknown, field: 'memberId' | 'librarianId'): number | undefined {
  if (!isRecord(body) || Object.keys(body).length !== 1 || !(field in body)) {
    return undefined;
  }

  const actorId = body[field];
  return isPositiveSafeInteger(actorId) ? actorId : undefined;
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

export function getMemberLoansController(database: Database.Database): RequestHandler {
  return (request, response, next) => {
    const memberId = parsePositiveSafeInteger(request.params['userId']);
    if (memberId === undefined) {
      response.status(400).json({ error: 'userId must be a positive safe integer.' });
      return;
    }

    try {
      const result = getMemberActiveLoans(database, memberId);
      if (!result.success) {
        response.status(result.status).json({ error: result.error });
        return;
      }

      response.json(result.loans);
    } catch (error) {
      next(error);
    }
  };
}

export function getMemberLoanHistoryController(database: Database.Database): RequestHandler {
  return (request, response, next) => {
    const memberId = parsePositiveSafeInteger(request.params['userId']);
    if (memberId === undefined) {
      response.status(400).json({ error: 'userId must be a positive safe integer.' });
      return;
    }

    try {
      const result = getMemberLoanHistory(database, memberId);
      if (!result.success) {
        response.status(result.status).json({ error: result.error });
        return;
      }

      response.json(result.loans);
    } catch (error) {
      next(error);
    }
  };
}

export function getActiveLoansController(database: Database.Database): RequestHandler {
  return (request, response, next) => {
    const queryParameters = Object.keys(request.query);
    if (queryParameters.length !== 1 || queryParameters[0] !== 'librarianId') {
      response.status(400).json({ error: 'Provide exactly one librarianId query parameter.' });
      return;
    }

    const librarianId = parsePositiveSafeInteger(request.query['librarianId']);
    if (librarianId === undefined) {
      response.status(400).json({ error: 'librarianId must be a positive safe integer.' });
      return;
    }

    try {
      const result = getAllActiveLoans(database, librarianId);
      if (!result.success) {
        response.status(result.status).json({ error: result.error });
        return;
      }

      response.json(result.loans);
    } catch (error) {
      next(error);
    }
  };
}

export function createReturnRequestController(database: Database.Database): RequestHandler {
  return (request, response, next) => {
    const loanId = parsePositiveSafeInteger(request.params['loanId']);
    if (loanId === undefined) {
      response.status(400).json({ error: 'loanId must be a positive safe integer.' });
      return;
    }

    const memberId = getReturnActorId(request.body, 'memberId');
    if (memberId === undefined) {
      response.status(400).json({ error: 'Request body must contain only a valid memberId.' });
      return;
    }

    try {
      const result = requestLoanReturn(database, loanId, memberId);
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

export function getPendingReturnRequestsController(database: Database.Database): RequestHandler {
  return (request, response, next) => {
    const queryParameters = Object.keys(request.query);
    if (queryParameters.length !== 1 || queryParameters[0] !== 'librarianId') {
      response.status(400).json({ error: 'Provide exactly one librarianId query parameter.' });
      return;
    }

    const librarianId = parsePositiveSafeInteger(request.query['librarianId']);
    if (librarianId === undefined) {
      response.status(400).json({ error: 'librarianId must be a positive safe integer.' });
      return;
    }

    try {
      const result = getPendingReturnRequests(database, librarianId);
      if (!result.success) {
        response.status(result.status).json({ error: result.error });
        return;
      }

      response.json(result.requests);
    } catch (error) {
      next(error);
    }
  };
}

export function createLibrarianReturnController(database: Database.Database): RequestHandler {
  return (request, response, next) => {
    const loanId = parsePositiveSafeInteger(request.params['loanId']);
    if (loanId === undefined) {
      response.status(400).json({ error: 'loanId must be a positive safe integer.' });
      return;
    }

    const librarianId = getReturnActorId(request.body, 'librarianId');
    if (librarianId === undefined) {
      response.status(400).json({ error: 'Request body must contain only a valid librarianId.' });
      return;
    }

    try {
      const result = confirmLoanReturn(database, loanId, librarianId);
      if (!result.success) {
        response.status(result.status).json({ error: result.error });
        return;
      }

      response.status(200).json(result.loan);
    } catch (error) {
      next(error);
    }
  };
}
