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

  afterEach(() => {
    httpTestingController.verify();
  });

  function renderMemberDashboard(): HTMLElement {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();

    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([]);
    fixture.detectChanges();

    return fixture.nativeElement as HTMLElement;
  }

  it('creates and displays the member dashboard with the mock user selector', () => {
    const page = renderMemberDashboard();

    expect(page.querySelector('h1')?.textContent).toContain('Welcome, Sam Carter');
    expect(page.querySelector('#user-select')?.textContent).toContain('Alex Morgan');
    expect(page.querySelector('#user-select')?.textContent).toContain('Jamie Wilson');
    expect(page.querySelector('#catalogue-heading')?.textContent).toContain('Book catalogue');
    expect(page.querySelector('#my-loans-heading')?.textContent).toContain('My active loans');
  });

  it('renders a clear empty state when there are no catalogue books or active loans', () => {
    const page = renderMemberDashboard();

    expect(page.textContent).toContain('The catalogue is empty');
    expect(page.textContent).toContain('No active loans');
  });

  it('loads the librarian dashboard when Alex is selected', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/books').flush([]);
    httpTestingController.expectOne('/api/loans/my/2').flush([]);

    fixture.componentInstance.selectUser(1);
    fixture.detectChanges();
    httpTestingController.expectOne('/api/loans/active?librarianId=1').flush([]);
    fixture.detectChanges();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('h1')?.textContent).toContain('Welcome, Alex Morgan');
    expect(page.querySelector('#active-loans-heading')?.textContent).toContain('All active loans');
    expect(page.textContent).toContain('No active loans');
  });
});
