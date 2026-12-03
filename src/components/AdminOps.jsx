// src/components/AdminOps.jsx
import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  UserPlus,
  Search,
  CheckCircle2,
  XCircle,
  Ban,
  RotateCcw,
  Copy,
  Check,
  Clock,
  KeyRound,
  Lock,
  X,
} from 'lucide-react';
import {
  fetchAllUsers,
  listAllUsers,
  approveUser,
  rejectUser,
  createUserWithTempPassword,
  suspendUser,
  reactivateUser,
} from '../services/authService';
import {
  listEnrollmentRequests,
  approveEnrollmentRequest,
  rejectEnrollmentRequest,
} from '../services/assignmentService';
import CrushDeleteButton from './CrushDeleteButton';

function generateTempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$';
  let out = '';
  for (let i = 0; i < 10; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export default function AdminOps() {
  const [users, setUsers] = useState(() => {
    try {
      return listAllUsers();
    } catch {
      return [];
    }
  });
  const [enrollmentRequests, setEnrollmentRequests] = useState([]);

  useEffect(() => {
    let active = true;
    fetchAllUsers()
      .then((list) => {
        if (active && Array.isArray(list)) setUsers(list);
      })
      .catch(() => {});
    listEnrollmentRequests({ status: 'requested' })
      .then((reqs) => {
        if (active && Array.isArray(reqs)) setEnrollmentRequests(reqs);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  const [toast, setToast] = useState('');

  // Create User Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState('student');
  const [tempPassword, setTempPassword] = useState(() => generateTempPassword());
  const [createdCredentials, setCreatedCredentials] = useState(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [formError, setFormError] = useState('');

  // Suspension Modal State
  const [suspendTarget, setSuspendTarget] = useState(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [suspendError, setSuspendError] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  const pendingUsers = users.filter((u) => u.status === 'pending');
  const filteredDirectory = users.filter((u) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      u.name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q) ||
      u.status.toLowerCase().includes(q)
    );
  });

  const handleApprove = async (userId, name) => {
    const updated = await approveUser(userId);
    setUsers(updated);
    showToast(`Approved access for ${name}.`);
  };

  const handleReject = async (userId, name) => {
    const updated = await rejectUser(userId);
    setUsers(updated);
    showToast(`Rejected access request for ${name}.`);
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setFormError('');
    const res = await createUserWithTempPassword({
      name: newName,
      email: newEmail,
      role: newRole,
      tempPassword,
    });
    if (!res.ok) {
      setFormError(res.error || 'Could not create user.');
      return;
    }
    setUsers(res.users);
    setCreatedCredentials({
      name: res.user.name,
      email: res.user.email,
      role: res.user.role,
      tempPassword,
    });
    setNewName('');
    setNewEmail('');
  };

  const handleCopyCredentials = () => {
    if (!createdCredentials) return;
    const text = `cogniraAI Credentials\nName: ${createdCredentials.name}\nEmail: ${createdCredentials.email}\nRole: ${createdCredentials.role}\nTemporary Password: ${createdCredentials.tempPassword}\n(Password change required on first login)`;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedCreds(true);
    setTimeout(() => setCopiedCreds(false), 2000);
  };

  const handleConfirmSuspend = async (e) => {
    e.preventDefault();
    setSuspendError('');
    if (!suspendTarget) return;
    const res = await suspendUser(suspendTarget.id, suspendReason);
    if (!res.ok) {
      setSuspendError(res.error || 'Could not suspend user.');
      return;
    }
    setUsers(res.users);
    showToast(`Suspended ${suspendTarget.name}.`);
    setSuspendTarget(null);
    setSuspendReason('');
  };

  const handleReactivate = async (user) => {
    const res = await reactivateUser(user.id);
    if (res.ok) {
      setUsers(res.users);
      showToast(`Reactivated ${user.name}.`);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6 text-slate-900 dark:text-slate-100">
      {toast && (
        <div
          role="status"
          className="fixed top-16 right-6 z-50 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-500/40 text-slate-900 dark:text-slate-100 px-4 py-2.5 rounded-2xl shadow-xl text-xs font-semibold flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            <ShieldCheck className="w-4 h-4" />
            <span>Admin User Governance Console</span>
          </div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
            Access Control, Approvals &amp; Provisioning
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>
              Integrity Lock: Student growth %, passive completion, and quiz mastery telemetry are read-only and cannot be modified by Admins.
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setCreatedCredentials(null);
            setFormError('');
            setTempPassword(generateTempPassword());
            setShowCreateModal(true);
          }}
          className="shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white text-xs font-bold transition-colors cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          <span>Create User</span>
        </button>
      </div>

      {/* Pending Access Requests Queue */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-500 dark:text-amber-400" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              Pending Access Requests ({pendingUsers.length})
            </h2>
          </div>
        </div>

        {pendingUsers.length === 0 ? (
          <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
            No pending access requests at this time.
          </div>
        ) : (
          <div className="space-y-3">
            {pendingUsers.map((u) => (
              <div
                key={u.id}
                data-crush-source
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">{u.name}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30">
                      {u.role}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {u.email} • Requested {new Date(u.createdAt).toLocaleString()}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleApprove(u.id, u.name)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Approve</span>
                  </button>
                  <CrushDeleteButton
                    previewTitle={u.name}
                    onDelete={() => handleReject(u.id, u.name)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-bold cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </CrushDeleteButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Course Enrollment Requests Queue */}
      {enrollmentRequests.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm">
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
            Course Enrollment Requests ({enrollmentRequests.length})
          </h2>
          <div className="space-y-3">
            {enrollmentRequests.map((req) => (
              <div
                key={req.id}
                data-crush-source
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div>
                  <p className="font-bold text-slate-900 dark:text-slate-100">
                    {req.studentName} <span className="text-slate-500 dark:text-slate-400 font-normal">({req.studentEmail})</span>
                  </p>
                  <p className="text-indigo-600 dark:text-indigo-400 font-semibold mt-0.5">
                    Requested Course: {req.courseTitle}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      await approveEnrollmentRequest({ requestId: req.id, approvedBy: 'Admin' });
                      setEnrollmentRequests((prev) => prev.filter((r) => r.id !== req.id));
                      showToast(`Approved & assigned ${req.courseTitle} to ${req.studentName}.`);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-bold cursor-pointer"
                  >
                    Approve &amp; Assign
                  </button>
                  <CrushDeleteButton
                    previewTitle={req.studentName}
                    onDelete={async () => {
                      await rejectEnrollmentRequest({ requestId: req.id });
                      setEnrollmentRequests((prev) => prev.filter((r) => r.id !== req.id));
                    }}
                    className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 font-bold cursor-pointer"
                  >
                    Reject
                  </CrushDeleteButton>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* User Directory & Account Suspension */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
            User Directory ({filteredDirectory.length})
          </h2>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, email, role, status..."
              aria-label="Search user directory"
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-3 pr-4 font-semibold">User</th>
                <th className="py-3 px-4 font-semibold">Role</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 pl-4 font-semibold text-right">Governance Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80 text-xs">
              {filteredDirectory.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors">
                  <td className="py-3.5 pr-4">
                    <p className="font-bold text-slate-900 dark:text-slate-100">{u.name}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{u.email}</p>
                    {u.status === 'suspended' && u.suspensionReason && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-0.5">
                        Reason: {u.suspensionReason}
                      </p>
                    )}
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30">
                      {u.role}
                    </span>
                  </td>
                  <td className="py-3.5 px-4">
                    {u.status === 'active' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                        Active
                        {u.mustChangePassword && ' (Temp PW)'}
                      </span>
                    ) : u.status === 'pending' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-500/30">
                        Pending
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30">
                        Suspended
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 pl-4 text-right">
                    {u.status === 'suspended' ? (
                      <button
                        type="button"
                        onClick={() => handleReactivate(u)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reactivate</span>
                      </button>
                    ) : u.status === 'active' && u.role !== 'admin' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSuspendTarget(u);
                          setSuspendReason('');
                          setSuspendError('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-bold cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Suspend</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Create User with Temporary Password Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-bold text-sm">
                <KeyRound className="w-4 h-4" />
                <span>Create User with Temporary Password</span>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Close create user modal"
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createdCredentials ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 space-y-2 text-xs">
                  <p className="font-bold text-emerald-700 dark:text-emerald-400">
                    User Provisioned (Password Reset Required on Login)
                  </p>
                  <p className="text-slate-800 dark:text-slate-200">
                    <strong>Email:</strong> {createdCredentials.email}
                  </p>
                  <p className="text-slate-800 dark:text-slate-200">
                    <strong>Role:</strong> {createdCredentials.role}
                  </p>
                  <p className="text-slate-800 dark:text-slate-200 font-mono">
                    <strong>Temporary Password:</strong> {createdCredentials.tempPassword}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyCredentials}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white text-xs font-bold cursor-pointer"
                  >
                    {copiedCreds ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCreds ? 'Copied!' : 'Copy Credentials'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateUser} className="space-y-3">
                {formError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400 font-semibold">{formError}</p>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Maya Patel"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="maya@cognira.ai"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Role</label>
                  <select
                    aria-label="Provisioned User Role"
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="student">Student</option>
                    <option value="teacher">Teacher</option>
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Temporary Password
                    </label>
                    <button
                      type="button"
                      onClick={() => setTempPassword(generateTempPassword())}
                      className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:text-indigo-500 dark:hover:text-indigo-300 font-semibold cursor-pointer"
                    >
                      Generate New
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    value={tempPassword}
                    onChange={(e) => setTempPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white text-xs font-bold cursor-pointer"
                >
                  Provision Account
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Suspend Account Modal */}
      {suspendTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmSuspend}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-rose-600 dark:text-rose-400">
              Suspend Account: {suspendTarget.name}
            </h3>
            {suspendError && (
              <p className="text-xs text-rose-600 dark:text-rose-300 font-semibold">{suspendError}</p>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Required Suspension Reason
              </label>
              <textarea
                required
                rows={3}
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="Enter policy or access reason..."
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSuspendTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Confirm Suspend
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
