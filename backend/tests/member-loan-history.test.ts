import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { createApp } from '../src/app.js';
import { createSchema } from '../src/database/schema.js';
import { getMemberLoanHistory, type MemberLoanHistory } from '../src/services/loans.service.js';

type TestServer = {
  url: string;
  database: Database.Database;
  close: () => Promise<void>;
};

type LoanDates = {
  borrowedAt: string;
  dueDate: string;
  returnedAt?: string | null;
  bookId?: number;
  memberId?: number;
};

function createTestDatabase(): Database.Database {
  const database = new Database(':memory:');
  database.pragma('foreign_keys = ON');
  createSchema(database);
  database.prepare(`
    INSERT INTO books (id, title, author, total_copies, available_copies)
    VALUES (1, 'The Quiet Comet', 'R. Vale', 4, 3),
           (2, 'Maps for Tomorrow', 'J. Reed', 3, 2)
  `).run();
  database.prepare(`
    INSERT INTO users (id, name, role)
    VALUES (1, 'Ari Lane', 'librarian'),
           (2, 'Noa Bell', 'member'),
           (3, 'Remy Fox', 'member')
  `).run();
  return database;
}

function insertLoan(database: Database.Database, loan: LoanDates): number {
  const result = database.prepare(`
    INSERT INTO loans (book_id, member_id, borrowed_at, due_date, returned_at)
    VALUES (@bookId, @memberId, @borrowedAt, @dueDate, @returnedAt)
  `).run({
    bookId: loan.bookId ?? 1,
    memberId: loan.memberId ?? 2,
    borrowedAt: loan.borrowedAt,
    dueDate: loan.dueDate,
    returnedAt: loan.returnedAt ?? null
  });
  return Number(result.lastInsertRowid);
}

async function startTestServer(): Promise<TestServer> {
  const database = createTestDatabase();
  const server = createApp(database).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('The test server did not start on a TCP port.');
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    database,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => {
        database.close();
        if (error) reject(error);
        else resolve();
      });
    })
  };
}

async function readHistory(response: Response): Promise<MemberLoanHistory[]> {
  return (await response.json()) as MemberLoanHistory[];
}

test('member history includes completed loan dates and joined book details', () => {
  const database = createTestDatabase();
  try {
    insertLoan(database, {
      borrowedAt: '2026-01-01T09:00:00.000Z',
      dueDate: '2026-01-15T09:00:00.000Z',
      returnedAt: '2026-01-14T12:30:00.000Z',
      bookId: 2
    });

    const result = getMemberLoanHistory(database, 2);
    assert.equal(result.success, true);
    if (!result.success) return;
    assert.deepEqual(result.loans, [{
      loanId: 1,
      bookId: 2,
      bookTitle: 'Maps for Tomorrow',
      author: 'J. Reed',
      borrowedAt: '2026-01-01T09:00:00.000Z',
      dueDate: '2026-01-15T09:00:00.000Z',
      returnedAt: '2026-01-14T12:30:00.000Z'
    }]);
  } finally {
    database.close();
  }
});

test('member history sorts multiple completed loans newest returned first', () => {
  const database = createTestDatabase();
  try {
    insertLoan(database, {
      borrowedAt: '2026-01-01T09:00:00.000Z',
      dueDate: '2026-01-15T09:00:00.000Z',
      returnedAt: '2026-01-10T12:00:00.000Z'
    });
    insertLoan(database, {
      borrowedAt: '2026-02-01T09:00:00.000Z',
      dueDate: '2026-02-15T09:00:00.000Z',
      returnedAt: '2026-02-12T12:00:00.000Z',
      bookId: 2
    });

    const result = getMemberLoanHistory(database, 2);
    assert.equal(result.success, true);
    if (!result.success) return;
    assert.deepEqual(result.loans.map((loan) => loan.returnedAt), [
      '2026-02-12T12:00:00.000Z',
      '2026-01-10T12:00:00.000Z'
    ]);
  } finally {
    database.close();
  }
});

test('active loans are excluded from member history', () => {
  const database = createTestDatabase();
  try {
    insertLoan(database, {
      borrowedAt: '2026-01-01T09:00:00.000Z',
      dueDate: '2026-01-15T09:00:00.000Z',
      returnedAt: '2026-01-14T12:00:00.000Z'
    });
    insertLoan(database, {
      borrowedAt: '2026-02-01T09:00:00.000Z',
      dueDate: '2026-02-15T09:00:00.000Z'
    });

    const result = getMemberLoanHistory(database, 2);
    assert.equal(result.success, true);
    if (!result.success) return;
    assert.equal(result.loans.length, 1);
    assert.equal(result.loans[0].returnedAt, '2026-01-14T12:00:00.000Z');
  } finally {
    database.close();
  }
});

test('member without completed loans receives an empty history', () => {
  const database = createTestDatabase();
  try {
    const result = getMemberLoanHistory(database, 2);
    assert.deepEqual(result, { success: true, loans: [] });
  } finally {
    database.close();
  }
});

test('member history returns 404 for a nonexistent user', () => {
  const database = createTestDatabase();
  try {
    assert.deepEqual(getMemberLoanHistory(database, 99), {
      success: false,
      status: 404,
      error: 'User not found.'
    });
  } finally {
    database.close();
  }
});

