/**
 * Staff and roles (doc 18 §3): owners add staff and grant roles. Owner, admin, finance and DPO
 * need a second owner's approval before they work, and nobody approves their own grant.
 */
import type { AdminProfile, AdminStaffResponse } from '@sheyyousabi/shared-types';
import { PRIVILEGED_ROLES } from '@sheyyousabi/shared-types';
import { AdminApiError, adminApi } from '../../../lib/api';
import { categoryChoices } from '../../../lib/categories';
import { watDateTime } from '../../../lib/format';
import { ROLE_INFO } from '../../../lib/roles';
import { AddStaffForm, CategoriesForm, GrantActions, GrantRoleForm } from './StaffForms';

export default async function Staff() {
  let data: AdminStaffResponse;
  let me: AdminProfile;
  try {
    [data, me] = await Promise.all([
      adminApi<AdminStaffResponse>('/admin/staff'),
      adminApi<AdminProfile>('/admin/me'),
    ]);
  } catch (e) {
    return (
      <p className="error">{e instanceof AdminApiError ? e.message : 'Could not load the staff list.'}</p>
    );
  }
  const categories = await categoryChoices();
  return (
    <>
      <h1>Staff and roles</h1>
      <section className="card">
        <h2>Add someone</h2>
        <p className="muted small">
          They sign in with this Google account. Leavers lose access by removing their roles.
        </p>
        <AddStaffForm categories={categories} />
      </section>
      {data.staff.map((member) => (
        <section key={member.id} className="card" data-testid={`staff-${member.email}`}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <h2>{member.name}</h2>
              <span className="muted">
                {member.email} · last signed in {watDateTime(member.last_login_at)}
              </span>
            </div>
            <span className={member.status === 'active' ? 'badge' : 'badge off'}>{member.status}</span>
          </div>
          <div className="stack">
            <h3 className="small-heading">Roles</h3>
            {member.grants.length === 0 ? (
              <p className="muted small">No roles: they can't open anything.</p>
            ) : null}
            {member.grants.map((grant) => (
              <div key={grant.role} className="role-row" data-testid={`grant-${member.email}-${grant.role}`}>
                <div className="role-info">
                  <strong>{ROLE_INFO[grant.role].name}</strong>{' '}
                  <span className="mono muted small">{grant.role}</span>
                  <div className="muted small">{ROLE_INFO[grant.role].does}</div>
                  <div className="small">
                    {grant.active ? (
                      <span className="badge">active</span>
                    ) : (
                      <span className="badge warn">waiting for a second owner</span>
                    )}
                    {grant.expires_at ? (
                      <span className="muted"> · ends {watDateTime(grant.expires_at)}</span>
                    ) : null}
                  </div>
                </div>
                <GrantActions
                  id={member.id}
                  name={member.name}
                  role={grant.role}
                  roleName={ROLE_INFO[grant.role].name}
                  privileged={PRIVILEGED_ROLES.includes(grant.role)}
                  canApprove={
                    !grant.active &&
                    PRIVILEGED_ROLES.includes(grant.role) &&
                    !grant.approved_by &&
                    grant.granted_by !== me.id &&
                    member.id !== me.id
                  }
                />
              </div>
            ))}
          </div>
          <GrantRoleForm id={member.id} has={member.grants.map((g) => g.role)} />
          <CategoriesForm id={member.id} current={member.categories} categories={categories} />
        </section>
      ))}
    </>
  );
}
