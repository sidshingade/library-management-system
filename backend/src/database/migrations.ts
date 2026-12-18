import type Database from 'better-sqlite3';

type TableColumn = {
  name: string;
};

export function migrateDatabase(database: Database.Database): void {
  const addReturnRequestTimestamp = database.transaction(() => {
    const loanColumns = database.pragma('table_info(loans)') as TableColumn[];
    const hasReturnRequestColumn = loanColumns.some(
      (column) => column.name === 'return_requested_at'
    );

    if (!hasReturnRequestColumn) {
      database.exec(`
        ALTER TABLE loans
        ADD COLUMN return_requested_at TEXT
          CHECK (
            return_requested_at IS NULL
            OR strftime('%Y-%m-%dT%H:%M:%fZ', return_requested_at) = return_requested_at
          )
      `);
    }
  });

  addReturnRequestTimestamp.immediate();
}
