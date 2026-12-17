import type Database from 'better-sqlite3';

const maximumActiveLoans = 3;
const loanPeriodMilliseconds = 14 * 24 * 60 * 60 * 1000;

export type Loan = {
  id: number;
  bookId: number;
  memberId: number;
  borrowedAt: string;
  dueDate: string;
  returnedAt: null;
};

export type BorrowLoanResult =
  | { success: true; loan: Loan }
  | { success: false; status: 403 | 404 | 409; error: string };

export type MemberActiveLoan = {
  loanId: number;
  bookId: number;
  bookTitle: string;
  author: string;
  borrowedAt: string;
  dueDate: string;
  isOverdue: boolean;
};

export type LibrarianActiveLoan = MemberActiveLoan & {
  memberId: number;
  memberName: string;
};

export type LoanListResult<T> =
  | { success: true; loans: T[] }
  | { success: false; status: 403 | 404; error: string };

type ActiveLoanRow = Omit<MemberActiveLoan, 'isOverdue'>;
type LibrarianActiveLoanRow = ActiveLoanRow & {
  memberId: number;
  memberName: string;
};

function getUserRole(database: Database.Database, userId: number): string | undefined {
  return database
    .prepare<[{ id: number }], { role: string }>('SELECT role FROM users WHERE id = @id')
    .get({ id: userId })?.role;
}

function addOverdueStatus<T extends ActiveLoanRow>(rows: T[]): Array<T & { isOverdue: boolean }> {
  const currentTime = Date.now();
  return rows.map((row) => ({
    ...row,
    isOverdue: Date.parse(row.dueDate) < currentTime
  }));
}

export function getMemberActiveLoans(
  database: Database.Database,
  memberId: number
): LoanListResult<MemberActiveLoan> {
  const role = getUserRole(database, memberId);
  if (role === undefined) {
    return { success: false, status: 404, error: 'User not found.' };
  }
  if (role !== 'member') {
    return { success: false, status: 403, error: 'Only members can view member loans.' };
  }

  const rows = database
    .prepare<[{ memberId: number }], ActiveLoanRow>(`
      SELECT
        loans.id AS loanId,
        books.id AS bookId,
        books.title AS bookTitle,
        books.author AS author,
        loans.borrowed_at AS borrowedAt,
        loans.due_date AS dueDate
      FROM loans
      INNER JOIN books ON books.id = loans.book_id
      WHERE loans.member_id = @memberId
        AND loans.returned_at IS NULL
      ORDER BY loans.due_date, loans.id
    `)
    .all({ memberId });

  return { success: true, loans: addOverdueStatus(rows) };
}

export function getAllActiveLoans(
  database: Database.Database,
  librarianId: number
): LoanListResult<LibrarianActiveLoan> {
  const role = getUserRole(database, librarianId);
  if (role === undefined) {
    return { success: false, status: 404, error: 'User not found.' };
  }
  if (role !== 'librarian') {
    return { success: false, status: 403, error: 'Only librarians can view all active loans.' };
  }

  const rows = database
    .prepare<[], LibrarianActiveLoanRow>(`
      SELECT
        loans.id AS loanId,
        books.id AS bookId,
        books.title AS bookTitle,
        books.author AS author,
        users.id AS memberId,
        users.name AS memberName,
        loans.borrowed_at AS borrowedAt,
        loans.due_date AS dueDate
      FROM loans
      INNER JOIN books ON books.id = loans.book_id
      INNER JOIN users ON users.id = loans.member_id
      WHERE loans.returned_at IS NULL
      ORDER BY loans.due_date, loans.id
    `)
    .all();

  return { success: true, loans: addOverdueStatus(rows) };
}

export function borrowBook(
  database: Database.Database,
  bookId: number,
  memberId: number
): BorrowLoanResult {
  const borrowBookTransaction = database.transaction(
    (requestedBookId: number, requestedMemberId: number): BorrowLoanResult => {
      const book = database
        .prepare<[{ id: number }], { id: number }>('SELECT id FROM books WHERE id = @id')
        .get({ id: requestedBookId });
      if (!book) {
        return { success: false, status: 404, error: 'Book not found.' };
      }

      const member = database
        .prepare<[{ id: number }], { role: string }>('SELECT role FROM users WHERE id = @id')
        .get({ id: requestedMemberId });
      if (!member) {
        return { success: false, status: 404, error: 'User not found.' };
      }
      if (member.role !== 'member') {
        return { success: false, status: 403, error: 'Only members can borrow books.' };
      }

      const activeLoans = database
        .prepare<[{ memberId: number }], { count: number }>(`
          SELECT COUNT(*) AS count
          FROM loans
          WHERE member_id = @memberId AND returned_at IS NULL
        `)
        .get({ memberId: requestedMemberId });

      if (activeLoans && activeLoans.count >= maximumActiveLoans) {
        return {
          success: false,
          status: 409,
          error: 'Member has reached the maximum of 3 active loans.'
        };
      }

      const reserveCopy = database.prepare<[{ id: number }], never>(`
        UPDATE books
        SET available_copies = available_copies - 1
        WHERE id = @id AND available_copies > 0
      `);
      if (reserveCopy.run({ id: requestedBookId }).changes !== 1) {
        return { success: false, status: 409, error: 'No available copies of this book.' };
      }

      const borrowedAt = new Date().toISOString();
      const dueDate = new Date(Date.parse(borrowedAt) + loanPeriodMilliseconds).toISOString();
      const insertedLoan = database
        .prepare<
          [{ bookId: number; memberId: number; borrowedAt: string; dueDate: string }],
          never
        >(
          `INSERT INTO loans (book_id, member_id, borrowed_at, due_date)
           VALUES (@bookId, @memberId, @borrowedAt, @dueDate)`
        )
        .run({
          bookId: requestedBookId,
          memberId: requestedMemberId,
          borrowedAt,
          dueDate
        });

      return {
        success: true,
        loan: {
          id: Number(insertedLoan.lastInsertRowid),
          bookId: requestedBookId,
          memberId: requestedMemberId,
          borrowedAt,
          dueDate,
          returnedAt: null
        }
      };
    }
  );

  return borrowBookTransaction.immediate(bookId, memberId);
}
