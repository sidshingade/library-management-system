import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { createApp } from '../src/app.js';
import { createSchema } from '../src/database/schema.js';
import type {
  LibrarianActiveLoan,
  MemberActiveLoan
} from '../src/services/loans.service.js';

type TestServer = {
  url: string;
  database: Database.Database;
  close: () => Promise<void>;
};

type LoanOptions = {
  bookId?: number;
  memberId?: number;
  dueOffsetMilliseconds?: number;
  returnedAt?: string | null;
};

async function startTestServer(): Promise<TestServer> {
  const database = new Database(':memory:');
  database.pragma('foreign_keys = ON');
  createSchema(database);

  database.prepare(`
    INSERT INTO books (id, title, author, total_copies, available_copies)
    VALUES (1, 'The Quiet Comet', 'R. Vale', 4, 2),
           (2, 'Maps for Tomorrow', 'J. Reed', 3, 1)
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

function insertLoan(database: Database.Database, options: LoanOptions = {}): number {
  const dueDate = new Date(Date.now() + (options.dueOffsetMilliseconds ?? 60_000)).toISOString();
  const borrowedAt = new Date(Date.parse(dueDate) - 14 * 24 * 60 * 60 * 1000).toISOString();
  const result = database
    .prepare<
      [{ bookId: number; memberId: number; borrowedAt: string; dueDate: string; returnedAt: string | null }],
      never
    >(`
      INSERT INTO loans (book_id, member_id, borrowed_at, due_date, returned_at)
      VALUES (@bookId, @memberId, @borrowedAt, @dueDate, @returnedAt)
    `)
    .run({
      bookId: options.bookId ?? 1,
      memberId: options.memberId ?? 2,
      borrowedAt,
      dueDate,
      returnedAt: options.returnedAt ?? null
    });

  return Number(result.lastInsertRowid);
}

async function readLoans<T>(response: Response): Promise<T[]> {
  return (await response.json()) as T[];
}

test('a member receives only their active loans and required book details', async () => {
  const server = await startTestServer();
  try {
    insertLoan(server.database, { memberId: 2 });
    insertLoan(server.database, { memberId: 3 });

    const response = await fetch(`${server.url}/api/loans/my/2`);
    const loans = await readLoans<MemberActiveLoan>(response);

    assert.equal(response.status, 200);
    assert.equal(loans.length, 1);
    assert.deepEqual(Object.keys(loans[0]).sort(), [
      'author',
      'bookId',
      'bookTitle',
      'borrowedAt',
      'dueDate',
      'isOverdue',
      'isReturnRequested',
      'loanId',
      'returnRequestedAt'
    ]);
    assert.equal(loans[0].bookId, 1);
    assert.equal(loans[0].bookTitle, 'The Quiet Comet');
    assert.equal(loans[0].author, 'R. Vale');
    assert.equal(loans[0].isReturnRequested, false);
    assert.equal(loans[0].returnRequestedAt, null);
  } finally {
    await server.close();
  }
});

test('a member with no active loans receives an empty array', async () => {
  const server = await startTestServer();
  try {
    const response = await fetch(`${server.url}/api/loans/my/2`);

    assert.equal(response.status, 200);
    assert.deepEqual(await readLoans<MemberActiveLoan>(response), []);
  } finally {
    await server.close();
  }
});

test('a librarian receives active loans for all members with member details', async () => {
  const server = await startTestServer();
  try {
    insertLoan(server.database, { memberId: 2, bookId: 1 });
    insertLoan(server.database, { memberId: 3, bookId: 2 });

    const response = await fetch(`${server.url}/api/loans/active?librarianId=1`);
    const loans = await readLoans<LibrarianActiveLoan>(response);

    assert.equal(response.status, 200);
    assert.equal(loans.length, 2);
    assert.deepEqual(
      loans.map((loan) => [loan.memberId, loan.memberName, loan.bookTitle]),
      [
        [2, 'Noa Bell', 'The Quiet Comet'],
        [3, 'Remy Fox', 'Maps for Tomorrow']
      ]
    );
    assert.deepEqual(Object.keys(loans[0]).sort(), [
      'author',
      'bookId',
      'bookTitle',
      'borrowedAt',
      'dueDate',
      'isOverdue',
      'isReturnRequested',
      'loanId',
      'memberId',
      'memberName',
      'returnRequestedAt'
    ]);
  } finally {
    await server.close();
  }
});

test('a librarian receives an empty array when there are no active loans', async () => {
  const server = await startTestServer();
  try {
    const response = await fetch(`${server.url}/api/loans/active?librarianId=1`);

    assert.equal(response.status, 200);
    assert.deepEqual(await readLoans<LibrarianActiveLoan>(response), []);
  } finally {
    await server.close();
  }
});

test('nonexistent users receive HTTP 404', async () => {
  const server = await startTestServer();
  try {
    const memberResponse = await fetch(`${server.url}/api/loans/my/99`);
    const librarianResponse = await fetch(`${server.url}/api/loans/active?librarianId=99`);

    assert.equal(memberResponse.status, 404);
    assert.equal(librarianResponse.status, 404);
  } finally {
    await server.close();
  }
});

test('users with the wrong role receive HTTP 403', async () => {
  const server = await startTestServer();
  try {
    const memberResponse = await fetch(`${server.url}/api/loans/my/1`);
    const librarianResponse = await fetch(`${server.url}/api/loans/active?librarianId=2`);

    assert.equal(memberResponse.status, 403);
    assert.equal(librarianResponse.status, 403);
  } finally {
    await server.close();
  }
});

test('invalid member IDs and librarian query parameters receive HTTP 400', async () => {
  const server = await startTestServer();
  try {
    const invalidMemberIds = ['abc', '0', '-2', '9007199254740992'];
    for (const userId of invalidMemberIds) {
      const response = await fetch(`${server.url}/api/loans/my/${userId}`);
      assert.equal(response.status, 400);
    }

    const invalidLibrarianQueries = [
      '/api/loans/active',
      '/api/loans/active?librarianId=0',
      '/api/loans/active?librarianId=abc',
      '/api/loans/active?librarianId=1&librarianId=1',
      '/api/loans/active?librarianId=1&extra=true'
    ];
    for (const path of invalidLibrarianQueries) {
      const response = await fetch(`${server.url}${path}`);
      assert.equal(response.status, 400);
    }

    const missingMemberId = await fetch(`${server.url}/api/loans/my`);
    assert.equal(missingMemberId.status, 400);
  } finally {
    await server.close();
  }
});

test('returned loans are excluded from member and librarian active-loan lists', async () => {
  const server = await startTestServer();
  try {
    const returnedAt = new Date().toISOString();
    insertLoan(server.database, { memberId: 2, returnedAt });
    insertLoan(server.database, { memberId: 3 });

    const memberResponse = await fetch(`${server.url}/api/loans/my/2`);
    const librarianResponse = await fetch(`${server.url}/api/loans/active?librarianId=1`);
    const memberLoans = await readLoans<MemberActiveLoan>(memberResponse);
    const allActiveLoans = await readLoans<LibrarianActiveLoan>(librarianResponse);

    assert.deepEqual(memberLoans, []);
    assert.equal(allActiveLoans.length, 1);
    assert.equal(allActiveLoans[0].memberId, 3);
  } finally {
    await server.close();
  }
});

test('overdue status is computed from the UTC due date', async () => {
  const server = await startTestServer();
  try {
    insertLoan(server.database, { dueOffsetMilliseconds: -60_000 });
    insertLoan(server.database, { memberId: 3, dueOffsetMilliseconds: 60_000 });

    const memberResponse = await fetch(`${server.url}/api/loans/my/2`);
    const librarianResponse = await fetch(`${server.url}/api/loans/active?librarianId=1`);
    const memberLoans = await readLoans<MemberActiveLoan>(memberResponse);
    const allActiveLoans = await readLoans<LibrarianActiveLoan>(librarianResponse);

    assert.equal(memberLoans[0].isOverdue, true);
    assert.equal(allActiveLoans.find((loan) => loan.memberId === 2)?.isOverdue, true);
    assert.equal(allActiveLoans.find((loan) => loan.memberId === 3)?.isOverdue, false);
  } finally {
    await server.close();
  }
});
