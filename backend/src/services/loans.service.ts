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
  returnRequestedAt: string | null;
  isReturnRequested: boolean;
};

export type MemberLoanHistory = {
  loanId: number;
  bookId: number;
  bookTitle: string;
  author: string;
  borrowedAt: string;
  dueDate: string;
  returnedAt: string;
};

export type LibrarianActiveLoan = MemberActiveLoan & {
  memberId: number;
  memberName: string;
};

export type LoanListResult<T> =
  | { success: true; loans: T[] }
  | { success: false; status: 403 | 404; error: string };

export type ReturnedLoan = {
  loanId: number;
  bookId: number;
  memberId: number;
  returnedAt: string;
};

export type ReturnLoanResult =
  | { success: true; loan: ReturnedLoan }
  | { success: false; status: 403 | 404; error: string };

export type ReturnRequest = {
  loanId: number;
  bookId: number;
  memberId: number;
  returnRequestedAt: string;
};

export type ReturnRequestResult =
  | { success: true; loan: ReturnRequest }
  | { success: false; status: 403 | 404 | 409; error: string };

export type PendingReturnRequest = {
  loanId: number;
  bookId: number;
  bookTitle: string;
  author: string;
  memberId: number;
  memberName: string;
  borrowedAt: string;
  dueDate: string;
  returnRequestedAt: string;
};

type ActiveLoanRow = Omit<MemberActiveLoan, 'isOverdue' | 'isReturnRequested'>;
type LibrarianActiveLoanRow = ActiveLoanRow & {
  memberId: number;
  memberName: string;
};

type PendingReturnRequestResult =
  | { success: true; requests: PendingReturnRequest[] }
  | { success: false; status: 403 | 404; error: string };

function getUserRole(database: Database.Database, userId: number): string | undefined {
  return database
    .prepare<[{ id: number }], { role: string }>('SELECT role FROM users WHERE id = @id')
    .get({ id: userId })?.role;
}

