import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { createApp } from '../src/app.js';
import { createSchema } from '../src/database/schema.js';
import type { ReturnRequest, ReturnedLoan } from '../src/services/loans.service.js';

type TestServer = {
  url: string;
  database: Database.Database;
  close: () => Promise<void>;
};

type StoredLoan = {
  returnedAt: string | null;
  returnRequestedAt: string | null;
};

async function startTestServer(): Promise<TestServer> {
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

  const server = createApp(database).listen(0, '127.0.0.1');
  await once(server, 'listening');

  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('The test server did not start on a TCP port.');
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    database,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          database.close();
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      })
  };
}

function createActiveLoan(database: Database.Database, memberId = 2, bookId = 1): number {
  const result = database
    .prepare<[{ bookId: number; memberId: number }], never>(`
      INSERT INTO loans (book_id, member_id, borrowed_at, due_date)
      VALUES (@bookId, @memberId, '2026-01-01T00:00:00.000Z', '2026-01-15T00:00:00.000Z')
    `)
    .run({ bookId, memberId });
  return Number(result.lastInsertRowid);
}

function postLoanAction(
  server: TestServer,
  loanId: string | number,
  endpoint: 'request-return' | 'return-by-librarian',
  body: unknown
): Promise<Response> {
  return fetch(`${server.url}/api/loans/${loanId}/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

function getAvailableCopies(database: Database.Database, bookId = 1): number {
  const book = database
    .prepare<[{ id: number }], { availableCopies: number }>(`
      SELECT available_copies AS availableCopies FROM books WHERE id = @id
    `)
    .get({ id: bookId });
  assert.ok(book);
  return book.availableCopies;
}

function getStoredLoan(database: Database.Database, loanId: number): StoredLoan {
  const loan = database
    .prepare<[{ id: number }], StoredLoan>(`
      SELECT returned_at AS returnedAt, return_requested_at AS returnRequestedAt
      FROM loans
      WHERE id = @id
    `)
    .get({ id: loanId });
  assert.ok(loan);
  return loan;
}

test('a member request records a backend timestamp without returning the book', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database);
    const beforeRequest = Date.now();
    const response = await postLoanAction(server, loanId, 'request-return', { memberId: 2 });
    const request = (await response.json()) as ReturnRequest;
    const afterRequest = Date.now();
    const storedLoan = getStoredLoan(server.database, loanId);

    assert.equal(response.status, 201);
    assert.equal(request.loanId, loanId);
    assert.equal(request.bookId, 1);
    assert.equal(request.memberId, 2);
    assert.match(request.returnRequestedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.ok(Date.parse(request.returnRequestedAt) >= beforeRequest);
    assert.ok(Date.parse(request.returnRequestedAt) <= afterRequest);
    assert.equal(storedLoan.returnRequestedAt, request.returnRequestedAt);
    assert.equal(storedLoan.returnedAt, null);
    assert.equal(getAvailableCopies(server.database), 3);
  } finally {
    await server.close();
  }
});

test('a member cannot request a return for another member loan', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database, 3);
    const response = await postLoanAction(server, loanId, 'request-return', { memberId: 2 });

    assert.equal(response.status, 403);
    assert.equal(getStoredLoan(server.database, loanId).returnRequestedAt, null);
    assert.equal(getAvailableCopies(server.database), 3);
  } finally {
    await server.close();
  }
});

test('request and confirmation endpoints reject users with the wrong role', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database);
    const memberRequest = await postLoanAction(server, loanId, 'request-return', { memberId: 1 });
    const librarianConfirmation = await postLoanAction(
      server,
      loanId,
      'return-by-librarian',
      { librarianId: 2 }
    );

    assert.equal(memberRequest.status, 403);
    assert.equal(librarianConfirmation.status, 403);
    assert.equal(getStoredLoan(server.database, loanId).returnRequestedAt, null);
    assert.equal(getAvailableCopies(server.database), 3);
  } finally {
    await server.close();
  }
});

test('missing users and missing loans return HTTP 404', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database);
    const missingMember = await postLoanAction(server, loanId, 'request-return', { memberId: 99 });
    const missingLibrarian = await postLoanAction(
      server,
      loanId,
      'return-by-librarian',
      { librarianId: 99 }
    );
    const missingLoanRequest = await postLoanAction(server, 99, 'request-return', { memberId: 2 });
    const missingLoanConfirmation = await postLoanAction(
      server,
      99,
      'return-by-librarian',
      { librarianId: 1 }
    );

    assert.equal(missingMember.status, 404);
    assert.equal(missingLibrarian.status, 404);
    assert.equal(missingLoanRequest.status, 404);
    assert.equal(missingLoanConfirmation.status, 404);
    assert.equal(getAvailableCopies(server.database), 3);
  } finally {
    await server.close();
  }
});

test('duplicate member return requests are rejected without changing availability', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database);
    const firstRequest = await postLoanAction(server, loanId, 'request-return', { memberId: 2 });
    const firstBody = (await firstRequest.json()) as ReturnRequest;
    const duplicateRequest = await postLoanAction(server, loanId, 'request-return', { memberId: 2 });

    assert.equal(firstRequest.status, 201);
    assert.equal(duplicateRequest.status, 409);
    assert.equal(getStoredLoan(server.database, loanId).returnRequestedAt, firstBody.returnRequestedAt);
    assert.equal(getStoredLoan(server.database, loanId).returnedAt, null);
    assert.equal(getAvailableCopies(server.database), 3);
  } finally {
    await server.close();
  }
});

test('a requested loan remains active and exposes its return-request status', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database);
    await postLoanAction(server, loanId, 'request-return', { memberId: 2 });

    const memberLoansResponse = await fetch(`${server.url}/api/loans/my/2`);
    const memberLoans = (await memberLoansResponse.json()) as Array<{
      loanId: number;
      isReturnRequested: boolean;
      returnRequestedAt: string | null;
    }>;
    const librarianLoansResponse = await fetch(`${server.url}/api/loans/active?librarianId=1`);
    const librarianLoans = (await librarianLoansResponse.json()) as typeof memberLoans;

    assert.equal(memberLoansResponse.status, 200);
    assert.equal(memberLoans.length, 1);
    assert.equal(memberLoans[0].loanId, loanId);
    assert.equal(memberLoans[0].isReturnRequested, true);
    assert.ok(memberLoans[0].returnRequestedAt);
    assert.equal(librarianLoans.length, 1);
    assert.equal(librarianLoans[0].isReturnRequested, true);
    assert.equal(getStoredLoan(server.database, loanId).returnedAt, null);
    assert.equal(getAvailableCopies(server.database), 3);
  } finally {
    await server.close();
  }
});

test('librarians can list pending requests and members cannot access that list', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database, 3, 2);
    await postLoanAction(server, loanId, 'request-return', { memberId: 3 });

    const librarianResponse = await fetch(`${server.url}/api/loans/return-requests?librarianId=1`);
    const requests = (await librarianResponse.json()) as Array<{
      loanId: number;
      bookTitle: string;
      author: string;
      memberId: number;
      memberName: string;
      borrowedAt: string;
      dueDate: string;
      returnRequestedAt: string;
    }>;
    const memberResponse = await fetch(`${server.url}/api/loans/return-requests?librarianId=2`);

    assert.equal(librarianResponse.status, 200);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].loanId, loanId);
    assert.equal(requests[0].bookTitle, 'Maps for Tomorrow');
    assert.equal(requests[0].author, 'J. Reed');
    assert.equal(requests[0].memberId, 3);
    assert.equal(requests[0].memberName, 'Remy Fox');
    assert.ok(requests[0].borrowedAt);
    assert.ok(requests[0].dueDate);
    assert.ok(requests[0].returnRequestedAt);
    assert.equal(memberResponse.status, 403);
  } finally {
    await server.close();
  }
});

test('librarian pending requests return an empty array when none exist', async () => {
  const server = await startTestServer();
  try {
    const response = await fetch(`${server.url}/api/loans/return-requests?librarianId=1`);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), []);
  } finally {
    await server.close();
  }
});

test('a librarian confirms a requested return and restores one copy', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database);
    await postLoanAction(server, loanId, 'request-return', { memberId: 2 });
    const beforeConfirmation = Date.now();
    const response = await postLoanAction(server, loanId, 'return-by-librarian', { librarianId: 1 });
    const loan = (await response.json()) as ReturnedLoan;
    const afterConfirmation = Date.now();

    assert.equal(response.status, 200);
    assert.equal(loan.loanId, loanId);
    assert.equal(loan.bookId, 1);
    assert.equal(loan.memberId, 2);
    assert.ok(Date.parse(loan.returnedAt) >= beforeConfirmation);
    assert.ok(Date.parse(loan.returnedAt) <= afterConfirmation);
    assert.equal(getStoredLoan(server.database, loanId).returnedAt, loan.returnedAt);
    assert.equal(getAvailableCopies(server.database), 4);

    const pendingResponse = await fetch(`${server.url}/api/loans/return-requests?librarianId=1`);
    assert.deepEqual(await pendingResponse.json(), []);
  } finally {
    await server.close();
  }
});

test('a librarian can record a direct return without a member request', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database);
    const response = await postLoanAction(server, loanId, 'return-by-librarian', { librarianId: 1 });

    assert.equal(response.status, 200);
    assert.ok(getStoredLoan(server.database, loanId).returnedAt);
    assert.equal(getStoredLoan(server.database, loanId).returnRequestedAt, null);
    assert.equal(getAvailableCopies(server.database), 4);
  } finally {
    await server.close();
  }
});

test('duplicate librarian confirmation does not increment availability twice', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database);
    const firstConfirmation = await postLoanAction(
      server,
      loanId,
      'return-by-librarian',
      { librarianId: 1 }
    );
    const duplicateConfirmation = await postLoanAction(
      server,
      loanId,
      'return-by-librarian',
      { librarianId: 1 }
    );

    assert.equal(firstConfirmation.status, 200);
    assert.equal(duplicateConfirmation.status, 404);
    assert.equal(getAvailableCopies(server.database), 4);
  } finally {
    await server.close();
  }
});

test('an old direct member return route cannot complete a return', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database);
    const response = await fetch(`${server.url}/api/loans/${loanId}/return`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ memberId: 2 })
    });

    assert.equal(response.status, 404);
    assert.equal(getStoredLoan(server.database, loanId).returnedAt, null);
    assert.equal(getAvailableCopies(server.database), 3);
  } finally {
    await server.close();
  }
});

test('a failed availability update rolls back the loan confirmation', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database);
    server.database.exec(`
      CREATE TRIGGER reject_book_return
      BEFORE UPDATE OF available_copies ON books
      BEGIN
        SELECT RAISE(ABORT, 'forced availability update failure');
      END;
    `);

    const response = await postLoanAction(server, loanId, 'return-by-librarian', { librarianId: 1 });
    const body = (await response.json()) as { error: string };

    assert.equal(response.status, 500);
    assert.equal(body.error, 'Internal server error');
    assert.equal(getStoredLoan(server.database, loanId).returnedAt, null);
    assert.equal(getAvailableCopies(server.database), 3);
  } finally {
    await server.close();
  }
});

test('simultaneous librarian confirmations increment availability only once', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database);
    const responses = await Promise.all([
      postLoanAction(server, loanId, 'return-by-librarian', { librarianId: 1 }),
      postLoanAction(server, loanId, 'return-by-librarian', { librarianId: 1 })
    ]);
    const statuses = responses.map((response) => response.status).sort();

    assert.deepEqual(statuses, [200, 404]);
    assert.equal(getAvailableCopies(server.database), 4);
    assert.ok(getStoredLoan(server.database, loanId).returnedAt);
  } finally {
    await server.close();
  }
});
