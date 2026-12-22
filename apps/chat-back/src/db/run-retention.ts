import { closeDatabase } from './client.js';
import { retainWidgetData } from './retention.js';

try {
  const apply = process.argv.slice(2).join(' ') === '--apply';
  const days = Number(process.env.WIDGET_RETENTION_DAYS);
  const counts = await retainWidgetData(days, apply);
  console.log(
    JSON.stringify({ event: 'widget.retention', apply, days, counts }),
  );
} catch {
  console.error('widget.retention_failed');
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