function addActiveLoanStatus<T extends ActiveLoanRow>(
  rows: T[]
): Array<T & { isOverdue: boolean; isReturnRequested: boolean }> {
  const currentTime = Date.now();
  return rows.map((row) => ({
    ...row,
    isOverdue: Date.parse(row.dueDate) < currentTime,
    isReturnRequested: row.returnRequestedAt !== null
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
        loans.due_date AS dueDate,
        loans.return_requested_at AS returnRequestedAt
      FROM loans
      INNER JOIN books ON books.id = loans.book_id
      WHERE loans.member_id = @memberId
        AND loans.returned_at IS NULL
      ORDER BY loans.due_date, loans.id
    `)
    .all({ memberId });

  return { success: true, loans: addActiveLoanStatus(rows) };
}

export function getMemberLoanHistory(
  database: Database.Database,
  memberId: number
): LoanListResult<MemberLoanHistory> {
  const role = getUserRole(database, memberId);
  if (role === undefined) {
    return { success: false, status: 404, error: 'User not found.' };
  }
  if (role !== 'member') {
    return { success: false, status: 403, error: 'Only members can view member loan history.' };
  }

  const loans = database
    .prepare<[{ memberId: number }], MemberLoanHistory>(`
      SELECT
        loans.id AS loanId,
        books.id AS bookId,
        books.title AS bookTitle,
        books.author AS author,
        loans.borrowed_at AS borrowedAt,
        loans.due_date AS dueDate,
        loans.returned_at AS returnedAt
      FROM loans
      INNER JOIN books ON books.id = loans.book_id
      WHERE loans.member_id = @memberId
        AND loans.returned_at IS NOT NULL
      ORDER BY loans.returned_at DESC, loans.id DESC
    `)
    .all({ memberId });

  return { success: true, loans };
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
        loans.due_date AS dueDate,
        loans.return_requested_at AS returnRequestedAt
      FROM loans
      INNER JOIN books ON books.id = loans.book_id
      INNER JOIN users ON users.id = loans.member_id
      WHERE loans.returned_at IS NULL
      ORDER BY loans.due_date, loans.id
    `)
    .all();

  return { success: true, loans: addActiveLoanStatus(rows) };
}

export function getPendingReturnRequests(
  database: Database.Database,
  librarianId: number
): PendingReturnRequestResult {
  const role = getUserRole(database, librarianId);
  if (role === undefined) {
    return { success: false, status: 404, error: 'User not found.' };
  }
  if (role !== 'librarian') {
    return { success: false, status: 403, error: 'Only librarians can view return requests.' };
  }

  const requests = database
    .prepare<[], PendingReturnRequest>(`
      SELECT
        loans.id AS loanId,
        books.id AS bookId,
        books.title AS bookTitle,
        books.author AS author,
        users.id AS memberId,
        users.name AS memberName,
        loans.borrowed_at AS borrowedAt,
        loans.due_date AS dueDate,
        loans.return_requested_at AS returnRequestedAt
      FROM loans
      INNER JOIN books ON books.id = loans.book_id
      INNER JOIN users ON users.id = loans.member_id
      WHERE loans.returned_at IS NULL
        AND loans.return_requested_at IS NOT NULL
      ORDER BY loans.return_requested_at, loans.id
    `)
    .all();

  return { success: true, requests };
}

export function requestLoanReturn(
  database: Database.Database,
  loanId: number,
  memberId: number
): ReturnRequestResult {
  const requestReturnTransaction = database.transaction((): ReturnRequestResult => {
    const role = getUserRole(database, memberId);
    if (role === undefined) {
      return { success: false, status: 404, error: 'User not found.' };
    }
    if (role !== 'member') {
      return { success: false, status: 403, error: 'Only members can request a return.' };
    }

    const loan = database
      .prepare<
        [{ id: number }],
        { bookId: number; memberId: number; returnedAt: string | null; returnRequestedAt: string | null }
      >(`
        SELECT
          book_id AS bookId,
          member_id AS memberId,
          returned_at AS returnedAt,
          return_requested_at AS returnRequestedAt
        FROM loans
        WHERE id = @id
      `)
      .get({ id: loanId });

    if (!loan || loan.returnedAt !== null) {
      return { success: false, status: 404, error: 'Active loan not found.' };
    }
    if (loan.memberId !== memberId) {
      return { success: false, status: 403, error: 'Members can only request returns for their own loans.' };
    }
    if (loan.returnRequestedAt !== null) {
      return { success: false, status: 409, error: 'A return has already been requested for this loan.' };
    }

    const returnRequestedAt = new Date().toISOString();
    const updateLoan = database.prepare<
      [{ id: number; memberId: number; returnRequestedAt: string }],
      never
    >(`
      UPDATE loans
      SET return_requested_at = @returnRequestedAt
      WHERE id = @id
        AND member_id = @memberId
        AND returned_at IS NULL
        AND return_requested_at IS NULL
    `);

    if (updateLoan.run({ id: loanId, memberId, returnRequestedAt }).changes !== 1) {
      return { success: false, status: 409, error: 'A return has already been requested for this loan.' };
    }

    return {
      success: true,
      loan: { loanId, bookId: loan.bookId, memberId, returnRequestedAt }
    };
  });

  return requestReturnTransaction.immediate();
}

export function confirmLoanReturn(
  database: Database.Database,
  loanId: number,
  librarianId: number
): ReturnLoanResult {
  const returnLoanTransaction = database.transaction((): ReturnLoanResult => {
    const role = getUserRole(database, librarianId);
    if (role === undefined) {
      return { success: false, status: 404, error: 'User not found.' };
    }
    if (role !== 'librarian') {
      return { success: false, status: 403, error: 'Only librarians can return books.' };
    }

    const loan = database
      .prepare<[{ id: number }], { bookId: number; memberId: number; returnedAt: string | null }>(`
        SELECT
          book_id AS bookId,
          member_id AS memberId,
          returned_at AS returnedAt
        FROM loans
        WHERE id = @id
      `)
      .get({ id: loanId });

    if (!loan || loan.returnedAt !== null) {
      return { success: false, status: 404, error: 'Active loan not found.' };
    }

    const returnedAt = new Date().toISOString();
    const markLoanReturned = database.prepare<
      [{ id: number; returnedAt: string }],
      never
    >(`
      UPDATE loans
      SET returned_at = @returnedAt
      WHERE id = @id AND returned_at IS NULL
    `);

    if (markLoanReturned.run({ id: loanId, returnedAt }).changes !== 1) {
      return { success: false, status: 404, error: 'Active loan not found.' };
    }

    const restoreBookCopy = database.prepare<[{ id: number }], never>(`
      UPDATE books
      SET available_copies = available_copies + 1
      WHERE id = @id AND available_copies < total_copies
    `);

    if (restoreBookCopy.run({ id: loan.bookId }).changes !== 1) {
      throw new Error(`Could not restore availability for book ${loan.bookId}.`);
    }

    return {
      success: true,
      loan: { loanId, bookId: loan.bookId, memberId: loan.memberId, returnedAt }
    };
  });

  return returnLoanTransaction.immediate();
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
