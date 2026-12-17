import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { createApp } from '../src/app.js';
import { createSchema } from '../src/database/schema.js';
import type { Loan } from '../src/services/loans.service.js';

type TestServer = {
  url: string;
  database: Database.Database;
  close: () => Promise<void>;
};

type TestServerOptions = {
  availableCopies?: number;
  activeLoans?: number;
  returnedLoans?: number;
};

type StoredLoan = {
  bookId: number;
  memberId: number;
  borrowedAt: string;
  dueDate: string;
  returnedAt: string | null;
};

async function startTestServer(options: TestServerOptions = {}): Promise<TestServer> {
  const database = new Database(':memory:');
  database.pragma('foreign_keys = ON');
  createSchema(database);

  database.prepare(`
    INSERT INTO books (id, title, author, total_copies, available_copies)
    VALUES (1, 'The Quiet Comet', 'R. Vale', 5, @availableCopies),
           (2, 'Maps for Tomorrow', 'J. Reed', 5, 5)
  `).run({ availableCopies: options.availableCopies ?? 3 });
  database.prepare(`
    INSERT INTO users (id, name, role)
    VALUES (1, 'Ari Lane', 'librarian'),
           (2, 'Noa Bell', 'member'),
           (3, 'Remy Fox', 'member')
  `).run();

  const insertExistingLoan = database.prepare(`
    INSERT INTO loans (book_id, member_id, borrowed_at, due_date)
    VALUES (2, 2, '2026-01-01T00:00:00.000Z', '2026-01-15T00:00:00.000Z')
  `);
  for (let index = 0; index < (options.activeLoans ?? 0); index += 1) {
    insertExistingLoan.run();
  }

  const insertReturnedLoan = database.prepare(`
    INSERT INTO loans (book_id, member_id, borrowed_at, due_date, returned_at)
    VALUES (2, 2, '2026-01-01T00:00:00.000Z', '2026-01-15T00:00:00.000Z', '2026-01-15T00:00:00.000Z')
  `);
  for (let index = 0; index < (options.returnedLoans ?? 0); index += 1) {
    insertReturnedLoan.run();
  }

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

function borrowRequest(
  server: TestServer,
  body: unknown,
  url = `${server.url}/api/loans`
): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

function getBookAvailability(database: Database.Database): number {
  const book = database
    .prepare<[], { availableCopies: number }>(
      'SELECT available_copies AS availableCopies FROM books WHERE id = 1'
    )
    .get();
  assert.ok(book);
  return book.availableCopies;
}

function getLoanCount(database: Database.Database, memberId = 2): number {
  const result = database
    .prepare<[{ memberId: number }], { count: number }>(
      'SELECT COUNT(*) AS count FROM loans WHERE member_id = @memberId'
    )
    .get({ memberId });
  assert.ok(result);
  return result.count;
}

function getActiveLoanCount(database: Database.Database, memberId = 2): number {
  const result = database
    .prepare<[{ memberId: number }], { count: number }>(`
      SELECT COUNT(*) AS count
      FROM loans
      WHERE member_id = @memberId AND returned_at IS NULL
    `)
    .get({ memberId });
  assert.ok(result);
  return result.count;
}

test('successful borrowing creates a loan, reserves a copy, and sets a 14-day due date', async () => {
  const server = await startTestServer();
  try {
    const response = await borrowRequest(server, { bookId: 1, memberId: 2 });
    const loan = (await response.json()) as Loan;
    const storedLoan = server.database
      .prepare<[{ id: number }], StoredLoan>(`
        SELECT
          book_id AS bookId,
          member_id AS memberId,
          borrowed_at AS borrowedAt,
          due_date AS dueDate,
          returned_at AS returnedAt
        FROM loans
        WHERE id = @id
      `)
      .get({ id: loan.id });

    assert.equal(response.status, 201);
    assert.equal(loan.bookId, 1);
    assert.equal(loan.memberId, 2);
    assert.equal(loan.returnedAt, null);
    assert.ok(storedLoan);
    assert.equal(storedLoan.bookId, 1);
    assert.equal(storedLoan.memberId, 2);
    assert.equal(storedLoan.borrowedAt, loan.borrowedAt);
    assert.equal(storedLoan.dueDate, loan.dueDate);
    assert.equal(
      Date.parse(loan.dueDate) - Date.parse(loan.borrowedAt),
      14 * 24 * 60 * 60 * 1000
    );
    assert.equal(getBookAvailability(server.database), 2);
    assert.equal(getLoanCount(server.database), 1);
  } finally {
    await server.close();
  }
});

test('missing, invalid, or client-supplied loan fields return HTTP 400', async () => {
  const server = await startTestServer();
  try {
    const invalidBodies: unknown[] = [
      {},
      { bookId: 1 },
      { memberId: 2 },
      { bookId: '1', memberId: 2 },
      { bookId: 1.5, memberId: 2 },
      { bookId: 0, memberId: 2 },
      { bookId: 1, memberId: -2 },
      {
        bookId: 1,
        memberId: 2,
        borrowed_at: '2026-01-01T00:00:00.000Z',
        due_date: '2026-01-15T00:00:00.000Z',
        returned_at: null
      }
    ];

    for (const body of invalidBodies) {
      const response = await borrowRequest(server, body);
      assert.equal(response.status, 400);
    }

    assert.equal(getBookAvailability(server.database), 3);
    assert.equal(getLoanCount(server.database), 0);
  } finally {
    await server.close();
  }
});

test('a nonexistent book returns HTTP 404 without changing data', async () => {
  const server = await startTestServer();
  try {
    const response = await borrowRequest(server, { bookId: 99, memberId: 2 });

    assert.equal(response.status, 404);
    assert.equal(getBookAvailability(server.database), 3);
    assert.equal(getLoanCount(server.database), 0);
  } finally {
    await server.close();
  }
});

test('a nonexistent user returns HTTP 404 without changing data', async () => {
  const server = await startTestServer();
  try {
    const response = await borrowRequest(server, { bookId: 1, memberId: 99 });

    assert.equal(response.status, 404);
    assert.equal(getBookAvailability(server.database), 3);
    assert.equal(getLoanCount(server.database), 0);
  } finally {
    await server.close();
  }
});

test('a librarian cannot borrow a book', async () => {
  const server = await startTestServer();
  try {
    const response = await borrowRequest(server, { bookId: 1, memberId: 1 });

    assert.equal(response.status, 403);
    assert.equal(getBookAvailability(server.database), 3);
    assert.equal(getLoanCount(server.database, 1), 0);
  } finally {
    await server.close();
  }
});

test('borrowing a book with no available copies returns HTTP 409', async () => {
  const server = await startTestServer({ availableCopies: 0 });
  try {
    const response = await borrowRequest(server, { bookId: 1, memberId: 2 });

    assert.equal(response.status, 409);
    assert.equal(getBookAvailability(server.database), 0);
    assert.equal(getLoanCount(server.database), 0);
  } finally {
    await server.close();
  }
});

test('the fourth active loan is rejected without reserving a copy', async () => {
  const server = await startTestServer({ activeLoans: 3 });
  try {
    const response = await borrowRequest(server, { bookId: 1, memberId: 2 });

    assert.equal(response.status, 409);
    assert.equal(getBookAvailability(server.database), 3);
    assert.equal(getLoanCount(server.database), 3);
  } finally {
    await server.close();
  }
});

test('a member with fewer than three active loans can borrow', async () => {
  const server = await startTestServer({ activeLoans: 2 });
  try {
    const response = await borrowRequest(server, { bookId: 1, memberId: 2 });

    assert.equal(response.status, 201);
    assert.equal(getBookAvailability(server.database), 2);
    assert.equal(getLoanCount(server.database), 3);
  } finally {
    await server.close();
  }
});

test('returned loans do not count toward the active loan limit', async () => {
  const server = await startTestServer({ returnedLoans: 3 });
  try {
    const response = await borrowRequest(server, { bookId: 1, memberId: 2 });

    assert.equal(response.status, 201);
    assert.equal(getLoanCount(server.database), 4);
    assert.equal(getActiveLoanCount(server.database), 1);
    assert.equal(getBookAvailability(server.database), 2);
  } finally {
    await server.close();
  }
});

test('a failed loan insert rolls back the reserved book copy', async () => {
  const server = await startTestServer();
  try {
    server.database.exec(`
      CREATE TRIGGER reject_loan_insert
      BEFORE INSERT ON loans
      BEGIN
        SELECT RAISE(ABORT, 'forced insert failure');
      END;
    `);

    const response = await borrowRequest(server, { bookId: 1, memberId: 2 });
    const body = (await response.json()) as { error: string };

    assert.equal(response.status, 500);
    assert.equal(body.error, 'Internal server error');
    assert.equal(getBookAvailability(server.database), 3);
    assert.equal(getLoanCount(server.database), 0);
  } finally {
    await server.close();
  }
});

test('simultaneous requests for the last copy create only one loan', async () => {
  const server = await startTestServer({ availableCopies: 1 });
  try {
    const responses = await Promise.all([
      borrowRequest(server, { bookId: 1, memberId: 2 }),
      borrowRequest(server, { bookId: 1, memberId: 3 })
    ]);
    const statuses = responses.map((response) => response.status).sort();

    assert.deepEqual(statuses, [201, 409]);
    assert.equal(getBookAvailability(server.database), 0);
    assert.equal(getLoanCount(server.database, 2) + getLoanCount(server.database, 3), 1);
  } finally {
    await server.close();
  }
});
