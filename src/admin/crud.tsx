// Generic list / add / edit / delete screens for admin sections, driven by a small field definition.
import type { Hono } from 'hono';
import type { Child } from 'hono/jsx';
import type { Env } from '../env';
import type { AdminUser } from '../lib/auth';
import { AddNew, ListTable, Shell, type Column } from './shell';
import { normPhone } from '../lib/format';

export type Option = { value: string | number; label: string };
export type Field = {
  name: string; label: string;
  type: 'text' | 'textarea' | 'number' | 'money' | 'percent' | 'date' | 'time' | 'select' | 'checkbox' | 'email' | 'url' | 'tel' | 'photo';
  options?: Option[] | ((env: Env) => Promise<Option[]>);
  required?: boolean; help?: string; min?: number; max?: number; nullable?: boolean; rows?: number;
};
export type ListResult<T> = { rows: T[]; total: number };
export type Resource<T extends { id: number }> = {
  key: string; path: string; title: string; singular: string; table: string;
  list: (env: Env, o: { q: string; filter: string; limit: number; offset: number }) => Promise<ListResult<T>>;
  filters?: (env: Env, current: string) => Promise<{ label: string; key: string; count?: number }[]>;
  columns: Column<T>[];
  fields?: Field[];
  canCreate?: boolean; canDelete?: boolean; searchPlaceholder?: string; intro?: Child; empty?: string;
  defaults?: Record<string, unknown>;
  /** show the list as a photo grid instead of a table */
  gallery?: { img: (row: T) => string; title: (row: T) => Child; meta: (row: T) => Child };
  /** extra button at the top of the list (e.g. where to add new items from) */
  topAction?: { href: string; label: string };
  /** export button at the top of the list; given the current search and filter it returns its link */
  exportHref?: (q: string, filter: string) => string;
  /** extra columns written on insert (e.g. slug) */
  onInsert?: (v: Record<string, unknown>) => Record<string, unknown>;
  validate?: (v: Record<string, unknown>) => Record<string, string>;
  /** extra boxes beside an existing item's form (e.g. a customer's "Also booked as") */
  side?: (c: any, id: number) => Promise<Child>;
};

type Ctx = { Bindings: Env; Variables: { admin: AdminUser } };
const PER_PAGE = 20;

const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);
const FLASH: Record<string, string> = { saved: 'Saved.', created: 'Added.', deleted: 'Deleted.' };

async function opts(env: Env, f: Field): Promise<Option[]> {
  if (!f.options) return [];
  return typeof f.options === 'function' ? f.options(env) : f.options;
}

/** Turns the posted form into column values (money in dollars → cents, checkboxes → 0/1). */
function readForm(fields: Field[], body: Record<string, unknown>) {
  const v: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const f of fields) {
    const raw = typeof body[f.name] === 'string' ? (body[f.name] as string).trim() : '';
    if (f.type === 'checkbox') { v[f.name] = body[f.name] === 'on' ? 1 : 0; continue; }
    if (!raw) {
      if (f.required) errors[f.name] = 'Required.';
      v[f.name] = f.type === 'text' || f.type === 'textarea' || f.type === 'email' || f.type === 'url' || f.type === 'tel' ? (f.nullable ? null : '') : null;
      continue;
    }
    if (f.type === 'money') {
      const n = Number(raw.replace(/[$,\s]/g, ''));
      if (!Number.isFinite(n) || n < 0) errors[f.name] = 'Enter an amount like 350 or 49.50.';
      else v[f.name] = Math.round(n * 100);
    } else if (f.type === 'number' || f.type === 'percent') {
      const n = Number(raw);
      if (!Number.isInteger(n)) errors[f.name] = 'Enter a whole number.';
      else if (f.min != null && n < f.min) errors[f.name] = `At least ${f.min}.`;
      else if (f.max != null && n > f.max) errors[f.name] = `At most ${f.max}.`;
      else if (f.type === 'percent' && (n < 0 || n > 100)) errors[f.name] = 'Between 0 and 100.';
      else v[f.name] = n;
    } else if (f.type === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) errors[f.name] = 'Pick a date.'; else v[f.name] = raw;
    } else if (f.type === 'time') {
      if (!/^\d{2}:\d{2}$/.test(raw)) errors[f.name] = 'Pick a time.'; else v[f.name] = raw;
    } else if (f.type === 'email') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) errors[f.name] = 'Enter a valid email.'; else v[f.name] = raw.toLowerCase();
    } else if (f.type === 'photo') {
      // a photo from the Media library (the picker only offers photos that exist); empty = no photo
      if (!/^-?\d+$/.test(raw)) errors[f.name] = 'Choose a photo from the Media library.';
      else v[f.name] = Number(raw);
    } else if (f.type === 'tel') {
      // one standard form, "+12045550101", like the website's forms
      const p = normPhone(raw);
      if (!p) errors[f.name] = 'Please check the phone number. For a number outside Canada and the US, start with + and the country code.'; else v[f.name] = p;
    } else if (f.type === 'select') {
      v[f.name] = /^-?\d+$/.test(raw) ? Number(raw) : raw;
    } else {
      v[f.name] = raw.slice(0, f.type === 'textarea' ? 20000 : 300);
    }
  }
  return { v, errors };
}

