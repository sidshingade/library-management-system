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
  });

  it('renders empty states for catalogue and member loans', () => {
    const page = renderMemberDashboard();
    expect(page.textContent).toContain('The catalogue is empty');
    expect(page.textContent).toContain('No active loans');
  });

  it('loads the librarian active loans and pending requests', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([]);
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
    fixture.detectChanges();
    fixture.nativeElement.querySelector('button[aria-label="Request return for River of Lanterns"]').click();
    httpTestingController.expectOne({ method: 'POST', url: '/api/loans/8/request-return' }).flush({
      loanId: 8, bookId: 5, memberId: 2, returnRequestedAt: '2026-12-18T10:00:00.000Z'
    });
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([]);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Awaiting librarian confirmation');
  });

  it('confirms a pending return and refreshes the catalogue and librarian lists', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([]);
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
});
