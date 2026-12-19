import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSite, forOwner, industryFor } from '../src/server/measurement-insights.js';
import { weeklyPeriod, buildWeeklyReport, siteReport, weeklyReportHtml } from '../src/server/measurement-report.js';

const week = (visits, extra = {}) => ({ label: 'x', visits, contactClicks: 0, agendaClicks: 0, formSubmits: 0, bookings: 0, payments: 0, appointments: 0, ...extra });

test('a silent collector raises an internal alert that owners never see', () => {
  const result = analyzeSite({ industry: 'industrial', weeks: [week(0), week(0), week(6), week(0)], sources: [], placements: [], devices: [], lastActivity: '2026-12-06', periodEnd: '2026-12-21' });
  assert.equal(result.insights[0].tone, 'alert');
  assert.match(result.insights[0].text, /6 dic/);
  assert.equal(result.actions[0].audience, 'internal');
  assert.equal(forOwner(result.actions).length, 0);
  assert.equal(forOwner(result.insights).some(item => item.audience === 'internal'), false);
});

test('clinic with many agenda clicks and few bookings gets a booking-flow action', () => {
  const weeks = [week(12, { agendaClicks: 5 }), week(12, { agendaClicks: 5, bookings: 1 }), week(12, { agendaClicks: 5 }), week(11, { agendaClicks: 4, bookings: 1 })];
  const result = analyzeSite({ industry: 'consultorio', weeks, sources: [{ source: 'instagram', visits: 30 }, { source: 'directo', visits: 17 }], placements: [], devices: [], lastActivity: '2026-12-13', periodEnd: '2026-12-14' });
  assert.ok(result.insights.some(item => /19 clics en Agendar, 2 reservas/.test(item.title)));
  assert.ok(result.actions.some(item => /flujo de agenda/.test(item.title)));
  assert.ok(result.actions.some(item => /Google/.test(item.title)), 'sin tráfico de Google sugiere búsquedas locales');
});

test('trend compares four weeks against the four before, not a single week', () => {
  const result = analyzeSite({ industry: 'consultorio', weeks: [week(10), week(10), week(10), week(10), week(4), week(4), week(5), week(5)], sources: [], placements: [], devices: [], lastActivity: '2026-12-13', periodEnd: '2026-12-14' });
  assert.ok(result.insights.some(item => /Visitas a la baja: -55 %/.test(item.title)));
});

test('industry comes from the site slug with a general fallback', () => {
  assert.equal(industryFor('dra-ana-mora'), 'consultorio');
  assert.equal(industryFor('engranes-cami'), 'industrial');
  assert.equal(industryFor('nuevo'), 'general');
});

test('owner report contains one site, charts, and no internal notes or other sites', () => {
  const period = weeklyPeriod(new Date('2026-12-14T15:00:00Z'));
  const sites = [{ id: 'ana', slug: 'dra-ana-mora', name: 'Dra. Ana' }, { id: 'cami', slug: 'engranes-cami', name: 'CAMI' }];
  const history = [{ site_id: 'ana', day: '2026-12-08', visits: 12, contact_clicks: 1, form_submits: 0 }, { site_id: 'cami', day: '2026-11-20', visits: 3, contact_clicks: 0, form_submits: 0 }];
  const report = buildWeeklyReport(period, sites, history.filter(row => row.day >= period.start), [], [], [], [], [], { history, devices: [{ site_id: 'ana', day: '2026-12-08', device: 'mobile', visits: 12, agenda_clicks: 4 }], conversions: [], sources4: [], actions: [] });
  assert.equal(report.sites[0].weeks.at(-1).agendaClicks, 4);
  assert.equal(report.sites[0].weeks.at(-1).visits, 12);
  assert.match(weeklyReportHtml(report), /Verificar el colector/);
  const owner = siteReport(report, 'dra-ana-mora');
  assert.match(owner.subject, /Dra\. Ana · Reporte semanal/);
  assert.match(owner.html, /Visitas por semana/);
  assert.doesNotMatch(owner.html, /CAMI|Verificar el colector|Semáforo/);
  assert.equal(siteReport(report, 'nadie'), null);
});
