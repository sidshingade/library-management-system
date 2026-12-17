import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { createApp } from '../src/app.js';
import { createSchema } from '../src/database/schema.js';
import type { Book } from '../src/services/books.service.js';

type RunningServer = {
  url: string;
  close: () => Promise<void>;
};

async function startTestServer(): Promise<RunningServer> {
  const database = new Database(':memory:');
  database.pragma('foreign_keys = ON');
  createSchema(database);

  const insertBook = database.prepare(`
    INSERT INTO books (id, title, author, total_copies, available_copies)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertBook.run(1, 'Harry Potter and the Goblet of Fire', 'J. K. Rowling', 3, 2);
  insertBook.run(2, 'A Practical Guide to Tiny Gardens', 'Morgan Vale', 2, 2);
  insertBook.run(3, 'Poetry for New Readers', 'H. Carter', 1, 1);

  const server = createApp(database).listen(0, '127.0.0.1');
  await once(server, 'listening');

  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('The test server did not start on a TCP port.');
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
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

async function readBooks(response: Response): Promise<Book[]> {
  return (await response.json()) as Book[];
}

test('GET /api/books returns all books with the public field names', async () => {
  const server = await startTestServer();
  try {
    const response = await fetch(`${server.url}/api/books`);

    assert.equal(response.status, 200);
    assert.deepEqual(await readBooks(response), [
      {
        id: 2,
        title: 'A Practical Guide to Tiny Gardens',
        author: 'Morgan Vale',
        totalCopies: 2,
        availableCopies: 2
      },
      {
        id: 1,
        title: 'Harry Potter and the Goblet of Fire',
        author: 'J. K. Rowling',
        totalCopies: 3,
        availableCopies: 2
      },
      {
        id: 3,
        title: 'Poetry for New Readers',
        author: 'H. Carter',
        totalCopies: 1,
        availableCopies: 1
      }
    ]);
  } finally {
    await server.close();
  }
});

test('GET /api/books?search= matches a partial title', async () => {
  const server = await startTestServer();
  try {
    const response = await fetch(`${server.url}/api/books?search=Potter`);
    const books = await readBooks(response);

    assert.equal(response.status, 200);
    assert.equal(books.length, 1);
    assert.equal(books[0].title, 'Harry Potter and the Goblet of Fire');
  } finally {
    await server.close();
  }
});

test('GET /api/books?search= matches an author', async () => {
  const server = await startTestServer();
  try {
    const response = await fetch(`${server.url}/api/books?search=Rowling`);
    const books = await readBooks(response);

    assert.equal(response.status, 200);
    assert.equal(books.length, 1);
    assert.equal(books[0].author, 'J. K. Rowling');
  } finally {
    await server.close();
  }
});

test('search is case-insensitive and supports partial matches', async () => {
  const server = await startTestServer();
  try {
    const response = await fetch(`${server.url}/api/books?search=hArRy`);
    const books = await readBooks(response);

    assert.equal(response.status, 200);
    assert.equal(books.length, 1);
    assert.equal(books[0].title, 'Harry Potter and the Goblet of Fire');
  } finally {
    await server.close();
  }
});

test('search with no matches returns an empty array and HTTP 200', async () => {
  const server = await startTestServer();
  try {
    const response = await fetch(`${server.url}/api/books?search=unlisted`);

    assert.equal(response.status, 200);
    assert.deepEqual(await readBooks(response), []);
  } finally {
    await server.close();
  }
});

test('invalid query parameters return HTTP 400', async () => {
  const server = await startTestServer();
  try {
    const repeatedSearch = await fetch(`${server.url}/api/books?search=harry&search=poetry`);
    const unsupportedParameter = await fetch(`${server.url}/api/books?page=2`);
    const tooLongSearch = await fetch(`${server.url}/api/books?search=${'a'.repeat(101)}`);

    assert.equal(repeatedSearch.status, 400);
    assert.equal(unsupportedParameter.status, 400);
    assert.equal(tooLongSearch.status, 400);
  } finally {
    await server.close();
  }
});
