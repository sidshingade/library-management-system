import assert from 'node:assert/strict';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { migrateDatabase } from '../src/database/migrations.js';
import { createSchema } from '../src/database/schema.js';

type LegacyLoan = {
  id: number;
  bookId: number;
  memberId: number;
  borrowedAt: string;
  dueDate: string;
  returnedAt: string | null;
};

test('migration adds return request timestamp without losing existing loan data', () => {
  const database = new Database(':memory:');
  database.exec(`
    CREATE TABLE loans (
      id INTEGER PRIMARY KEY,
      book_id INTEGER NOT NULL,
      member_id INTEGER NOT NULL,
      borrowed_at TEXT NOT NULL,
      due_date TEXT NOT NULL,
      returned_at TEXT
    );
    INSERT INTO loans (
      id, book_id, member_id, borrowed_at, due_date, returned_at
    ) VALUES (
      7, 12, 23, '2026-01-01T10:00:00.000Z', '2026-01-15T10:00:00.000Z', NULL
    );
  `);

  try {
    migrateDatabase(database);
    migrateDatabase(database);

    const columns = database.pragma('table_info(loans)') as Array<{ name: string }>;
    const loan = database
      .prepare<[], LegacyLoan & { returnRequestedAt: string | null }>(`
        SELECT
          id,
          book_id AS bookId,
          member_id AS memberId,
          borrowed_at AS borrowedAt,
          due_date AS dueDate,
          returned_at AS returnedAt,
          return_requested_at AS returnRequestedAt
        FROM loans
        WHERE id = 7
      `)
      .get();

    assert.ok(columns.some((column) => column.name === 'return_requested_at'));
    assert.deepEqual(loan, {
      id: 7,
      bookId: 12,
      memberId: 23,
      borrowedAt: '2026-01-01T10:00:00.000Z',
      dueDate: '2026-01-15T10:00:00.000Z',
      returnedAt: null,
      returnRequestedAt: null
    });
  } finally {
    database.close();
  }
});

test('fresh schema includes the nullable return request timestamp', () => {
  const database = new Database(':memory:');
  try {
    createSchema(database);
    migrateDatabase(database);

    const columns = database.pragma('table_info(loans)') as Array<{ name: string }>;
    assert.ok(columns.some((column) => column.name === 'return_requested_at'));
  } finally {
    database.close();
  }
});
