/**
 * The Daily scheduler (doc 18 §11, build plan step 2.7f): the next 30 Dailies at a glance. Plan
 * the days not picked yet in one go; open a day to see exactly its questions and swap one until
 * 22:00 WAT the day before.
 */
import Link from 'next/link';
import { routes, type AdminDailyCalendar, type AdminDailyDay } from '@sheyyousabi/shared-types';
import { AdminApiError, adminApi } from '../../../lib/api';
import { watDay } from '../../../lib/format';
import { DayRow, PlanForm } from './Forms';

// The console's one date format, with the weekday in front for a calendar (UX audit L51).
const weekday = (date: string) => watDay(date, { weekday: true });

function state(day: AdminDailyDay, today: string): { label: string; warn?: boolean } {
  if (!day.id) return { label: 'Not planned', warn: true };
  if (day.date === today) return { label: `Today · ${day.players.toLocaleString('en-NG')} played` };
  return day.editable ? { label: 'Open to swaps' } : { label: 'Fixed' };
}

export default async function DailyScheduler() {
  let calendar: AdminDailyCalendar;
  try {
    calendar = await adminApi<AdminDailyCalendar>(routes.admin.dailyCalendar());
  } catch (e) {
    return <p className="error">{e instanceof AdminApiError ? e.message : 'Could not load the Dailies.'}</p>;
  }
  const missing = calendar.days.filter((d) => !d.id).length;
  return (
    <>
      <div className="row spread">
        <div>
          <h1>Daily scheduler</h1>
          <p className="muted">
            The next 30 Dailies. {missing ? `${missing} not planned yet; ` : ''}Each day is fixed from 22:00
            WAT the day before.
          </p>
        </div>
      </div>
      <PlanForm missing={missing} />
      <section className="card">
        <table data-testid="daily-calendar">
          <thead>
            <tr>
              <th>Day</th>
              <th>Daily</th>
              <th>State</th>
              <th>Categories, easiest to the boss</th>
            </tr>
          </thead>
          <tbody>
            {calendar.days.map((day) => {
              const s = state(day, calendar.today);
              return (
                // The whole row opens the day, not only the date (UX audit L48).
                <DayRow key={day.date} href={day.id ? `/daily/${day.date}` : null} testId={`day-${day.date}`}>
                  <td>
                    {day.id ? (
                      <Link href={`/daily/${day.date}`}>{weekday(day.date)}</Link>
                    ) : (
                      weekday(day.date)
                    )}
                  </td>
                  <td>{day.id ? `#${day.id}` : '–'}</td>
                  <td>
                    <span className={s.warn ? 'badge warn' : day.editable ? 'badge' : 'badge off'}>
                      {s.label}
                    </span>
                  </td>
                  <td className="small">{day.questions.map((q) => q.category).join(' · ')}</td>
                </DayRow>
              );
            })}
          </tbody>
        </table>
      </section>
    </>
  );
}
