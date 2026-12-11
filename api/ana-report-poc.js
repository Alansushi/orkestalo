import { metric } from '@vercel/functions';
import { handleSchedule } from '@vercel/schedules';
import { sendAnaReportPreview } from '../src/server/measurement-client-report.js';

export const POST = handleSchedule(async metadata => {
  const started = performance.now();
  let outcome = 'error';
  try {
    const result = await sendAnaReportPreview(metadata.scheduledAt);
    if (!result.sent) {
      outcome = result.reason || 'not_sent';
      throw new Error(`Reporte de Ana no enviado: ${outcome}`);
    }
    outcome = 'sent';
    console.log(`POC de Ana enviado para el periodo ${result.period}`);
  } finally {
    metric('ana_report.preview_run', 1, { outcome });
    metric('ana_report.preview_duration_ms', performance.now() - started, { outcome });
  }
});
