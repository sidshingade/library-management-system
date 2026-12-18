# Library Management System

A full-stack library application for browsing a book catalogue and managing member loans, return requests, and completed-loan history.

## Overview

The Library Management System provides separate demonstration dashboards for members and librarians. Members can search the catalogue, borrow available books, track active loans, request returns, and review completed loans. Librarians can review all active loans, see member return requests, and confirm books that have physically been returned.

The frontend is an Angular single-page application. Its Express API stores application data in SQLite through `better-sqlite3`.

## Features

- Browse books and search by title or author.
- Borrow an available book.
- Limit each member to three active loans.
- Set a fourteen-day borrowing period.
- Calculate overdue status from the due date.
- Allow members to request a return.
- Allow librarians to confirm a physical return or record a walk-in return.
- Show completed loans in a member's loan history.
- Provide librarians with an active-loan dashboard.
- List pending member return requests for librarians.
- Update loan records and book availability transactionally when borrowing and confirming returns.

## Technology Stack

| Area | Technology |
|---|---|
| Frontend | Angular 19, TypeScript, RxJS |
| Backend | Node.js, Express 5, TypeScript |
| Database | SQLite with `better-sqlite3` |
| Backend tests | Node.js built-in test runner (`node:test`), executed with `tsx` |
| Frontend tests | Jasmine and Karma through Angular CLI |

## Project Structure

Generated folders such as `node_modules`, `dist`, and Angular's build cache are omitted.

```text
.
|-- .gitignore
|-- README.md
|-- backend/
|   |-- package.json
|   |-- package-lock.json
|   |-- scripts/
|   |   `-- seed.ts
|   |-- src/
|   |   |-- app.ts
|   |   |-- server.ts
|   |   |-- controllers/
|   |   |-- database/
|   |   |   |-- connection.ts
|   |   |   |-- migrations.ts
|   |   |   `-- schema.ts
|   |   |-- routes/
|   |   `-- services/
|   |-- tests/
|   `-- tsconfig.json
`-- frontend/
    |-- angular.json
    |-- package.json
    |-- package-lock.json
    |-- proxy.conf.json
    |-- public/
    |-- src/
    |   |-- app/
    |   |-- index.html
    |   |-- main.ts
    |   `-- styles.css
    |-- tsconfig.json
    |-- tsconfig.app.json
    `-- tsconfig.spec.json
