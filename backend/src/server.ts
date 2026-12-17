import { createApp } from './app.js';
import { openDatabase } from './database/connection.js';

const port = Number(process.env['PORT'] ?? 3000);
const database = openDatabase();
const app = createApp(database);

app.listen(port, () => {
  console.log(`Backend server listening on http://localhost:${port}`);
});
