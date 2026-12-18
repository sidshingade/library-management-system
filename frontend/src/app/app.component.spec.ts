import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AppComponent } from './app.component';

describe('AppComponent', () => {
  let httpTestingController: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();
    httpTestingController = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpTestingController.verify());

  function renderMemberDashboard(): HTMLElement {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([]);
    httpTestingController.expectOne('/api/loans/history/2').flush([]);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('creates the member dashboard with the seeded mock user selector', () => {
    const page = renderMemberDashboard();
    expect(page.querySelector('h1')?.textContent).toContain('Welcome, Sam Carter');
    expect(page.querySelector('#user-select')?.textContent).toContain('Alex Morgan');
    expect(page.querySelector('#user-select')?.textContent).toContain('Jamie Wilson');
    expect(page.querySelector('#catalogue-heading')?.textContent).toContain('Book catalogue');
    expect(page.querySelector('#my-loans-heading')?.textContent).toContain('My active loans');
    expect(page.querySelector('#loan-history-heading')?.textContent).toContain('My loan history');
  });

  it('renders friendly empty states for the catalogue, active loans, and history', () => {
    const page = renderMemberDashboard();
    expect(page.textContent).toContain('The catalogue is empty');
    expect(page.textContent).toContain('No active loans');
    expect(page.textContent).toContain('No completed loans yet');
  });

  it('loads the librarian active loans and pending requests', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([]);
    httpTestingController.expectOne('/api/loans/history/2').flush([]);
    fixture.componentInstance.selectUser(1);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/loans/active?librarianId=1').flush([]);
    httpTestingController.expectOne('/api/loans/return-requests?librarianId=1').flush([]);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('h1')?.textContent).toContain('Welcome, Alex Morgan');
    expect(page.querySelector('#active-loans-heading')?.textContent).toContain('All active loans');
    expect(page.textContent).toContain('No active loans');
    expect(page.textContent).toContain('No pending return requests');
    expect(page.querySelector('#loan-history')).toBeNull();
  });

  it('shows a member request awaiting librarian confirmation', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([{
      loanId: 7, bookId: 4, bookTitle: 'The Glass Orchard', author: 'Mira Vale',
      borrowedAt: '2026-12-01T12:00:00.000Z', dueDate: '2026-12-15T12:00:00.000Z',
      isOverdue: false, returnRequestedAt: '2026-12-10T12:00:00.000Z', isReturnRequested: true
    }]);
    httpTestingController.expectOne('/api/loans/history/2').flush([]);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.textContent).toContain('Awaiting librarian confirmation');
    expect(page.querySelector('[aria-label="Request return for The Glass Orchard"]')).toBeNull();
  });

  it('requests a member return and refreshes the dashboard', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([{
      loanId: 8, bookId: 5, bookTitle: 'River of Lanterns', author: 'Nell Arden',
      borrowedAt: '2026-12-01T12:00:00.000Z', dueDate: '2026-12-15T12:00:00.000Z',
      isOverdue: false, returnRequestedAt: null, isReturnRequested: false
    }]);
    httpTestingController.expectOne('/api/loans/history/2').flush([]);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('button[aria-label="Request return for River of Lanterns"]').click();
    httpTestingController.expectOne({ method: 'POST', url: '/api/loans/8/request-return' }).flush({
      loanId: 8, bookId: 5, memberId: 2, returnRequestedAt: '2026-12-18T10:00:00.000Z'
    });
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([]);
    httpTestingController.expectOne('/api/loans/history/2').flush([]);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Awaiting librarian confirmation');
  });

  it('confirms a pending return and refreshes the catalogue and librarian lists', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([]);
    httpTestingController.expectOne('/api/loans/history/2').flush([]);
    fixture.componentInstance.selectUser(1);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/loans/active?librarianId=1').flush([]);
    httpTestingController.expectOne('/api/loans/return-requests?librarianId=1').flush([{
      loanId: 12, bookId: 6, bookTitle: 'The Quiet Atlas', author: 'Ira Sol',
      memberId: 2, memberName: 'Sam Carter', borrowedAt: '2026-12-01T12:00:00.000Z',
      dueDate: '2026-12-15T12:00:00.000Z', returnRequestedAt: '2026-12-18T10:00:00.000Z'
    }]);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('button[aria-label="Confirm return of The Quiet Atlas from Sam Carter"]').click();
    httpTestingController.expectOne({ method: 'POST', url: '/api/loans/12/return-by-librarian' })
      .flush({ loanId: 12, bookId: 6, memberId: 2, returnedAt: '2026-12-18T10:01:00.000Z' });
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/active?librarianId=1').flush([]);
    httpTestingController.expectOne('/api/loans/return-requests?librarianId=1').flush([]);
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('was returned for Sam Carter');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('No pending return requests');
  });

  it('displays completed loan details and their borrowed, due, and returned dates', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([]);
    httpTestingController.expectOne('/api/loans/history/2').flush([{
      loanId: 20, bookId: 3, bookTitle: 'The Quiet Comet', author: 'R. Vale',
      borrowedAt: '2026-11-01T09:00:00.000Z', dueDate: '2026-11-15T09:00:00.000Z',
      returnedAt: '2026-11-14T12:00:00.000Z'
    }]);
    fixture.detectChanges();

    const history = fixture.nativeElement.querySelector('#loan-history') as HTMLElement;
    expect(history.textContent).toContain('The Quiet Comet');
    expect(history.textContent).toContain('R. Vale');
    expect(history.textContent).toContain('Borrowed');
    expect(history.textContent).toContain('Due date');
    expect(history.textContent).toContain('Returned');
    expect(history.textContent).toContain('Nov 1, 2026');
    expect(history.textContent).toContain('Nov 15, 2026');
    expect(history.textContent).toContain('Nov 14, 2026');
    expect(history.querySelectorAll('.history-card').length).toBe(1);
  });

  it('shows a loading state while loan history is being fetched', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([]);
    const historyRequest = httpTestingController.expectOne('/api/loans/history/2');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('#loan-history')?.textContent)
      .toContain('Loading loan history');
    historyRequest.flush([]);
    fixture.detectChanges();
  });

  it('shows an API error message and retry action when history fails to load', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([]);
    httpTestingController.expectOne('/api/loans/history/2').flush(
      { error: 'History is temporarily unavailable.' },
      { status: 500, statusText: 'Server Error' }
    );
    fixture.detectChanges();

    const history = fixture.nativeElement.querySelector('#loan-history') as HTMLElement;
    expect(history.textContent).toContain('History is temporarily unavailable.');
    expect(history.querySelector('[role="alert"]')).not.toBeNull();
    expect(history.querySelector('button')?.textContent).toContain('Try again');
  });

  it('clears the previous member history and loads history for the newly selected member', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([]);
    httpTestingController.expectOne('/api/loans/history/2').flush([{
      loanId: 30, bookId: 1, bookTitle: 'Sam’s Returned Book', author: 'A. Author',
      borrowedAt: '2026-10-01T09:00:00.000Z', dueDate: '2026-10-15T09:00:00.000Z',
      returnedAt: '2026-10-14T12:00:00.000Z'
    }]);
    fixture.detectChanges();

    fixture.componentInstance.selectUser(3);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/3').flush([]);
    const newHistoryRequest = httpTestingController.expectOne('/api/loans/history/3');
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Sam’s Returned Book');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Loading loan history');

    newHistoryRequest.flush([{
      loanId: 31, bookId: 2, bookTitle: 'Jamie’s Returned Book', author: 'B. Writer',
      borrowedAt: '2026-09-01T09:00:00.000Z', dueDate: '2026-09-15T09:00:00.000Z',
      returnedAt: '2026-09-14T12:00:00.000Z'
    }]);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Jamie’s Returned Book');
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Sam’s Returned Book');
  });

  it('shows a member loan move from active loans into history after librarian confirmation', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([{
      loanId: 42, bookId: 1, bookTitle: 'The Quiet Comet', author: 'R. Vale',
      borrowedAt: '2026-11-01T09:00:00.000Z', dueDate: '2026-11-15T09:00:00.000Z',
      isOverdue: false, returnRequestedAt: null, isReturnRequested: false
    }]);
    httpTestingController.expectOne('/api/loans/history/2').flush([]);
    fixture.detectChanges();

    fixture.nativeElement.querySelector('button[aria-label="Request return for The Quiet Comet"]').click();
    httpTestingController.expectOne({ method: 'POST', url: '/api/loans/42/request-return' }).flush({
      loanId: 42, bookId: 1, memberId: 2, returnRequestedAt: '2026-11-14T12:00:00.000Z'
    });
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([{
      loanId: 42, bookId: 1, bookTitle: 'The Quiet Comet', author: 'R. Vale',
      borrowedAt: '2026-11-01T09:00:00.000Z', dueDate: '2026-11-15T09:00:00.000Z',
      isOverdue: false, returnRequestedAt: '2026-11-14T12:00:00.000Z', isReturnRequested: true
    }]);
    httpTestingController.expectOne('/api/loans/history/2').flush([]);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('#my-loans')?.textContent)
      .toContain('The Quiet Comet');
    expect((fixture.nativeElement as HTMLElement).querySelector('#loan-history')?.textContent)
      .toContain('No completed loans yet');

    fixture.componentInstance.selectUser(1);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/loans/active?librarianId=1').flush([{
      loanId: 42, bookId: 1, bookTitle: 'The Quiet Comet', author: 'R. Vale', memberId: 2,
      memberName: 'Sam Carter', borrowedAt: '2026-11-01T09:00:00.000Z',
      dueDate: '2026-11-15T09:00:00.000Z', isOverdue: false,
      returnRequestedAt: '2026-11-14T12:00:00.000Z', isReturnRequested: true
    }]);
    httpTestingController.expectOne('/api/loans/return-requests?librarianId=1').flush([{
      loanId: 42, bookId: 1, bookTitle: 'The Quiet Comet', author: 'R. Vale', memberId: 2,
      memberName: 'Sam Carter', borrowedAt: '2026-11-01T09:00:00.000Z',
      dueDate: '2026-11-15T09:00:00.000Z', returnRequestedAt: '2026-11-14T12:00:00.000Z'
    }]);
    fixture.detectChanges();

    fixture.nativeElement.querySelector('button[aria-label="Confirm return of The Quiet Comet from Sam Carter"]').click();
    httpTestingController.expectOne({ method: 'POST', url: '/api/loans/42/return-by-librarian' }).flush({
      loanId: 42, bookId: 1, memberId: 2, returnedAt: '2026-11-14T12:30:00.000Z'
    });
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/active?librarianId=1').flush([]);
    httpTestingController.expectOne('/api/loans/return-requests?librarianId=1').flush([]);
    fixture.detectChanges();

    fixture.componentInstance.selectUser(2);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([]);
    httpTestingController.expectOne('/api/loans/history/2').flush([{
      loanId: 42, bookId: 1, bookTitle: 'The Quiet Comet', author: 'R. Vale',
      borrowedAt: '2026-11-01T09:00:00.000Z', dueDate: '2026-11-15T09:00:00.000Z',
      returnedAt: '2026-11-14T12:30:00.000Z'
    }]);
    fixture.detectChanges();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('#my-loans')?.textContent).toContain('No active loans');
    expect(page.querySelector('#loan-history')?.textContent).toContain('The Quiet Comet');
    expect(page.querySelector('#loan-history')?.textContent).toContain('Nov 14, 2026');
  });
});
