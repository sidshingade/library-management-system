import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { createApp } from '../src/app.js';
import { createSchema } from '../src/database/schema.js';
import type { ReturnedLoan } from '../src/services/loans.service.js';

type TestServer = {
  url: string;
  database: Database.Database;
  close: () => Promise<void>;
};

type StoredLoan = {
  returnedAt: string | null;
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

function returnRequest(
  server: TestServer,
  loanId: string | number,
  body: unknown,
  endpoint: 'return' | 'return-by-librarian' = 'return'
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

function getReturnedAt(database: Database.Database, loanId: number): string | null {
  const loan = database
    .prepare<[{ id: number }], StoredLoan>(`
      SELECT returned_at AS returnedAt FROM loans WHERE id = @id
    `)
    .get({ id: loanId });
  assert.ok(loan);
  return loan.returnedAt;
}

test('a member can return their own active loan', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database, 2);
    const beforeRequest = Date.now();
    const response = await returnRequest(server, loanId, { memberId: 2 });
    const returnedLoan = (await response.json()) as ReturnedLoan;
    const afterRequest = Date.now();

    assert.equal(response.status, 200);
    assert.equal(returnedLoan.loanId, loanId);
    assert.equal(returnedLoan.bookId, 1);
    assert.equal(returnedLoan.memberId, 2);
    assert.match(returnedLoan.returnedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.ok(Date.parse(returnedLoan.returnedAt) >= beforeRequest);
    assert.ok(Date.parse(returnedLoan.returnedAt) <= afterRequest);
    assert.equal(getReturnedAt(server.database, loanId), returnedLoan.returnedAt);
    assert.equal(getAvailableCopies(server.database), 4);
  } finally {
    await server.close();
  }
});

test('a librarian can return any member active loan', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database, 3, 2);
    const response = await returnRequest(
      server,
      loanId,
      { librarianId: 1 },
      'return-by-librarian'
    );
    const returnedLoan = (await response.json()) as ReturnedLoan;

    assert.equal(response.status, 200);
    assert.equal(returnedLoan.loanId, loanId);
    assert.equal(returnedLoan.bookId, 2);
    assert.equal(returnedLoan.memberId, 3);
    assert.ok(returnedLoan.returnedAt);
    assert.equal(getAvailableCopies(server.database, 2), 3);
  } finally {
    await server.close();
  }
});

test('a member cannot return another member loan', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database, 3);
    const response = await returnRequest(server, loanId, { memberId: 2 });

    assert.equal(response.status, 403);
    assert.equal(getReturnedAt(server.database, loanId), null);
    assert.equal(getAvailableCopies(server.database), 3);
  } finally {
    await server.close();
  }
});

test('return endpoints reject users with the wrong role', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database);
    const memberEndpoint = await returnRequest(server, loanId, { memberId: 1 });
    const librarianEndpoint = await returnRequest(
      server,
      loanId,
      { librarianId: 2 },
      'return-by-librarian'
    );

    assert.equal(memberEndpoint.status, 403);
    assert.equal(librarianEndpoint.status, 403);
    assert.equal(getReturnedAt(server.database, loanId), null);
    assert.equal(getAvailableCopies(server.database), 3);
  } finally {
    await server.close();
  }
});

test('missing users receive HTTP 404', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database);
    const memberResponse = await returnRequest(server, loanId, { memberId: 99 });
    const librarianResponse = await returnRequest(
      server,
      loanId,
      { librarianId: 99 },
      'return-by-librarian'
    );

    assert.equal(memberResponse.status, 404);
    assert.equal(librarianResponse.status, 404);
    assert.equal(getAvailableCopies(server.database), 3);
  } finally {
    await server.close();
  }
});

test('missing or inactive loans receive HTTP 404', async () => {
  const server = await startTestServer();
  try {
    const missingLoan = await returnRequest(server, 99, { memberId: 2 });
    const loanId = createActiveLoan(server.database);
    const firstReturn = await returnRequest(server, loanId, { memberId: 2 });
    const duplicateReturn = await returnRequest(server, loanId, { memberId: 2 });

    assert.equal(missingLoan.status, 404);
    assert.equal(firstReturn.status, 200);
    assert.equal(duplicateReturn.status, 404);
    assert.equal(getAvailableCopies(server.database), 4);
  } finally {
    await server.close();
  }
});

test('invalid loan IDs and request bodies receive HTTP 400', async () => {
  const server = await startTestServer();
  try {
    for (const loanId of ['abc', '0', '-1', '9007199254740992']) {
      const response = await returnRequest(server, loanId, { memberId: 2 });
      assert.equal(response.status, 400);
    }

    const invalidBodies: unknown[] = [
      {},
      { memberId: 0 },
      { memberId: '2' },
      { memberId: 2, returnedAt: '2026-01-01T00:00:00.000Z' }
    ];
    for (const body of invalidBodies) {
      const response = await returnRequest(server, 1, body);
      assert.equal(response.status, 400);
    }

    const missingLibrarianId = await returnRequest(
      server,
      1,
      {},
      'return-by-librarian'
    );
    const invalidLibrarianId = await returnRequest(
      server,
      1,
      { librarianId: Number.MAX_SAFE_INTEGER + 1 },
      'return-by-librarian'
    );
    assert.equal(missingLibrarianId.status, 400);
    assert.equal(invalidLibrarianId.status, 400);
    assert.equal(getAvailableCopies(server.database), 3);
  } finally {
    await server.close();
  }
});

test('a failed book update rolls back the loan returned timestamp', async () => {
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

    const response = await returnRequest(server, loanId, { memberId: 2 });
    const body = (await response.json()) as { error: string };

    assert.equal(response.status, 500);
    assert.equal(body.error, 'Internal server error');
    assert.equal(getReturnedAt(server.database, loanId), null);
    assert.equal(getAvailableCopies(server.database), 3);
  } finally {
    await server.close();
  }
});

test('simultaneous returns of one loan increment availability only once', async () => {
  const server = await startTestServer();
  try {
    const loanId = createActiveLoan(server.database);
    const responses = await Promise.all([
      returnRequest(server, loanId, { memberId: 2 }),
      returnRequest(server, loanId, { memberId: 2 })
    ]);
    const statuses = responses.map((response) => response.status).sort();

    assert.deepEqual(statuses, [200, 404]);
    assert.equal(getAvailableCopies(server.database), 4);
    assert.ok(getReturnedAt(server.database, loanId));
  } finally {
    await server.close();
  }
});
