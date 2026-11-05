/** Staff roles in plain words (doc 18 §3), for the staff page. The API decides what each may do. */
import type { AdminRole } from '@sheyyousabi/shared-types';

export const ROLE_INFO: Record<AdminRole, { name: string; does: string }> = {
  owner: { name: 'Owner', does: 'Everything, including staff, money and data requests' },
  admin: { name: 'Admin', does: 'Everything except managing staff and erasing data' },
  editor: { name: 'Editor', does: 'Questions: edit, approve, publish, import, and question stats' },
  fact_checker: { name: 'Fact-checker', does: 'Questions: edit, approve or send back, but not publish' },
  writer: { name: 'Writer', does: 'Questions: writes and edits only their own' },
  support: { name: 'Support', does: 'Players: look them up, answer support, grant small amounts of coins' },
  moderator: { name: 'Moderator', does: 'Players: cheating and reports, party rooms, bans' },
  liveops: { name: 'LiveOps', does: 'The Daily, switches and game settings' },
  analyst: { name: 'Analyst', does: 'Analytics and segments, read-only' },
  growth: { name: 'Growth', does: 'Key numbers and segments' },
  finance: { name: 'Finance', does: 'Money: purchases and revenue' },
  dpo: { name: 'Data protection officer', does: 'Data requests and erasing player data' },
  engineer: { name: 'Engineer', does: 'Live numbers, switches and tech health' },
  sponsor_manager: { name: 'Sponsor manager', does: 'Sponsor packs (coming later)' },
  viewer: { name: 'Viewer', does: 'The overview, read-only' },
};

/** A role's plain name, e.g. "Fact-checker" for fact_checker, wherever staff see it (UX audit L38). */
export function roleName(role: string): string {
  return ROLE_INFO[role as AdminRole]?.name ?? role;
}
