import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { migrateDatabase } from './migrations.js';
import { createSchema } from './schema.js';

const dataDirectory = join(process.cwd(), 'data');
const databasePath = join(dataDirectory, 'library.sqlite');

export function openDatabase(): Database.Database {
  let database: Database.Database | undefined;

  try {
    mkdirSync(dataDirectory, { recursive: true });
    database = new Database(databasePath);
    database.pragma('foreign_keys = ON');
    createSchema(database);
    migrateDatabase(database);
    return database;
  } catch (error) {
    database?.close();
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not initialize database at ${databasePath}: ${detail}`, {
      cause: error
    });
  }
}