function FieldInput({ f, value, options, error, photos }: { f: Field; value: unknown; options: Option[]; error?: string; photos?: Map<string, string> }) {
  const id = `f_${f.name}`;
  const display = f.type === 'money' && value != null && value !== '' ? (Number(value) / 100).toFixed(2).replace(/\.00$/, '') : value ?? '';
  let input: Child;
  if (f.type === 'photo') {
    const key = value != null && value !== '' ? photos?.get(String(value)) : undefined;
    input = (
      <span class="wpa-photo-field" data-photo-field>
        <input type="hidden" name={f.name} value={value == null ? '' : String(value)} />
        <img src={key ? `/media/${key}` : ''} alt="" hidden={!key} width="96" height="96" />
        <button type="button" class="wpa-btn-secondary" data-pick-photo>Change photo</button>
      </span>
    );
  } else if (f.type === 'textarea') input = <textarea id={id} name={f.name} rows={f.rows ?? 5}>{String(display)}</textarea>;
  else if (f.type === 'checkbox') input = <label class="wpa-check"><input type="checkbox" id={id} name={f.name} checked={!!value} /> {f.help ?? 'Yes'}</label>;
  else if (f.type === 'select') input = (
    <select id={id} name={f.name}>
      {!f.required && <option value="">— None —</option>}
      {options.map((o) => <option value={String(o.value)} selected={String(o.value) === String(value ?? '')}>{o.label}</option>)}
    </select>
  );
  // the phone box: a flag and +1 to start, any country, spaced as typed (public/js/phone-field.js)
  else if (f.type === 'tel') input = <span class="wpa-phone" data-phone-holder><input id={id} name={f.name} type="tel" value={String(display)} maxlength={40} autocomplete="off" inputmode="tel" data-phone-box /><script src="/js/phone-field.js" defer></script></span>;
  else {
    const type = f.type === 'money' || f.type === 'percent' ? 'text' : f.type;
    input = (
      <span class={f.type === 'money' ? 'wpa-money' : f.type === 'percent' ? 'wpa-percent' : ''}>
        <input id={id} name={f.name} type={type} value={String(display)} inputmode={f.type === 'money' ? 'decimal' : f.type === 'number' || f.type === 'percent' ? 'numeric' : undefined} min={f.min} max={f.max} />
      </span>
    );
  }
  return (
    <tr class={error ? 'has-error' : ''}>
      <th scope="row"><label for={id}>{f.label}{f.required && <span class="req"> *</span>}</label></th>
      <td>{input}{error && <p class="wpa-field-error">{error}</p>}{f.help && f.type !== 'checkbox' && <p class="description">{f.help}</p>}</td>
    </tr>
  );
}

export async function FormTable({ env, fields, values, errors, photos }: { env: Env; fields: Field[]; values: Record<string, unknown>; errors: Record<string, string>; photos?: Map<string, string> }) {
  const options = await Promise.all(fields.map((f) => opts(env, f)));
  return <table class="wpa-form-table"><tbody>{fields.map((f, i) => <FieldInput f={f} value={values[f.name]} options={options[i]} error={errors[f.name]} photos={photos} />)}</tbody></table>;
}

