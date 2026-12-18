import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

export interface Book {
  id: number;
  title: string;
  author: string;
  totalCopies: number;
  availableCopies: number;
}

export interface MemberActiveLoan {
  loanId: number;
  bookId: number;
  bookTitle: string;
  author: string;
  borrowedAt: string;
  dueDate: string;
  isOverdue: boolean;
}

export interface LibrarianActiveLoan extends MemberActiveLoan {
  memberId: number;
  memberName: string;
}

export interface BorrowedLoan {
  id: number;
  bookId: number;
  memberId: number;
  borrowedAt: string;
  dueDate: string;
  returnedAt: null;
}

export interface ReturnedLoan {
  loanId: number;
  bookId: number;
  memberId: number;
  returnedAt: string;
}

@Injectable({ providedIn: 'root' })
export class LibraryApiService {
  private readonly http = inject(HttpClient);

  getBooks(search = ''): Observable<Book[]> {
    let params = new HttpParams();
    const searchTerm = search.trim();
    if (searchTerm) {
      params = params.set('search', searchTerm);
    }

    return this.http.get<Book[]>('/api/books', { params });
  }

  borrowBook(bookId: number, memberId: number): Observable<BorrowedLoan> {
    return this.http.post<BorrowedLoan>('/api/loans', { bookId, memberId });
  }

  getMemberActiveLoans(userId: number): Observable<MemberActiveLoan[]> {
    return this.http.get<MemberActiveLoan[]>(`/api/loans/my/${userId}`);
  }

  getActiveLoans(librarianId: number): Observable<LibrarianActiveLoan[]> {
    const params = new HttpParams().set('librarianId', librarianId);
    return this.http.get<LibrarianActiveLoan[]>('/api/loans/active', { params });
  }

  returnBook(loanId: number, memberId: number): Observable<ReturnedLoan> {
    return this.http.post<ReturnedLoan>(`/api/loans/${loanId}/return`, { memberId });
  }

  returnBookAsLibrarian(loanId: number, librarianId: number): Observable<ReturnedLoan> {
    return this.http.post<ReturnedLoan>(
      `/api/loans/${loanId}/return-by-librarian`,
      { librarianId }
    );
  }
}
