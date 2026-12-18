import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import {
  Book,
  LibrarianActiveLoan,
  LibraryApiService,
  MemberActiveLoan,
  MemberLoanHistory,
  PendingReturnRequest
} from './library-api.service';

interface MockUser {
  id: number;
  name: string;
  role: 'member' | 'librarian';
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent implements OnInit {
  readonly mockUsers: MockUser[] = [
    { id: 1, name: 'Alex Morgan', role: 'librarian' },
    { id: 2, name: 'Sam Carter', role: 'member' },
    { id: 3, name: 'Jamie Wilson', role: 'member' }
  ];

  selectedUser: MockUser = this.mockUsers[1];
  books: Book[] = [];
  memberLoans: MemberActiveLoan[] = [];
  librarianLoans: LibrarianActiveLoan[] = [];
  memberLoanHistory: MemberLoanHistory[] = [];
  pendingReturnRequests: PendingReturnRequest[] = [];
  searchTerm = '';

  booksLoading = false;
  loansLoading = false;
  loanHistoryLoading = false;
  bookError = '';
  loansError = '';
  loanHistoryError = '';
  pendingRequestsLoading = false;
  pendingRequestsError = '';
  actionError = '';
  actionSuccess = '';
  borrowingBookId: number | null = null;
  returningLoanId: number | null = null;

  private booksRequest?: Subscription;
  private loansRequest?: Subscription;
  private loanHistoryRequest?: Subscription;
  private pendingRequestsRequest?: Subscription;

  constructor(private readonly libraryApi: LibraryApiService) {}

  ngOnInit(): void {
    this.loadDashboard();
  }

  get isLibrarian(): boolean {
    return this.selectedUser.role === 'librarian';
  }

  get currentRoleLabel(): string {
    return this.isLibrarian ? 'Librarian' : 'Member';
  }

  selectUser(userId: number): void {
    const nextUser = this.mockUsers.find((user) => user.id === Number(userId));
    if (!nextUser || nextUser.id === this.selectedUser.id) {
      return;
    }

    this.booksRequest?.unsubscribe();
    this.loansRequest?.unsubscribe();
    this.loanHistoryRequest?.unsubscribe();
    this.pendingRequestsRequest?.unsubscribe();
    this.selectedUser = nextUser;
    this.books = [];
    this.memberLoans = [];
    this.librarianLoans = [];
    this.memberLoanHistory = [];
    this.loanHistoryLoading = false;
    this.loanHistoryError = '';
    this.pendingReturnRequests = [];
    this.searchTerm = '';
    this.actionError = '';
    this.actionSuccess = '';
    this.loadDashboard();
  }

  searchBooks(searchTerm: string): void {
    this.searchTerm = searchTerm;
    this.loadBooks(searchTerm);
  }

  loadBooks(searchTerm = this.searchTerm): void {
    this.booksRequest?.unsubscribe();
    this.booksLoading = true;
    this.bookError = '';

    this.booksRequest = this.libraryApi.getBooks(searchTerm).subscribe({
      next: (books) => {
        this.books = books;
        this.booksLoading = false;
      },
      error: (error: unknown) => {
        this.booksLoading = false;
        this.bookError = this.getErrorMessage(error, 'Could not load the book catalogue.');
      }
    });
  }

  loadActiveLoans(): void {
    this.loansRequest?.unsubscribe();
    this.loansLoading = true;
    this.loansError = '';

    if (this.isLibrarian) {
      this.loansRequest = this.libraryApi.getActiveLoans(this.selectedUser.id).subscribe({
        next: (loans) => {
          this.librarianLoans = loans;
          this.loansLoading = false;
        },
        error: (error: unknown) => {
          this.loansLoading = false;
          this.loansError = this.getErrorMessage(error, 'Could not load active loans.');
        }
      });
      return;
    }

    this.loansRequest = this.libraryApi.getMemberActiveLoans(this.selectedUser.id).subscribe({
      next: (loans) => {
        this.memberLoans = loans;
        this.loansLoading = false;
      },
      error: (error: unknown) => {
        this.loansLoading = false;
        this.loansError = this.getErrorMessage(error, 'Could not load your active loans.');
      }
    });
  }

  loadMemberLoanHistory(): void {
    this.loanHistoryRequest?.unsubscribe();
    this.memberLoanHistory = [];
    this.loanHistoryLoading = true;
    this.loanHistoryError = '';

    this.loanHistoryRequest = this.libraryApi.getMemberLoanHistory(this.selectedUser.id).subscribe({
      next: (history) => {
        this.memberLoanHistory = history;
        this.loanHistoryLoading = false;
      },
      error: (error: unknown) => {
        this.loanHistoryLoading = false;
        this.loanHistoryError = this.getErrorMessage(error, 'Could not load your loan history.');
      }
    });
  }

  borrowBook(book: Book): void {
    if (this.isLibrarian || book.availableCopies < 1 || this.borrowingBookId !== null) {
      return;
    }

    this.actionError = '';
    this.actionSuccess = '';
    this.borrowingBookId = book.id;
    this.libraryApi.borrowBook(book.id, this.selectedUser.id).subscribe({
      next: () => {
        this.borrowingBookId = null;
        this.actionSuccess = `“${book.title}” has been borrowed.`;
        this.loadDashboard();
      },
      error: (error: unknown) => {
        this.borrowingBookId = null;
        this.actionError = this.getErrorMessage(error, 'Could not borrow this book.');
      }
    });
  }

  returnMemberBook(loan: MemberActiveLoan): void {
    if (this.returningLoanId !== null || loan.isReturnRequested) {
      return;
    }

    this.actionError = '';
    this.actionSuccess = '';
    this.returningLoanId = loan.loanId;
    this.libraryApi.requestReturn(loan.loanId, this.selectedUser.id).subscribe({
      next: () => {
        this.returningLoanId = null;
        this.actionSuccess = `Return requested for “${loan.bookTitle}”. Awaiting librarian confirmation.`;
        this.loadDashboard();
      },
      error: (error: unknown) => {
        this.returningLoanId = null;
        this.actionError = this.getErrorMessage(error, 'Could not return this book.');
      }
    });
  }

  returnLibrarianBook(loan: LibrarianActiveLoan): void {
    this.confirmLibrarianReturn(loan.loanId, loan.bookTitle, loan.memberName);
  }

  confirmReturnRequest(request: PendingReturnRequest): void {
    this.confirmLibrarianReturn(request.loanId, request.bookTitle, request.memberName);
  }

  private confirmLibrarianReturn(loanId: number, bookTitle: string, memberName: string): void {
    if (this.returningLoanId !== null) {
      return;
    }

    this.actionError = '';
    this.actionSuccess = '';
    this.returningLoanId = loanId;
    this.libraryApi.returnBookAsLibrarian(loanId, this.selectedUser.id).subscribe({
      next: () => {
        this.returningLoanId = null;
        this.actionSuccess = `“${bookTitle}” was returned for ${memberName}.`;
        this.loadBooks();
        this.loadDashboard();
      },
      error: (error: unknown) => {
        this.returningLoanId = null;
        this.actionError = this.getErrorMessage(error, 'Could not return this book.');
      }
    });
  }

  loadPendingReturnRequests(): void {
    this.pendingRequestsRequest?.unsubscribe();
    this.pendingRequestsLoading = true;
    this.pendingRequestsError = '';
    this.pendingRequestsRequest = this.libraryApi.getPendingReturnRequests(this.selectedUser.id).subscribe({
      next: (requests) => {
        this.pendingReturnRequests = requests;
        this.pendingRequestsLoading = false;
      },
      error: (error: unknown) => {
        this.pendingRequestsLoading = false;
        this.pendingRequestsError = this.getErrorMessage(error, 'Could not load return requests.');
      }
    });
  }

  private loadDashboard(): void {
    if (this.isLibrarian) {
      this.loanHistoryRequest?.unsubscribe();
      this.memberLoanHistory = [];
      this.loanHistoryLoading = false;
      this.books = [];
      this.loadActiveLoans();
      this.loadPendingReturnRequests();
      return;
    }

    this.loadBooks();
    this.loadActiveLoans();
    this.loadMemberLoanHistory();
  }

  private getErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) {
        return 'Unable to connect to the library service. Check that the backend is running.';
      }

      const responseBody: unknown = error.error;
      if (
        typeof responseBody === 'object' &&
        responseBody !== null &&
        'error' in responseBody &&
        typeof responseBody.error === 'string'
      ) {
        return responseBody.error;
      }
    }

    return fallback;
  }
}
