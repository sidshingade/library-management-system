import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { LibraryApiService, type MemberLoanHistory } from './library-api.service';

describe('LibraryApiService', () => {
  let api: LibraryApiService;
  let httpTestingController: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    api = TestBed.inject(LibraryApiService);
    httpTestingController = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpTestingController.verify());

  it('gets member loan history from the user history endpoint', () => {
    const expectedHistory: MemberLoanHistory[] = [{
      loanId: 9,
      bookId: 3,
      bookTitle: 'The Quiet Comet',
      author: 'R. Vale',
      borrowedAt: '2026-11-01T09:00:00.000Z',
      dueDate: '2026-11-15T09:00:00.000Z',
      returnedAt: '2026-11-14T12:00:00.000Z'
    }];
    let receivedHistory: MemberLoanHistory[] | undefined;

    api.getMemberLoanHistory(2).subscribe((history) => {
      receivedHistory = history;
    });

    const request = httpTestingController.expectOne('/api/loans/history/2');
    expect(request.request.method).toBe('GET');
    request.flush(expectedHistory);
    expect(receivedHistory).toEqual(expectedHistory);
  });
});
