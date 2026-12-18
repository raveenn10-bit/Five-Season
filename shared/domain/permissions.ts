export type Role = 'owner' | 'manager' | 'receptionist' | 'cashier' | 'stylist' | 'accountant';

export const PERMISSIONS = [
  'dashboard.view',
  'finance.view',
  'appointments.view_all',
  'appointments.manage',
  'appointments.view_own',
  'appointments.progress_own',
  'customers.view',
  'customers.manage',
  'customers.merge',
  'pos.checkout',
  'payments.refund',
  'payments.void',
  'discounts.manual',
  'catalog.manage',
  'pricing.manage',
  'staff.manage',
  'commission.manage',
  'commission.approve',
  'payroll.manage',
  'payroll.approve',
  'expenses.manage',
  'accounting.view',
  'accounting.close_day',
  'loyalty.adjust',
  'sms.manage',
  'calendar.manage',
  'cms.manage',
  'settings.manage',
  'audit.view',
  'users.manage',
  'inventory.manage',
  'self.earnings',
  'self.attendance',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL = [...PERMISSIONS] as Permission[];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  owner: ALL,
  manager: ALL.filter((p) => !['users.manage', 'payroll.approve', 'settings.manage'].includes(p)),
  receptionist: [
    'dashboard.view',
    'appointments.view_all',
    'appointments.manage',
    'customers.view',
    'customers.manage',
    'pos.checkout',
    'self.attendance',
  ],
  cashier: ['appointments.view_all', 'customers.view', 'pos.checkout', 'accounting.close_day', 'self.attendance'],
  stylist: ['appointments.view_own', 'appointments.progress_own', 'self.earnings', 'self.attendance'],
  accountant: [
    'dashboard.view',
    'finance.view',
    'accounting.view',
    'accounting.close_day',
    'expenses.manage',
    'payroll.manage',
    'commission.approve',
    'customers.view',
    'audit.view',
  ],
};

export function permissionsFor(roles: Role[]): Set<Permission> {
  return new Set(roles.flatMap((r) => ROLE_PERMISSIONS[r] ?? []));
}

export function can(roles: Role[], perm: Permission): boolean {
  return permissionsFor(roles).has(perm);
}
