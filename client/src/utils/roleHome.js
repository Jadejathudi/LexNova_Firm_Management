// Where each role lands after login and when it opens a page it can't use.
export const ROLE_HOME = {
  managing_partner: '/crm',
  advisor: '/crm',
  senior_advocate: '/advocate-dashboard',
  junior_advocate: '/advocate-dashboard',
  billing: '/crm',
  reception: '/crm',
  judge: '/judge/dashboard',
  client: '/dashboard',
};

// Roles that can use chat. Billing and reception can't: the server refuses them.
export const CHAT_ROLES = ['managing_partner', 'advisor', 'senior_advocate', 'junior_advocate', 'judge', 'client'];

export function homeFor(role) {
  return ROLE_HOME[role] || '/dashboard';
}

// Roles allowed on each CRM page. Keep in sync with server role checks.
export const CRM_PAGE_ROLES = {
  '/crm': ['managing_partner', 'advisor', 'billing', 'reception'],
  '/crm/matters': ['managing_partner', 'advisor', 'senior_advocate', 'junior_advocate'],
  '/crm/cases': ['managing_partner', 'advisor', 'senior_advocate', 'junior_advocate', 'billing', 'reception'],
  '/crm/clients': ['managing_partner', 'advisor', 'senior_advocate', 'junior_advocate', 'reception'],
  '/crm/team': ['managing_partner', 'advisor'],
  '/crm/finance': ['managing_partner', 'billing'],
  '/crm/consultations': ['managing_partner', 'reception', 'advisor'],
  '/crm/bench': ['managing_partner', 'advisor', 'reception'],
};
