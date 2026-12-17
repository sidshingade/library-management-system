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