```

The SQLite file is created at `backend/data/library.sqlite` when the database is initialized. Database files are ignored by Git.

## Prerequisites

- **Node.js:** Node 20.11.1 or newer in the Node 20 line, or Node 22. These versions satisfy the locked `better-sqlite3` and Angular 19 engine requirements.
- **npm:** Installed with Node.js.
- **Git:** Required to clone the repository.

## Installation and Setup

Clone the repository, replacing the example account, repository, and directory with the actual GitHub values:

```powershell
git clone https://github.com/YOUR-ACCOUNT/YOUR-REPOSITORY.git
cd YOUR-REPOSITORY
```

Install each package's dependencies from its lockfile:

```powershell
cd backend
npm ci
cd ..\frontend
npm ci
cd ..
```

The backend creates the `backend/data` directory, SQLite database, tables, and any required migration when it initializes. To load the demonstration books and users, run the seed script from the backend directory:

```powershell
cd backend
npm run seed
```

Seeding is safe to repeat. It inserts missing records and leaves existing records as they are; it does not reset loan or availability data.

## Running the Application

Run the backend and frontend in separate terminals. From the repository root, start the backend in the first terminal:

```powershell
cd backend
npm run dev
```

Start the Angular development server in a second terminal:

```powershell
cd frontend
npm start
```

Open [http://localhost:4200](http://localhost:4200). The backend listens on port `3000` by default. The frontend's development server proxies `/api` requests to the backend.

For a compiled backend run, build it first and then start it:

```powershell
cd backend
npm run build
npm start
```

The frontend production build is generated under `frontend/dist`:

```powershell
cd frontend
npm run build
```

## Mock Users

| ID | Name | Role |
|---:|---|---|
| 1 | Alex Morgan | Librarian |
| 2 | Sam Carter | Member |
| 3 | Jamie Wilson | Member |

These seeded users are demonstration records selected in the frontend. They are not authenticated accounts.

## API Documentation

All API paths are prefixed with `/api`.

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Returns backend health status. |
| `GET` | `/api/books` | Lists all books. |
| `GET` | `/api/books?search={term}` | Searches book titles and authors with a partial, case-insensitive match. |
| `POST` | `/api/loans` | Borrows a book. Request body: `{"bookId": 1, "memberId": 2}`. |
| `GET` | `/api/loans/my/:userId` | Lists the specified member's active loans. |
| `GET` | `/api/loans/history/:userId` | Lists the specified member's completed loans, newest return first. |
| `GET` | `/api/loans/active?librarianId={id}` | Lists all active loans for a librarian. |
| `GET` | `/api/loans/return-requests?librarianId={id}` | Lists active loans with pending member return requests. |
| `POST` | `/api/loans/:loanId/request-return` | Records a member return request. Body: `{"memberId": 2}`. |
| `POST` | `/api/loans/:loanId/return-by-librarian` | Confirms a return or records a walk-in return. Body: `{"librarianId": 1}`. |

IDs in the path and query parameters are validated by the API. Member history and active-loan endpoints check that the supplied user has the member role. Librarian listing and return endpoints check for the librarian role. The `GET /api/loans/my` path without a user ID returns HTTP 400 and directs the caller to supply the path parameter.

## Business Rules

- A member may have at most three active loans.
- A loan's due date is fourteen days after its backend-generated borrowing date.
- Loan dates are stored as UTC ISO timestamps.
- Book availability is decremented in the borrowing transaction and incremented in the librarian return-confirmation transaction.
- A member requests a return; the request does not complete the loan or increase availability.
- A librarian confirms the physical return. Confirmation marks the loan completed and restores one copy atomically.
- Completed loans appear in member history; active loans are excluded.
- Backend role checks use the supplied demonstration user IDs.

## Database Design

The database contains three tables:

| Table | Purpose and key fields |
|---|---|
| `books` | Book catalogue. `id` is the primary key; `title`, `author`, `total_copies`, and `available_copies` describe the catalogue entry. Constraints require a positive total and availability between zero and the total. |
| `users` | Demonstration users. `id` is the primary key; `name` and `role` are stored, with role restricted to `member` or `librarian`. |
| `loans` | Borrowing records. `id` is the primary key; `book_id` references `books.id` and `member_id` references `users.id`. UTC timestamps track `borrowed_at`, `due_date`, optional `return_requested_at`, and optional `returned_at`. |

SQLite foreign-key enforcement is enabled by the backend connection. Schema creation is kept in `backend/src/database/schema.ts`. The migration in `backend/src/database/migrations.ts` adds the nullable `return_requested_at` column to an existing `loans` table when it is missing; new databases get the column directly from the schema.

## Testing

Run the backend tests from `backend`:

```powershell
cd backend
npm test
```

The backend suite currently contains **54 tests**. It uses Node's built-in test runner through `tsx` and isolated SQLite databases.

Run frontend tests from `frontend` in single-run ChromeHeadless mode:

```powershell
cd frontend
npx ng test --no-watch --browsers=ChromeHeadless --progress=false
```

The frontend suite currently contains **12 specs** and uses Jasmine and Karma.

Build commands:

```powershell
cd backend
npm run build

cd ..\frontend
npm run build
```

## Configuration

- `PORT` optionally sets the backend listening port; the default is `3000`.
- The SQLite database path is fixed to `backend/data/library.sqlite` when commands run from the backend directory. There is no database-path environment variable.
- `frontend/proxy.conf.json` forwards `/api` to `http://localhost:3000` during Angular development.
- If `PORT` is changed, update the proxy target in `frontend/proxy.conf.json` to the same port.

## Important Security Note

The user selector and seeded user IDs are for demonstration only. The application does not implement real authentication or authenticated authorization; request callers can supply user IDs. The current role checks are not sufficient for production security. Treat this as a learning and portfolio project, not a production-ready authorization system.

## Future Improvements

Potential future work, not currently implemented, includes:

- Add authentication and enforce authorization using authenticated identities.
- Add librarian and member management workflows.
- Add pagination for catalogue and loan lists.
- Add deployment configuration and production hosting.

## Author

This project was developed as a software engineering internship assignment.