function Gallery<T extends { id: number }>({ r, rows, base, total, page }: { r: Resource<T>; rows: T[]; base: string; total: number; page: number }) {
  const g = r.gallery!;
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  return (
    <>
      <ul class="wpa-gallery">
        {rows.map((x, i) => (
          <li class="wpa-gallery-item">
            <a class="wpa-gallery-img" href={r.fields ? `/admin${base}/${x.id}` : undefined}><img src={g.img(x)} alt="" loading="lazy" /><span class="wpa-gallery-n">{(page - 1) * PER_PAGE + i + 1}</span></a>
            <div class="wpa-gallery-body">
              <strong>{g.title(x)}</strong>
              <div class="wpa-gallery-meta">{g.meta(x)}</div>
              <div class="wpa-gallery-actions">
                {r.fields && <a class="wpa-btn-small" href={`/admin${base}/${x.id}`}>Edit</a>}
                {r.canDelete && <form method="post" action={`/admin${base}/${x.id}/delete`} data-confirm={`Remove this ${r.singular}? This can’t be undone.`}><button class="wpa-btn-small is-danger">Remove</button></form>}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <div class="wpa-tablenav"><span class="wpa-items">{total} photo{total === 1 ? '' : 's'}</span>
        {pages > 1 && <span class="wpa-pager">{page > 1 ? <a href={`/admin${base}?paged=${page - 1}`}>‹</a> : <span>‹</span>}<span class="wpa-pager-cur">{page} of {pages}</span>{page < pages ? <a href={`/admin${base}?paged=${page + 1}`}>›</a> : <span>›</span>}</span>}
      </div>
    </>
  );
}

export function register<T extends { id: number }>(app: Hono<Ctx>, r: Resource<T>) {
  const base = `/${r.path}`;

  app.get(base, async (c) => {
    const page = Math.max(1, Number(c.req.query('paged') ?? 1) || 1);
    const q = (c.req.query('s') ?? '').trim().slice(0, 100);
    const filter = c.req.query('filter') ?? '';
    const { rows, total } = await r.list(c.env, { q, filter, limit: PER_PAGE, offset: (page - 1) * PER_PAGE });
    const filters = r.filters ? (await r.filters(c.env, filter)).map((f) => ({ label: f.label, count: f.count, href: `/admin${base}${f.key ? `?filter=${f.key}` : ''}`, current: f.key === filter })) : undefined;
    return html(c, (
      <Shell title={r.title} user={c.get('admin')} active={r.key} flash={FLASH[c.req.query('done') ?? '']}
        actions={<>{r.exportHref && <a class="wpa-btn-secondary" href={r.exportHref(q, filter)}>Export</a>}{r.canCreate && r.fields ? <AddNew href={`/admin${base}/new`} label={`Add ${r.singular}`} /> : r.topAction ? <AddNew href={r.topAction.href} label={r.topAction.label} /> : null}</>}>
        {r.intro && <div class="wpa-intro">{r.intro}</div>}
        {r.gallery && rows.length > 0 ? <Gallery r={r} rows={rows} base={base} total={total} page={page} /> : <ListTable rows={rows} columns={r.columns} total={total} page={page} perPage={PER_PAGE} baseHref={`/admin${base}${filter ? `?filter=${filter}` : ''}`}
          filters={filters} search={r.searchPlaceholder ? { name: 's', value: q, placeholder: r.searchPlaceholder } : undefined}
          editHref={r.fields ? (x) => `/admin${base}/${x.id}` : undefined} deleteAction={r.canDelete ? (x) => `/admin${base}/${x.id}/delete` : undefined} empty={r.empty}
          addHref={r.canCreate && r.fields ? `/admin${base}/new` : r.topAction?.href} addLabel={r.canCreate && r.fields ? `Add ${r.singular}` : r.topAction?.label} />}
      </Shell>
    ));
  });

  if (!r.fields) return;
  const fields = r.fields;

  const form = async (c: any, id: number | null, values: Record<string, unknown>, errors: Record<string, string> = {}, status = 200) => {
    const extra = id && r.side ? await r.side(c, id) : null;
    // the media-library picker (same window the page editor uses): photos for any 'photo' field
    const photos = fields.some((f) => f.type === 'photo')
      ? new Map<string, string>((await (c.env as Env).DB.prepare('SELECT id, COALESCE(thumb_key, r2_key) k FROM media ORDER BY id DESC LIMIT 500').all<{ id: number; k: string }>()).results.map((p) => [String(p.id), p.k] as [string, string]))
      : undefined;
    const photoList = photos ? [...photos.entries()].map(([mid, k]) => ({ id: Number(mid), k })) : [];
    return html(c, (
      <Shell title={id ? `Edit ${r.singular}` : `Add ${r.singular}`} user={c.get('admin')} active={r.key}
        actions={id && r.canCreate ? <AddNew href={`/admin${base}/new`} label={`Add ${r.singular}`} /> : undefined}>
        <p class="wpa-back"><a href={`/admin${base}`}>← Back to {r.title.toLowerCase()}</a></p>
        {Object.keys(errors).length > 0 && <div class="wpa-notice is-error" role="alert"><p>{errors._ ?? 'Please fix the highlighted fields.'}</p></div>}
        <div class="wpa-edit">
          <form method="post" action={id ? `/admin${base}/${id}` : `/admin${base}/new`} class="wpa-edit-main" novalidate>
            <div class="wpa-box"><div class="wpa-box-in">{await FormTable({ env: c.env, fields, values, errors, photos })}</div></div>
            <p><button class="wpa-btn-primary">{id ? 'Update' : `Add ${r.singular}`}</button></p>
          </form>
          {photos && (
            <dialog id="photo-dialog" class="wpa-dialog">
              <div class="wpa-dialog-head"><strong>Choose a photo</strong><button type="button" class="wpa-btn-secondary" data-close-dialog>Close</button></div>
              <div class="wpa-photos is-big">
                <button type="button" class="wpa-photo" data-photo-id=""><span class="wpa-photo-none">No photo</span></button>
                {photoList.map((ph) => <button type="button" class="wpa-photo" data-photo-id={String(ph.id)}><img src={`/media/${ph.k}`} alt="" loading="lazy" /></button>)}
              </div>
              <p class="description">To use a new photo, upload it first under Website → Media library.</p>
            </dialog>
          )}
          {id && (r.canDelete || extra) && (
            <aside class="wpa-edit-side">
              {extra}
              {r.canDelete && <div class="wpa-box"><h2 class="wpa-box-h">Delete</h2><div class="wpa-box-in">
                <form method="post" action={`/admin${base}/${id}/delete`} data-confirm={`Delete this ${r.singular}? This can’t be undone.`}><button class="wpa-btn-danger">Delete {r.singular}</button></form>
              </div></div>}
            </aside>
          )}
        </div>
      </Shell>
    ), status);
  };

  if (r.canCreate) {
    app.get(`${base}/new`, (c) => form(c, null, { ...(r.defaults ?? {}) }));
    app.post(`${base}/new`, async (c) => {
      const { v, errors } = readForm(fields, await c.req.parseBody());
      Object.assign(errors, r.validate?.(v) ?? {});
      if (Object.keys(errors).length) return form(c, null, v, errors, 400);
      const row = { ...v, ...(r.onInsert?.(v) ?? {}) };
      const cols = Object.keys(row);
      try {
        const res = await c.env.DB.prepare(`INSERT INTO ${r.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')}) RETURNING id`).bind(...cols.map((k) => row[k])).first<{ id: number }>();
        await audit(c, 'create', r.table, res?.id, v);
      } catch (e) { return form(c, null, v, { _: friendly(e) }, 400); }
      return c.redirect(`/admin${base}?done=created`);
    });
  }

  app.get(`${base}/:id{[0-9]+}`, async (c) => {
    const row = await c.env.DB.prepare(`SELECT * FROM ${r.table} WHERE id = ?`).bind(Number(c.req.param('id'))).first<Record<string, unknown>>();
    if (!row) return c.redirect(`/admin${base}`);
    return form(c, Number(c.req.param('id')), row);
  });
  app.post(`${base}/:id{[0-9]+}`, async (c) => {
    const id = Number(c.req.param('id'));
    const { v, errors } = readForm(fields, await c.req.parseBody());
    Object.assign(errors, r.validate?.(v) ?? {});
    if (Object.keys(errors).length) return form(c, id, v, errors, 400);
    const cols = Object.keys(v);
    try {
      await c.env.DB.prepare(`UPDATE ${r.table} SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...cols.map((k) => v[k]), id).run();
      await audit(c, 'update', r.table, id, v);
    } catch (e) { return form(c, id, v, { _: friendly(e) }, 400); }
    return c.redirect(`/admin${base}?done=saved`);
  });
  if (r.canDelete) {
    app.post(`${base}/:id{[0-9]+}/delete`, async (c) => {
      const id = Number(c.req.param('id'));
      try {
        await c.env.DB.prepare(`DELETE FROM ${r.table} WHERE id = ?`).bind(id).run();
        await audit(c, 'delete', r.table, id, {});
      } catch (e) {
        return html(c, <Shell title={r.title} user={c.get('admin')} active={r.key}>
          <div class="wpa-notice is-error"><p>This {r.singular} can’t be deleted because bookings or other records use it. Hide it or close it instead.</p></div>
          <p><a href={`/admin${base}/${id}`}>← Back</a></p>
        </Shell>, 409);
      }
      return c.redirect(`/admin${base}?done=deleted`);
    });
  }
}

function friendly(e: unknown) {
  const m = String((e as Error)?.message ?? e);
  if (/UNIQUE/i.test(m)) return 'Something with the same name, code or date already exists.';
  if (/CHECK/i.test(m)) return 'One of the values isn’t allowed — please check the fields.';
  if (/FOREIGN KEY/i.test(m)) return 'This is linked to other records and can’t be changed that way.';
  return 'Couldn’t save. Please try again.';
}

export async function audit(c: any, action: string, entity: string, id: unknown, detail: object) {
  await c.env.DB.prepare('INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?)')
    .bind(c.get('admin').email, action, entity, String(id ?? ''), JSON.stringify(detail)).run();
}

export const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item';
