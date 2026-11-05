/** A dashboard's numbers as CSV (step 2.7r), with the same filters and a reason; the API logs it. */
import { NextResponse, type NextRequest } from 'next/server';
import { routes } from '@sheyyousabi/shared-types';
import { AdminApiError, adminText } from '../../../../lib/api';

export async function GET(request: NextRequest) {
  const params = new URLSearchParams(request.nextUrl.searchParams);
  const board = params.get('board') ?? 'engagement';
  params.delete('board');
  try {
    const csv = await adminText(routes.admin.analyticsExport(board, params.toString()));
    return new NextResponse(csv, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="sheyyousabi-${board.replace(/[^a-z]/g, '')}.csv"`,
        'cache-control': 'no-store',
      },
    });
  } catch (e) {
    // Back to the dashboard with the reason, not a page of raw JSON.
    const back = new URL('/analytics', request.nextUrl);
    for (const [key, value] of params) if (key !== 'reason') back.searchParams.set(key, value);
    back.searchParams.set('board', board);
    back.searchParams.set(
      'export_error',
      e instanceof AdminApiError ? e.message : 'The download did not work.',
    );
    return NextResponse.redirect(back, 303);
  }
}
