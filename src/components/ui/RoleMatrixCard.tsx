import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { API_RBAC_MATRIX, SCREEN_RBAC_MATRIX } from '../../lib/rbac';
import type { UserRole } from '../../types';

interface RoleMatrixCardProps {
  currentRole?: UserRole;
}

const ROLE_COLUMNS: { id: UserRole; label: string }[] = [
  { id: 'owner', label: 'Owner' },
  { id: 'manager', label: 'Manager' },
  { id: 'staff', label: 'Staff' },
];

export function RoleMatrixCard({ currentRole = 'staff' }: RoleMatrixCardProps) {
  const [selectedRole, setSelectedRole] = useState<UserRole>(currentRole);

  return (
    <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] overflow-hidden">
      <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584] shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              Role access matrix (8 screens &amp; API)
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Enforced across UI controls, Express API endpoints, and Firestore security rules. Your role:{' '}
              <span className="font-medium capitalize text-neutral-900 dark:text-neutral-100">
                {currentRole}
              </span>
            </p>
          </div>
        </div>

        <div className="inline-flex p-1 rounded-lg bg-neutral-100 dark:bg-neutral-900 self-start shrink-0">
          {ROLE_COLUMNS.map((col) => (
            <button
              key={col.id}
              type="button"
              onClick={() => setSelectedRole(col.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                selectedRole === col.id
                  ? 'bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
              }`}
            >
              {col.label}
              {col.id === currentRole ? ' (You)' : ''}
            </button>
          ))}
        </div>
      </div>

      {/* Screen Matrix Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[640px]">
          <thead>
            <tr className="border-b border-neutral-100 dark:border-neutral-800 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              <th className="py-2.5 px-5 w-36">Screen</th>
              {ROLE_COLUMNS.map((col) => (
                <th
                  key={col.id}
                  className={`py-2.5 px-3 w-28 ${
                    col.id === selectedRole
                      ? 'text-[#0e6f4e] dark:text-[#2bb584] font-semibold'
                      : ''
                  }`}
                >
                  {col.label}
                </th>
              ))}
              <th className="py-2.5 px-5">
                {ROLE_COLUMNS.find((c) => c.id === selectedRole)?.label} permissions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80 text-xs">
            {SCREEN_RBAC_MATRIX.map((row) => {
              const activePolicy = row.roles[selectedRole];
              return (
                <tr key={row.screen} className="align-top">
                  <td className="py-3 px-5">
                    <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                      {row.label}
                    </div>
                    <div className="text-[11px] text-neutral-400 capitalize">
                      {row.category}
                    </div>
                  </td>
                  {ROLE_COLUMNS.map((col) => {
                    const policy = row.roles[col.id];
                    const highlighted = col.id === selectedRole;
                    return (
                      <td
                        key={col.id}
                        className={`py-3 px-3 font-medium whitespace-nowrap ${
                          highlighted ? 'bg-[#0e6f4e]/4 dark:bg-[#2bb584]/6' : ''
                        }`}
                      >
                        <span
                          className={
                            policy.access === 'full'
                              ? 'text-[#0e6f4e] dark:text-[#2bb584]'
                              : 'text-amber-700 dark:text-amber-400'
                          }
                        >
                          {policy.access === 'full' ? 'Full' : 'Limited'}
                        </span>
                      </td>
                    );
                  })}
                  <td className="py-3 px-5 space-y-1">
                    <div className="text-neutral-800 dark:text-neutral-200 font-medium">
                      {activePolicy.summary}
                    </div>
                    {activePolicy.restrictions.length > 0 && (
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        Restricted: {activePolicy.restrictions.join(' · ')}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Backend API Routes Row */}
      <div className="px-5 py-4 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-[#0d1110]/50 space-y-2.5">
        <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
          Verified API route access
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {API_RBAC_MATRIX.map((api) => {
            const allowedForSelected = api.allowedRoles.includes(selectedRole);
            return (
              <div
                key={api.id}
                className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-3 text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                    {api.path}
                  </span>
                  <span
                    className={`text-[11px] font-medium shrink-0 ${
                      allowedForSelected
                        ? 'text-[#0e6f4e] dark:text-[#2bb584]'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {allowedForSelected ? 'Allowed' : 'Blocked'}
                  </span>
                </div>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  {api.label} · {api.allowedRoles.map((r) => r.charAt(0).toUpperCase() + r.slice(1)).join(', ')}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
