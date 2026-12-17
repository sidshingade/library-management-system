import type Database from 'better-sqlite3';

export type Book = {
  id: number;
  title: string;
  author: string;
  totalCopies: number;
  availableCopies: number;
};

const bookColumns = `
  SELECT
    id,
    title,
    author,
    total_copies AS totalCopies,
    available_copies AS availableCopies
  FROM books
`;

export function getBooks(database: Database.Database, search?: string): Book[] {
  if (!search) {
    return database
      .prepare<[], Book>(`${bookColumns} ORDER BY title COLLATE NOCASE, id`)
      .all();
  }

  const searchPattern = `%${search.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;

  return database
    .prepare<{ search: string }, Book>(`
      ${bookColumns}
      WHERE title COLLATE NOCASE LIKE @search ESCAPE '\\'
         OR author COLLATE NOCASE LIKE @search ESCAPE '\\'
      ORDER BY title COLLATE NOCASE, id
    `)
    .all({ search: searchPattern });
}
