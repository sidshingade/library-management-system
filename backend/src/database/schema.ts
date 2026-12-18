import type Database from 'better-sqlite3';

const schema = `
  CREATE TABLE IF NOT EXISTS books (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    total_copies INTEGER NOT NULL CHECK (total_copies > 0),
    available_copies INTEGER NOT NULL
      CHECK (available_copies BETWEEN 0 AND total_copies)
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('member', 'librarian'))
  );

  CREATE TABLE IF NOT EXISTS loans (
    id INTEGER PRIMARY KEY,
    book_id INTEGER NOT NULL REFERENCES books(id),
    member_id INTEGER NOT NULL REFERENCES users(id),
    borrowed_at TEXT NOT NULL
      CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', borrowed_at) = borrowed_at),
    due_date TEXT NOT NULL
      CHECK (strftime('%Y-%m-%dT%H:%M:%fZ', due_date) = due_date),
    return_requested_at TEXT
      CHECK (
        return_requested_at IS NULL
        OR strftime('%Y-%m-%dT%H:%M:%fZ', return_requested_at) = return_requested_at
      ),
    returned_at TEXT
      CHECK (
        returned_at IS NULL
        OR strftime('%Y-%m-%dT%H:%M:%fZ', returned_at) = returned_at
      ),
    CHECK (julianday(due_date) > julianday(borrowed_at)),
    CHECK (returned_at IS NULL OR julianday(returned_at) >= julianday(borrowed_at))
  );
`;

export function createSchema(database: Database.Database): void {
  database.exec(schema);
}
