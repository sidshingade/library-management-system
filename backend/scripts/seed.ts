import type Database from 'better-sqlite3';
import { openDatabase } from '../src/database/connection.js';

type BookSeed = {
  id: number;
  title: string;
  author: string;
  totalCopies: number;
};

type UserSeed = {
  id: number;
  name: string;
  role: 'member' | 'librarian';
};

const books: BookSeed[] = [
  { id: 1, title: 'Paper Moons of Elara', author: 'Mira Thorne', totalCopies: 2 },
  { id: 2, title: 'Atlas of Quiet Rivers', author: 'Rowan Vale', totalCopies: 4 },
  { id: 3, title: 'Orchard at Dusk', author: 'Talia Wren', totalCopies: 1 },
  { id: 4, title: "The Clockmaker's Map", author: 'Niko Bell', totalCopies: 3 },
  { id: 5, title: 'Lanterns Beneath Snow', author: 'Inez Calder', totalCopies: 1 },
  { id: 6, title: 'Small Stars Almanac', author: 'Dev Arlen', totalCopies: 2 },
  { id: 7, title: 'The Moss Library', author: 'Juniper Hale', totalCopies: 5 },
  { id: 8, title: 'Blue Harbor Letters', author: 'Ellis Merritt', totalCopies: 2 },
  {
    id: 9,
    title: 'A Field Guide to Imaginary Birds',
    author: 'Sorrel Finch',
    totalCopies: 3
  },
  { id: 10, title: 'The Last Green Comet', author: 'Arden Pike', totalCopies: 2 }
];

const users: UserSeed[] = [
  { id: 1, name: 'Siddappa', role: 'librarian' },
  { id: 2, name: 'Vithal', role: 'member' },
  { id: 3, name: 'Vikrant', role: 'member' }
];

function seedDatabase(database: Database.Database): void {
  const insertBook = database.prepare(`
    INSERT INTO books (id, title, author, total_copies, available_copies)
    VALUES (@id, @title, @author, @totalCopies, @totalCopies)
    ON CONFLICT(id) DO NOTHING
  `);

  const insertUser = database.prepare(`
    INSERT INTO users (id, name, role)
    VALUES (@id, @name, @role)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name
  `);

  const insertSeedData = database.transaction(() => {
    for (const book of books) {
      insertBook.run(book);
    }

    for (const user of users) {
      insertUser.run(user);
    }
  });

  insertSeedData();
}

function getSeedSummary(database: Database.Database) {
  const bookCount = database
    .prepare('SELECT COUNT(*) AS count FROM books WHERE id BETWEEN 1 AND 10')
    .get() as { count: number };
  const oneCopyBookCount = database
    .prepare('SELECT COUNT(*) AS count FROM books WHERE id BETWEEN 1 AND 10 AND total_copies = 1')
    .get() as { count: number };
  const librarianCount = database
    .prepare("SELECT COUNT(*) AS count FROM users WHERE id = 1 AND role = 'librarian'")
    .get() as { count: number };
  const memberCount = database
    .prepare("SELECT COUNT(*) AS count FROM users WHERE id BETWEEN 2 AND 3 AND role = 'member'")
    .get() as { count: number };

  return {
    books: bookCount.count,
    singleCopyBooks: oneCopyBookCount.count,
    librarians: librarianCount.count,
    members: memberCount.count
  };
}

let database: Database.Database | undefined;

try {
  database = openDatabase();
  seedDatabase(database);

  const summary = getSeedSummary(database);
  if (
    summary.books !== books.length ||
    summary.singleCopyBooks < 2 ||
    summary.librarians !== 1 ||
    summary.members !== 2
  ) {
    throw new Error('Seed verification failed: the expected records were not found.');
  }

  console.log('Seed completed and verified:');
  console.log(`- ${summary.books} books (${summary.singleCopyBooks} with one copy)`);
  console.log(`- ${summary.librarians} librarian`);
  console.log(`- ${summary.members} members`);
} catch (error) {
  console.error('Database seeding failed:', error);
  process.exitCode = 1;
} finally {
  database?.close();
}