test('librarian cannot access member loan history', () => {
  const database = createTestDatabase();
  try {
    assert.deepEqual(getMemberLoanHistory(database, 1), {
      success: false,
      status: 403,
      error: 'Only members can view member loan history.'
    });
  } finally {
    database.close();
  }
});

test('history endpoint returns completed loans for a valid member', async () => {
  const server = await startTestServer();
  try {
    insertLoan(server.database, {
      borrowedAt: '2026-01-01T09:00:00.000Z',
      dueDate: '2026-01-15T09:00:00.000Z',
      returnedAt: '2026-01-14T12:30:00.000Z',
      bookId: 2
    });

    const response = await fetch(`${server.url}/api/loans/history/2`);
    const history = await readHistory(response);
    assert.equal(response.status, 200);
    assert.equal(history.length, 1);
    assert.equal(history[0].bookTitle, 'Maps for Tomorrow');
    assert.equal(history[0].returnedAt, '2026-01-14T12:30:00.000Z');
  } finally {
    await server.close();
  }
});

test('history endpoint returns HTTP 200 with an empty array when history is empty', async () => {
  const server = await startTestServer();
  try {
    const response = await fetch(`${server.url}/api/loans/history/2`);
    assert.equal(response.status, 200);
    assert.deepEqual(await readHistory(response), []);
  } finally {
    await server.close();
  }
});

test('history endpoint validates the member ID', async () => {
  const server = await startTestServer();
  try {
    const response = await fetch(`${server.url}/api/loans/history/not-a-number`);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: 'userId must be a positive safe integer.'
    });
  } finally {
    await server.close();
  }
});

test('history endpoint returns HTTP 404 for a nonexistent user', async () => {
  const server = await startTestServer();
  try {
    const response = await fetch(`${server.url}/api/loans/history/99`);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: 'User not found.' });
  } finally {
    await server.close();
  }
});

test('history endpoint returns HTTP 403 for a librarian ID', async () => {
  const server = await startTestServer();
  try {
    const response = await fetch(`${server.url}/api/loans/history/1`);
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), {
      error: 'Only members can view member loan history.'
    });
  } finally {
    await server.close();
  }
});

test('borrow, request return, librarian confirmation, and member history stay in sync', async () => {
  const server = await startTestServer();
  try {
    const borrowResponse = await fetch(`${server.url}/api/loans`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ bookId: 1, memberId: 2 })
    });
    const borrowedLoan = await borrowResponse.json() as {
      id: number;
      bookId: number;
      memberId: number;
      borrowedAt: string;
      dueDate: string;
    };
    assert.equal(borrowResponse.status, 201);
    assert.equal(borrowedLoan.bookId, 1);
    assert.equal(borrowedLoan.memberId, 2);

    const activeBeforeReturn = await fetch(`${server.url}/api/loans/my/2`);
    assert.equal(activeBeforeReturn.status, 200);
    assert.equal((await activeBeforeReturn.json() as unknown[]).length, 1);
    const historyBeforeReturn = await fetch(`${server.url}/api/loans/history/2`);
    assert.deepEqual(await readHistory(historyBeforeReturn), []);

    const requestResponse = await fetch(`${server.url}/api/loans/${borrowedLoan.id}/request-return`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ memberId: 2 })
    });
    assert.equal(requestResponse.status, 201);

    const activeWhilePendingResponse = await fetch(`${server.url}/api/loans/my/2`);
    const activeWhilePending = await activeWhilePendingResponse.json() as Array<{
      loanId: number;
      isReturnRequested: boolean;
    }>;
    assert.equal(activeWhilePending.length, 1);
    assert.equal(activeWhilePending[0].isReturnRequested, true);
    assert.equal((server.database.prepare('SELECT available_copies FROM books WHERE id = 1')
      .get() as { available_copies: number }).available_copies, 2);

    const confirmationResponse = await fetch(
      `${server.url}/api/loans/${borrowedLoan.id}/return-by-librarian`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ librarianId: 1 })
      }
    );
    const confirmation = await confirmationResponse.json() as { returnedAt: string };
    assert.equal(confirmationResponse.status, 200);

    const activeAfterReturn = await fetch(`${server.url}/api/loans/my/2`);
    assert.deepEqual(await readHistory(activeAfterReturn), []);
    const historyAfterReturnResponse = await fetch(`${server.url}/api/loans/history/2`);
    const historyAfterReturn = await readHistory(historyAfterReturnResponse);
    assert.equal(historyAfterReturnResponse.status, 200);
    assert.deepEqual(historyAfterReturn, [{
      loanId: borrowedLoan.id,
      bookId: 1,
      bookTitle: 'The Quiet Comet',
      author: 'R. Vale',
      borrowedAt: borrowedLoan.borrowedAt,
      dueDate: borrowedLoan.dueDate,
      returnedAt: confirmation.returnedAt
    }]);
    assert.equal((server.database.prepare('SELECT available_copies FROM books WHERE id = 1')
      .get() as { available_copies: number }).available_copies, 3);

    const duplicateConfirmation = await fetch(
      `${server.url}/api/loans/${borrowedLoan.id}/return-by-librarian`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ librarianId: 1 })
      }
    );
    assert.equal(duplicateConfirmation.status, 404);
    assert.equal((server.database.prepare('SELECT available_copies FROM books WHERE id = 1')
      .get() as { available_copies: number }).available_copies, 3);
  } finally {
    await server.close();
  }
});
