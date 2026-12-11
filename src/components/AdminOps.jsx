import ActionOverflowMenu from './ActionOverflowMenu';
import SupportDesk from './SupportDesk';
import LecturePreviewModal from './LecturePreviewModal';
import { LifeBuoy, Users, ClipboardCheck, Network, Trash2, Settings2, Menu } from 'lucide-react';
import AssessmentActivityReview from './AssessmentActivityReview';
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
  FileSpreadsheet,
  Award,
  Megaphone,
  History,
  MessageSquareOff,
} from 'lucide-react';
import {
  fetchAllUsers,
  getCurrentSession,
  listAllUsers,
  approveUser,
  rejectUser,
  canDeleteUserAccount,
  deleteUserAccount,
  createUserWithTempPassword,
  syncTempPasswordForResend,
  promoteUserRole,
  suspendUser,
  reactivateUser,
  listPasswordResetRequests,
  refreshPasswordResetRequests,
  approvePasswordReset,
  rejectPasswordReset,
  listAdminAuditLogs,
  generateSecureTempPassword,
} from '../services/authService';
import { sendEmail } from '../services/emailService';
import {
  listEnrollmentRequests,
  approveEnrollmentRequest,
  rejectEnrollmentRequest,
  assignCourseToStudents,
} from '../services/assignmentService';
import { getLectureById, hydratePlaylistsFromCloud, listTeacherPlaylists, reassignCourseTeacher } from '../services/playlistClient';
import { parseSpreadsheetFile } from '../utils/spreadsheetParser';
import {
  listCertificateTemplates,
  saveCertificateTemplate,
  listAllDoubtPolicies,
  adminApprovePermanentDoubtDisable,
  getCourseTeacherAssignments,
  assignTeacherToCourse,
  getBroadcastBanner,
  setBroadcastBanner,
  listAdminAlerts,
} from '../services/governanceService';
import CrushDeleteButton from './CrushDeleteButton';
import AdminCertificateSettings from './AdminCertificateSettings';

function generateTempPassword() {
  return generateSecureTempPassword(12);
}

const BULK_BATCH_SIZE = 3;
const BULK_BATCH_DELAY_MS = 300;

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
    const refreshRequests = () => listEnrollmentRequests({ status: 'requested' })
      .then((reqs) => {
        if (active && Array.isArray(reqs)) setEnrollmentRequests(reqs);
      })
      .catch(() => {});
    void refreshRequests();
    window.addEventListener('focus', refreshRequests);
    return () => {
      active = false;
      window.removeEventListener('focus', refreshRequests);
    };
  }, []);
  const [supportPreview, setSupportPreview] = useState(null);
  const [activeTab, setActiveTab] = useState('users');
  useEffect(() => {
    if (activeTab !== 'users' && activeTab !== 'approvals') return;
    let active = true;
    refreshPasswordResetRequests().then((rows) => {
      if (active) setResetRequests(rows);
    }).catch((error) => { if (active) showToast(error.message); });
    return () => { active = false; };
  }, [activeTab]);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [activeAccountId, setActiveAccountId] = useState(null);
  const [approvalFocusId, setApprovalFocusId] = useState(null);
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [roleSaving, setRoleSaving] = useState(false);
  useEffect(() => {
    if (activeTab !== 'approvals' || !approvalFocusId) return;
    document.getElementById(`access-request-${approvalFocusId}`)?.focus();
  }, [activeTab, approvalFocusId]);
  const [searchQuery, setSearchQuery] = useState('');
  const [toast, setToast] = useState('');

  // Password reset requests, Audit logs, Certificates, Doubt policies, Teacher matrix, Broadcast
  const [resetRequests, setResetRequests] = useState(() => {
    try {
      return listPasswordResetRequests();
    } catch {
      return [];
    }
  });
  const [auditLogs, setAuditLogs] = useState(() => {
    try {
      return listAdminAuditLogs();
    } catch {
      return [];
    }
  });
  const [auditFilter, setAuditFilter] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('ALL');
  const [courses] = useState(() => {
    try {
      return listTeacherPlaylists()?.playlists || [];
    } catch {
      return [];
    }
  });
  const [certTemplates, setCertTemplates] = useState(() => listCertificateTemplates());
  const [doubtPolicies, setDoubtPolicies] = useState(() => listAllDoubtPolicies());
  const [adminAlerts] = useState(() => listAdminAlerts());
  const [teacherMatrix, setTeacherMatrix] = useState(() => getCourseTeacherAssignments());
  const [broadcastBanner, setBroadcastState] = useState(() => getBroadcastBanner());
  const [bannerMsg, setBannerMsg] = useState(() => getBroadcastBanner()?.message || '');
  const [bannerTone, setBannerTone] = useState(() => getBroadcastBanner()?.tone || 'info');

  // Bulk Excel/CSV Onboarding State
  const [bulkRows, setBulkRows] = useState([]);
  const [bulkError, setBulkError] = useState('');
  const [isBulkImporting, setIsBulkImporting] = useState(false);

  const refreshGovernance = () => {
    try {
      setResetRequests(listPasswordResetRequests());
      setAuditLogs(listAdminAuditLogs());
    } catch {
      // ignore if non-admin in isolated render
    }
    setCertTemplates(listCertificateTemplates());
    setDoubtPolicies(listAllDoubtPolicies());
    setTeacherMatrix(getCourseTeacherAssignments());
    setBroadcastState(getBroadcastBanner());
  };

  // Create User Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState('student');
  const [tempPassword, setTempPassword] = useState(() => generateTempPassword());
  const [createdCredentials, setCreatedCredentials] = useState(null);
  const [emailDeliveryAlert, setEmailDeliveryAlert] = useState(null); // { message, retryFn }
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [provisioning, setProvisioning] = useState(false);
  const [credentialDelivery, setCredentialDelivery] = useState('idle');
  const [credentialDeliveryError, setCredentialDeliveryError] = useState('');
  const [formError, setFormError] = useState('');

  // Suspension Modal State
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [deletingUser, setDeletingUser] = useState(false);
  const [suspendTarget, setSuspendTarget] = useState(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [suspendError, setSuspendError] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  const pendingUsers = users.filter((u) => u.status === 'pending');
  const pendingResets = resetRequests.filter((r) => r.status === 'pending');
  const pendingDoubtLocks = Object.values(doubtPolicies).filter(
    (p) => p.status === 'pending_permanent_disable'
  );
  const totalPendingApprovals =
    pendingUsers.length +
    pendingResets.length +
    enrollmentRequests.length +
    pendingDoubtLocks.length;

  const filteredDirectory = users.filter((u) => {
    if ((roleFilter && u.role !== roleFilter) || (statusFilter && u.status !== statusFilter)) return false;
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
    try {
      const updated = await approveUser(userId);
      setUsers(updated);
      showToast(`Approved access for ${name}.`);
    } catch (error) { showToast(error.message); }
  };

  const handleReject = async (userId, name) => {
    const updated = await rejectUser(userId);
    setUsers(updated);
    showToast(`Rejected access request for ${name}.`);
  };

  const closeCreateModal = () => {
    setShowCreateModal(false);
    setCreatedCredentials(null);
    setTempPassword('');
    setCopiedCreds(false);
    setCredentialDelivery('idle');
    setCredentialDeliveryError('');
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (provisioning) return;
    setFormError('');
    setProvisioning(true);
    try {
      const res = await createUserWithTempPassword({
        name: newName, email: newEmail, role: newRole, tempPassword, emailCredentials: false,
      });
      if (!res.ok) {
        setFormError(res.error || 'Could not create user.');
        return;
      }
      setUsers(res.users);
      setCreatedCredentials({
        name: res.user.name, email: res.user.email, role: res.user.role, tempPassword: res.tempPassword || tempPassword,
        syncStatus: res.syncStatus,
      });
      setNewName('');
      setNewEmail('');
    } catch {
      setFormError('Could not create user.');
    } finally {
      setProvisioning(false);
    }
  };

  const handleEmailCredentials = async () => {
    if (!createdCredentials || !['idle', 'failed'].includes(credentialDelivery)) return;
    setCredentialDelivery('sending');
    setCredentialDeliveryError('');
    const result = await sendEmail({
      to: createdCredentials.email,
      template: 'welcome_credentials',
      templateData: createdCredentials,
      category: 'onboarding',
    }).catch(() => null);
    setCredentialDelivery(result?.ok ? 'sent' : 'failed');
    if (result?.ok) return;
    const providerError = String(result?.error || '');
    if (/only send testing emails|testing emails to your own/i.test(providerError)) {
      setCredentialDeliveryError("Resend's test sender can only email your Resend account address. Verify your own sending domain to email other recipients.");
    } else if (/domain.*not verified|verify.*(?:sending|sender) domain/i.test(providerError)) {
      setCredentialDeliveryError('Resend requires a verified sending domain for this sender. Check the sender in your mail settings.');
    } else if (/api key.*(?:invalid|expired)|(?:invalid|expired).*api key/i.test(providerError)) {
      setCredentialDeliveryError('Resend rejected the API key. Check RESEND_API_KEY and restart the local server.');
    } else if (result?.status === 503) {
      setCredentialDeliveryError('Email delivery is unavailable. Check the server mail provider settings.');
    } else {
      setCredentialDeliveryError('Email could not be sent. Retry below or copy the credentials.');
    }
  };

  const handleCopyCredentials = () => {
    if (!createdCredentials) return;
    const text = `cogniraAI Credentials\nName: ${createdCredentials.name}\nEmail: ${createdCredentials.email}\nRole: ${createdCredentials.role}\nTemporary Password: ${createdCredentials.tempPassword}\n(Password change required on first login)`;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedCreds(true);
    setTimeout(() => setCopiedCreds(false), 2000);
  };

  const handleDeleteUser = async (event) => {
    event.preventDefault();
    if (!deleteTarget || deletingUser) return;
    setDeletingUser(true);
    setDeleteError('');
    try {
      const result = await deleteUserAccount(deleteTarget);
      if (!result.ok) {
        setDeleteError(result.error);
        return;
      }
      setUsers((current) => current.filter((user) => !result.deletedUserIds.includes(user.id)));
      refreshGovernance();
      showToast(`Deleted ${deleteTarget.name} from the database.`);
      setDeleteTarget(null);
    } catch {
      setDeleteError('Could not confirm deletion from the database.');
    } finally {
      setDeletingUser(false);
    }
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
      refreshGovernance();
      showToast(`Reactivated ${user.name}.`);
    }
  };

  const handleBulkFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkError('');
    try {
      const parsed = await parseSpreadsheetFile(file);
      if (parsed.length === 0) {
        setBulkError('No valid onboarding rows found. Expected columns: name, email, role, courseCode.');
      }
      setBulkRows(parsed);
    } catch (err) {
      setBulkError(err?.message || 'Unable to parse spreadsheet.');
      setBulkRows([]);
    }
  };

  const handleBulkProvision = async () => {
    const validRows = bulkRows.filter((r) => r.valid);
    if (validRows.length === 0) return;
    setIsBulkImporting(true);
    let createdCount = 0;
    let failedEmails = 0;

    setBulkRows((prev) =>
      prev.map((r) =>
        r.valid
          ? { ...r, deliveryStatus: 'sending', deliveryError: '' }
          : r
      )
    );

    for (let i = 0; i < validRows.length; i += BULK_BATCH_SIZE) {
      if (i > 0) {
        await new Promise((resolve) => setTimeout(resolve, BULK_BATCH_DELAY_MS));
      }
      const batch = validRows.slice(i, i + BULK_BATCH_SIZE);
      await Promise.all(
        batch.map(async (row) => {
          const tempPass = generateSecureTempPassword(12);
          const res = await createUserWithTempPassword({
            name: row.name,
            email: row.email,
            role: row.role,
            courseCode: row.courseCode,
            tempPassword: tempPass,
          });
          if (res.ok) {
            createdCount++;
            if (row.courseCode && res.user?.id) {
              await assignCourseToStudents({
                courseId: row.courseCode,
                courseTitle: row.courseCode,
                studentIds: [res.user.id],
                assignedBy: 'Admin',
              }).catch(() => {});
            }
            const delivered = Boolean(res.emailResult?.ok);
            if (!delivered) failedEmails++;
            setBulkRows((prev) =>
              prev.map((r) =>
                r.rowNumber === row.rowNumber
                  ? {
                      ...r,
                      tempPassword: res.tempPassword || tempPass,
                      syncStatus: res.syncStatus,
                      deliveryStatus: delivered ? 'delivered' : 'failed',
                      deliveryError: delivered ? '' : res.emailResult?.error || 'Delivery failed',
                    }
                  : r
              )
            );
          } else {
            failedEmails++;
            setBulkRows((prev) =>
              prev.map((r) =>
                r.rowNumber === row.rowNumber
                  ? {
                      ...r,
                      deliveryStatus: 'failed',
                      deliveryError: res.error || 'Account creation failed',
                    }
                  : r
              )
            );
          }
        })
      );
    }

    const latestUsers = await fetchAllUsers().catch(() => listAllUsers());
    setUsers(latestUsers);
    setIsBulkImporting(false);
    refreshGovernance();
    if (failedEmails > 0) {
      setEmailDeliveryAlert({
        message: `Email delivery failed for ${failedEmails} row(s). Use Resend Email on failed rows.`,
        retryFn: null,
      });
    } else {
      showToast(`Provisioned ${createdCount} user(s) and delivered temporary credentials.`);
    }
  };

  const handleResendBulkRowEmail = async (row) => {
    setBulkRows((prev) =>
      prev.map((r) =>
        r.rowNumber === row.rowNumber ? { ...r, deliveryStatus: 'sending', deliveryError: '' } : r
      )
    );
    const nextTempPass = row.tempPassword || generateSecureTempPassword(12);
    const syncRes = await syncTempPasswordForResend({
      email: row.email,
      name: row.name,
      role: row.role,
      tempPassword: nextTempPass,
    });
    if (!syncRes.ok) {
      setBulkRows((prev) =>
        prev.map((r) =>
          r.rowNumber === row.rowNumber
            ? {
                ...r,
                deliveryStatus: 'failed',
                deliveryError: syncRes.error || 'Failed to sync temporary password',
              }
            : r
        )
      );
      return;
    }
    const res = await sendEmail({
      to: row.email,
      template: 'welcome_credentials',
      templateData: {
        name: row.name,
        email: row.email,
        role: row.role,
        tempPassword: syncRes.tempPassword,
      },
      category: 'onboarding',
    });
    setBulkRows((prev) =>
      prev.map((r) =>
        r.rowNumber === row.rowNumber
          ? {
              ...r,
              tempPassword: syncRes.tempPassword,
              deliveryStatus: res.ok ? 'delivered' : 'failed',
              deliveryError: res.ok ? '' : res.error || 'Delivery failed',
            }
          : r
      )
    );
  };

  const navigation = [
    { title: 'Access', entries: [
      { key: 'users', label: 'Users', icon: Users },
      { key: 'approvals', label: 'Approvals', icon: ClipboardCheck, count: totalPendingApprovals },
    ] },
    { title: 'Operations', entries: [
      { key: 'support', label: 'Support Inbox', icon: LifeBuoy },
      { key: 'certificates', label: 'Certificates', icon: Award },
      { key: 'matrix', label: 'Teacher Matrix', icon: Network },
      { key: 'broadcast', label: 'Broadcast', icon: Megaphone },
      { key: 'audit', label: 'Activity Log', icon: History },
    ] },
  ];
  const title = navigation.flatMap((group) => group.entries).find((entry) => entry.key === activeTab)?.label;
  const activeAccount = users.find((user) => user.id === activeAccountId);
  const field = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950';
  const secondaryAction = 'inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800';
  function openView(view, requestId = null) {
    setMobileMenu(false);
    if (view !== 'users') setActiveAccountId(null);
    setApprovalFocusId(requestId);
    refreshGovernance();
    setActiveTab(view);
  }
  function startCreate() {
    setCreatedCredentials(null);
    setFormError('');
    setTempPassword(generateTempPassword());
    setShowCreateModal(true);
  }
  const currentAdmin = getCurrentSession();
  const fullAdmin = currentAdmin?.role === 'admin';
  const canEditRole = (user) => user.id !== currentAdmin?.sub && user.status === 'active' &&
    (fullAdmin || !['admin', 'co_admin'].includes(user.role));
  function getAccountActions(user) {
    const actions = [];
    if (canEditRole(user)) actions.push({ label: 'Change role', icon: Settings2, onClick: () => setActiveAccountId(user.id) });
    if (user.status === 'active' && user.role !== 'admin') actions.push({ label: 'Suspend', icon: Ban, onClick: () => {
      setSuspendTarget(user); setSuspendReason(''); setSuspendError('');
    } });
    if (user.status === 'suspended') actions.push({ label: 'Reactivate', icon: RotateCcw, onClick: () => handleReactivate(user) });
    if (canDeleteUserAccount(user)) actions.push({ label: 'Delete', icon: Trash2, onClick: () => {
      setDeleteError(''); setDeleteTarget(user);
    } });
    return actions;
  }
  function accountStatus(user) {
    const styles = {
      active: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
      pending: 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
      suspended: 'bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-300',
    };
    const label = user.status === 'active' && user.mustChangePassword ? 'Password reset required'
      : user.status === 'active' ? 'Active' : user.status === 'pending' ? 'Pending' : 'Suspended';
    return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${styles[user.status] || styles.suspended}`}>{label}</span>;
  }

  return (
    <div className="max-w-[96rem] mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4 text-slate-900 dark:text-slate-100">
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-[100] max-w-sm w-auto break-words bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-500/40 text-slate-900 dark:text-slate-100 px-4 py-2.5 rounded-2xl shadow-xl text-xs font-semibold flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {emailDeliveryAlert && (
        <div
          role="alert"
          data-testid="admin-email-error-banner"
          className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-200 text-xs font-semibold flex flex-wrap items-center justify-between gap-2"
        >
          <span>{emailDeliveryAlert.message}</span>
          <div className="flex items-center gap-2">
            {emailDeliveryAlert.retryFn && (
              <button
                type="button"
                onClick={async () => {
                  const retryRes = await emailDeliveryAlert.retryFn();
                  if (retryRes?.ok) {
                    setEmailDeliveryAlert(null);
                    showToast('Email delivered successfully on retry.');
                  } else {
                    setEmailDeliveryAlert((prev) => ({
                      ...prev,
                      message: `Email delivery failed: ${retryRes?.error || 'Retry failed'}`,
                    }));
                  }
                }}
                className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
              >
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={() => setEmailDeliveryAlert(null)}
              className="px-2 py-1 rounded-lg text-[11px] text-rose-600 dark:text-rose-300 hover:underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <aside className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
          <div className="flex items-center justify-between gap-2 px-2 py-1 lg:mb-4">
            <span className="flex items-center gap-2 text-sm font-bold"><ShieldCheck className="h-4 w-4 text-indigo-600" aria-hidden="true" />Admin Workspace</span>
            <button type="button" aria-expanded={mobileMenu} aria-controls="admin-workspace-nav"
              className={`${secondaryAction} lg:hidden`} onClick={() => setMobileMenu((open) => !open)}>
              <Menu className="h-4 w-4" aria-hidden="true" />Menu
            </button>
          </div>
          <nav id="admin-workspace-nav" aria-label="Admin workspace" className={`${mobileMenu ? 'grid' : 'hidden'} gap-4 pt-3 sm:grid-cols-2 lg:grid lg:grid-cols-1 lg:pt-0`}>
            {navigation.map((group) => <div key={group.title} className="space-y-1">
              <p className="px-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{group.title}</p>
              {group.entries.map(({ key, label, icon: Icon, count }) => (
                <button key={key} type="button" aria-current={activeTab === key ? 'page' : undefined}
                  onClick={() => openView(key)}
                  className={`flex min-h-9 w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-semibold ${activeTab === key
                    ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="flex-1">{label}</span>
                  {count > 0 && <span data-testid="pending-approvals-badge" className="rounded-md bg-amber-100 px-1.5 text-xs font-bold text-amber-900">{count}</span>}
                </button>
              ))}
            </div>)}
          </nav>
        </aside>
        <section aria-label={title} className="min-w-0 rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 dark:border-slate-800 sm:px-5">
            <h1 className="text-xl font-extrabold tracking-tight">{title}</h1>
            {activeTab === 'users' && <div className="flex flex-wrap gap-2">
              <button type="button" className={secondaryAction} onClick={() => setShowImport(true)}>
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />Import Users
              </button>
              <button type="button" onClick={startCreate} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-bold text-white hover:bg-indigo-700">
                <UserPlus className="h-4 w-4" aria-hidden="true" />Create User
              </button>
            </div>}
          </header>
          <div className="min-w-0 space-y-4 p-3 sm:p-5">
      {activeTab === 'support' && <SupportDesk mode="admin" onContext={async (row) => {
        await hydratePlaylistsFromCloud();
        const lesson = getLectureById(row.lectureId);
        if (lesson) setSupportPreview({ lesson, row });
        else showToast('This lesson is no longer available.');
      }} />}
      {supportPreview && <LecturePreviewModal isOpen lecture={supportPreview.lesson} lectureId={supportPreview.row.lectureId}
        initialTab={supportPreview.row.page ? 'pdf' : supportPreview.lesson.kind === 'quiz' ? 'quiz' : 'video'}
        initialPdfPage={supportPreview.row.page} initialTimestamp={supportPreview.row.timestamp} onClose={() => setSupportPreview(null)} />}

      {activeTab === 'approvals' && (
      <>
      {totalPendingApprovals === 0 && adminAlerts.length === 0 && (
        <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-300">No pending approvals.</p>
      )}
      {/* Pending Access Requests Queue */}
      {pendingUsers.length > 0 && <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-500 dark:text-amber-400" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              Pending Access Requests ({pendingUsers.length})
            </h2>
          </div>
        </div>

          <div className="space-y-3">
            {pendingUsers.map((u) => (
              <div
                key={u.id}
                id={`access-request-${u.id}`}
                tabIndex={-1}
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
      </section>}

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
                      const res = await approveEnrollmentRequest({
                        requestId: req.id,
                        approvedBy: currentAdmin?.name || 'Admin',
                        courseId: req.courseId,
                        studentId: req.studentId,
                        studentEmail: req.studentEmail,
                        courseTitle: req.courseTitle,
                        studentName: req.studentName,
                      });
                      if (!res?.ok) {
                        showToast(res?.error || 'Could not approve enrollment request.');
                        return;
                      }
                      if (Array.isArray(res?.requests)) {
                        setEnrollmentRequests(res.requests.filter((r) => r.status === 'requested'));
                      } else {
                        setEnrollmentRequests((prev) => prev.filter((r) => r.id !== req.id));
                      }
                      showToast(`Approved & assigned ${req.courseTitle} to ${req.studentName}.`);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-bold cursor-pointer"
                  >
                    Approve &amp; Assign
                  </button>
                  <CrushDeleteButton
                    previewTitle={req.studentName}
                    onDelete={async () => {
                      const res = await rejectEnrollmentRequest({
                        requestId: req.id,
                        courseId: req.courseId,
                        studentId: req.studentId,
                        studentEmail: req.studentEmail,
                      });
                      if (!res?.ok) {
                        showToast(res?.error || 'Could not reject enrollment request.');
                        return;
                      }
                      if (Array.isArray(res?.requests)) {
                        setEnrollmentRequests(res.requests.filter((r) => r.status === 'requested'));
                      } else {
                        setEnrollmentRequests((prev) => prev.filter((r) => r.id !== req.id));
                      }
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

      {/* Password Reset Approvals Queue */}
      {pendingResets.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm">
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-amber-500" />
            <span>Password Reset Approvals ({pendingResets.length})</span>
          </h2>
          <div className="space-y-2.5">
            {pendingResets.map((req) => (
              <div
                key={req.id}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div>
                  <p className="font-bold text-slate-900 dark:text-slate-100">
                    {req.userName} <span className="text-slate-500 font-normal">({req.email})</span>
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Requested {new Date(req.requestedAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await approvePasswordReset(req.id);
                      if (res.ok) {
                        setUsers(res.users);
                        refreshGovernance();
                        if (res.emailResult && !res.emailResult.ok) {
                          setEmailDeliveryAlert({
                            message: `Email delivery failed: ${res.emailResult.error || 'Unable to send reset email'}`,
                            retryFn: () =>
                              sendEmail({
                                to: req.email,
                                template: 'password_reset_temp',
                                templateData: {
                                  name: req.userName || req.email,
                                  tempPassword: res.tempPassword,
                                },
                                category: 'password_reset',
                              }),
                          });
                        } else {
                          setEmailDeliveryAlert(null);
                          showToast(`Reset approved & temporary password emailed to ${req.email}.`);
                        }
                      } else showToast(res.error || 'Could not approve the password reset.');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-bold cursor-pointer"
                  >
                    Approve &amp; Email Temp Password
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const result = await rejectPasswordReset(req.id);
                      if (result.ok) refreshGovernance();
                      else showToast(result.error || 'Could not reject the password reset.');
                    }}
                    className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 font-bold cursor-pointer"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Doubt Chat Permanent Lock Approvals & Alerts */}
      {(pendingDoubtLocks.length > 0 || adminAlerts.length > 0) && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm">
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <MessageSquareOff className="w-4 h-4 text-rose-500" />
            <span>Doubt Chat Governance ({pendingDoubtLocks.length} Pending Locks)</span>
          </h2>
          {pendingDoubtLocks.map((pol) => (
            <div
              key={pol.courseId}
              className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
            >
              <div>
                <p className="font-bold text-slate-900 dark:text-slate-100">
                  Permanent Disable Request: {pol.courseTitle || pol.courseId}
                </p>
                <p className="text-slate-500 dark:text-slate-400">
                  Requested by {pol.requestedByName || 'Instructor'} • Reason: {pol.reason}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    adminApprovePermanentDoubtDisable({ courseId: pol.courseId, approved: true });
                    refreshGovernance();
                    showToast(`Permanently disabled Doubt Chat for ${pol.courseTitle || pol.courseId}.`);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
                >
                  Approve Permanent Disable
                </button>
                <button
                  type="button"
                  onClick={() => {
                    adminApprovePermanentDoubtDisable({ courseId: pol.courseId, approved: false });
                    refreshGovernance();
                  }}
                  className="px-3 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold cursor-pointer"
                >
                  Keep Enabled
                </button>
              </div>
            </div>
          ))}
          {adminAlerts.slice(0, 3).map((al) => (
            <div key={al.id} className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 font-semibold">
              {al.message}
            </div>
          ))}
        </section>
      )}

      </>
      )}

      {activeTab === 'users' && <>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-0 flex-1 basis-56">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input type="search" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)}
              aria-label="Search user directory" placeholder="Search users" className={`${field} w-full pl-8`} />
          </label>
          <select aria-label="Filter users by role" className={field} value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
            <option value="">All roles</option><option value="student">Student</option><option value="teacher">Teacher</option><option value="admin">Admin</option><option value="co_admin">Co-admin</option>
          </select>
          <select aria-label="Filter users by status" className={field} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="">All statuses</option><option value="active">Active</option><option value="pending">Pending</option><option value="suspended">Suspended</option>
          </select>
        </div>
        <table aria-label="User directory" className="w-full table-fixed border-collapse text-left">
          <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <tr>
              <th scope="col" className="py-3">User</th>
              <th scope="col" className="hidden w-[18%] px-2 sm:table-cell">Role</th>
              <th scope="col" className="hidden w-[25%] px-2 sm:table-cell">Status</th>
              <th scope="col" className="w-12 text-right"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredDirectory.map((user) => {
              const actions = getAccountActions(user);
              const roleName = user.role === 'co_admin' ? 'Co-admin' : user.role;
              return <tr key={user.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="py-3 pr-2">
                  <button type="button" className="text-left text-sm font-bold [overflow-wrap:anywhere] hover:text-indigo-600 hover:underline"
                    onClick={() => setActiveAccountId(user.id)}>{user.name}</button>
                  <p className="text-xs text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">{user.email}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs capitalize sm:hidden">{roleName} {accountStatus(user)}</div>
                </td>
                <td className="hidden px-2 text-xs font-medium capitalize sm:table-cell">{roleName}</td>
                <td className="hidden px-2 sm:table-cell">{accountStatus(user)}</td>
                <td className="text-right">{actions.length > 0 && <ActionOverflowMenu alwaysVisible ariaLabel={`Actions for ${user.name}`} items={actions} />}</td>
              </tr>;
            })}
          </tbody>
        </table>
        {filteredDirectory.length === 0 && <div className="space-y-2 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
          <p>{users.length ? 'No users match your filters.' : 'No users yet.'}</p>
          {users.length > 0 && <button className="font-semibold text-indigo-600 underline dark:text-indigo-300" type="button"
            onClick={() => { setSearchQuery(''); setRoleFilter(''); setStatusFilter(''); }}>Clear filters</button>}
        </div>}
        <p className="text-xs text-slate-500 dark:text-slate-400">{filteredDirectory.length} of {users.length} users</p>
      </>}

      {/* CERTIFICATES STUDIO TAB */}
      {activeTab === 'certificates' && (
        <div className="space-y-6">
          <AdminCertificateSettings users={users} onNotify={showToast} />
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Award className="w-4 h-4 text-indigo-500" />
              <span>Certificate Studio &amp; Institutional Stamps</span>
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {courses.map((course) => {
                const cid = course.id || course._id;
                const tpl = certTemplates[cid] || { mode: 'cohort', stampDataUrl: '' };
                return (
                  <div
                    key={cid}
                    className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
                        {course.title}
                      </span>
                      <select
                        aria-label={`Certificate mode for ${course.title}`}
                        value={tpl.mode}
                        onChange={(e) => {
                          saveCertificateTemplate({
                            courseId: cid,
                            courseTitle: course.title,
                            mode: e.target.value,
                            stampDataUrl: tpl.stampDataUrl,
                          });
                          refreshGovernance();
                          showToast(`Updated ${course.title} certificate mode to ${e.target.value}.`);
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold"
                      >
                        <option value="cohort">Cohort (Teacher Signature)</option>
                        <option value="universal">Universal (Admin Bulk Publish)</option>
                      </select>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-bold cursor-pointer">
                        <span>{tpl.stampDataUrl ? 'Replace Official Stamp' : 'Upload Official Stamp'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const reader = new FileReader();
                            reader.onload = () => {
                              saveCertificateTemplate({
                                courseId: cid,
                                courseTitle: course.title,
                                mode: tpl.mode,
                                stampDataUrl: String(reader.result || ''),
                              });
                              refreshGovernance();
                              showToast(`Uploaded official stamp for ${course.title}.`);
                            };
                            reader.readAsDataURL(f);
                          }}
                        />
                      </label>
                      {tpl.stampDataUrl && (
                        <img
                          src={tpl.stampDataUrl}
                          alt="Official Stamp"
                          className="h-9 w-9 rounded-lg object-contain border border-slate-200 dark:border-slate-700 bg-white p-0.5"
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <p className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />Student completion and quiz mastery are read-only.
          </p>
          <AssessmentActivityReview students={users.filter((user) => user.role === 'student')} courses={courses} />
        </div>
      )}

      {/* TEACHER MATRIX & BROADCAST BANNER TAB */}
      {activeTab === 'matrix' && (
        <div className="space-y-6">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              Course-to-Teacher Assignment Matrix
            </h2>
            <div className="space-y-2.5">
              {courses.map((course) => {
                const cid = course.id || course._id;
                const assigned = teacherMatrix.find((m) => m.courseId === cid);
                const teachers = users.filter((u) => u.role === 'teacher' && u.status === 'active');
                return (
                  <div
                    key={cid}
                    className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <span className="font-bold text-slate-900 dark:text-slate-100">{course.title}</span>
                    <select
                      aria-label={`Assign teacher for ${course.title}`}
                      value={assigned?.teacherId || course.teacherId || ''}
                      onChange={async (e) => {
                        const t = teachers.find((x) => x.id === e.target.value);
                        if (!t) return;
                        assignTeacherToCourse({
                          courseId: cid,
                          courseTitle: course.title,
                          teacherId: t.id,
                          teacherName: t.name,
                        });
                        await reassignCourseTeacher({
                          courseId: cid,
                          teacherId: t.id,
                          teacherName: t.name,
                          instructorEmail: t.email,
                          userRole: currentAdmin?.role || 'admin',
                        });
                        refreshGovernance();
                        showToast(`Reassigned ${course.title} & pending approvals to ${t.name}.`);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    >
                      <option value="">Select Lead Teacher...</option>
                      {teachers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.email})
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          </section>

        </div>
      )}

      {activeTab === 'broadcast' && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-indigo-500" />
              <span>Platform Broadcast Banner</span>
            </h2>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={bannerMsg}
                onChange={(e) => setBannerMsg(e.target.value)}
                placeholder="Announce maintenance, exam deadlines, or cohort updates..."
                className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
              />
              <select
                value={bannerTone}
                onChange={(e) => setBannerTone(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
              >
                <option value="info">Info</option>
                <option value="warning">Warning</option>
                <option value="success">Success</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  setBroadcastBanner({ message: bannerMsg, tone: bannerTone, active: true });
                  refreshGovernance();
                  showToast('Published platform broadcast banner.');
                }}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
              >
                Publish Banner
              </button>
              {broadcastBanner && (
                <button
                  type="button"
                  onClick={() => {
                    setBroadcastBanner({ active: false });
                    setBannerMsg('');
                    refreshGovernance();
                    showToast('Cleared broadcast banner.');
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-xs font-bold cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </section>
      )}

      {/* ADMIN ACTIVITY TRANSCRIPT TAB */}
      {activeTab === 'audit' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <History className="w-4 h-4 text-indigo-500" />
              <span>Immutable Admin Activity Transcript</span>
            </h2>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                placeholder="Search actor, target, details..."
                className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
              />
              <select
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
              >
                <option value="ALL">All Actions</option>
                <option value="CREATE_USER">Create User</option>
                <option value="CHANGE_USER_ROLE">Role Change</option>
                <option value="APPROVE_PASSWORD_RESET">Password Reset</option>
                <option value="PUBLISH_CERTIFICATE">Publish Certificate</option>
                <option value="APPROVE_DOUBT_PERMANENT_LOCK">Doubt Lock</option>
              </select>
            </div>
          </div>

          <div className="space-y-2 max-h-[420px] overflow-y-auto">
            {auditLogs
              .filter((log) => {
                if (auditActionFilter !== 'ALL' && log.action !== auditActionFilter) return false;
                const q = auditFilter.trim().toLowerCase();
                if (!q) return true;
                return (
                  log.actorName?.toLowerCase().includes(q) ||
                  log.action?.toLowerCase().includes(q) ||
                  log.details?.toLowerCase().includes(q)
                );
              })
              .map((log) => (
                <div
                  key={log.id}
                  data-testid="audit-log-entry"
                  className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
                        {log.action}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {log.actorName} ({log.actorRole})
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-400">{log.details}</p>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 shrink-0">
                    {new Date(log.timestamp).toLocaleString()}
                  </span>
                </div>
              ))}
            {auditLogs.length === 0 && (
              <p className="text-xs text-slate-500 dark:text-slate-400">No audit entries recorded yet.</p>
            )}
          </div>
        </section>
      )}

          </div>
        </section>
      </div>

      {showImport && <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-3">
        <section role="dialog" aria-modal="true" aria-label="Import users"
          onKeyDown={(event) => { if (event.key === 'Escape' && !isBulkImporting) setShowImport(false); }}
          className="max-h-[90dvh] w-full max-w-5xl overflow-auto rounded-2xl bg-white dark:bg-slate-900">
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-bold">Import Users</h2>
            <button autoFocus type="button" aria-label="Close import" disabled={isBulkImporting} onClick={() => setShowImport(false)}><X className="h-5 w-5" /></button>
          </div>
      {/* Excel (.xlsx) & CSV Bulk User Onboarding */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
              <span>Bulk User Onboarding (.xlsx / .csv)</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Upload a spreadsheet with columns: <code className="font-mono">name, email, role, courseCode</code>
            </p>
          </div>
          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer">
            <FileSpreadsheet className="w-4 h-4 text-indigo-500" />
            <span>Select .xlsx or .csv</span>
            <input
              type="file"
              accept=".csv,.xlsx"
              onChange={handleBulkFileChange}
              className="hidden"
            />
          </label>
        </div>

        {bulkError && (
          <p className="text-xs text-rose-600 dark:text-rose-400 font-semibold">{bulkError}</p>
        )}

        {bulkRows.length > 0 && (
          <div className="space-y-3">
            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2 px-3">Row</th>
                    <th className="py-2 px-3">Name</th>
                    <th className="py-2 px-3">Email</th>
                    <th className="py-2 px-3">Role</th>
                    <th className="py-2 px-3">Course</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3">Email Delivery</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {bulkRows.map((row) => (
                    <tr key={row.rowNumber}>
                      <td className="py-2 px-3 font-mono">{row.rowNumber}</td>
                      <td className="py-2 px-3 font-semibold">{row.name}</td>
                      <td className="py-2 px-3">{row.email}</td>
                      <td className="py-2 px-3 uppercase font-bold text-[10px]">{row.role}</td>
                      <td className="py-2 px-3 font-mono">{row.courseCode || '—'}</td>
                      <td className="py-2 px-3">
                        {row.syncStatus === 'synced' ? (
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300">Synced</span>
                        ) : row.syncStatus === 'local' ? (
                          <span className="font-semibold text-amber-700 dark:text-amber-300">Saved locally</span>
                        ) : row.valid ? (
                          <span className="text-emerald-600 dark:text-emerald-400 font-bold">Valid</span>
                        ) : (
                          <span className="text-rose-600 dark:text-rose-400 font-bold">{row.error}</span>
                        )}
                      </td>
                      <td className="py-2 px-3">
                        {row.deliveryStatus === 'sending' ? (
                          <span className="text-indigo-500 font-semibold">Sending...</span>
                        ) : row.deliveryStatus === 'delivered' ? (
                          <span className="text-emerald-600 dark:text-emerald-400 font-bold">Delivered</span>
                        ) : row.deliveryStatus === 'failed' ? (
                          <div className="flex items-center gap-2">
                            <span className="text-rose-600 dark:text-rose-400 font-semibold">
                              Failed: {row.deliveryError || 'Delivery error'}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleResendBulkRowEmail(row)}
                              className="px-2 py-0.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-600 dark:text-rose-300 text-[11px] font-bold cursor-pointer"
                            >
                              Resend Email
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              type="button"
              disabled={isBulkImporting || bulkRows.every((r) => !r.valid)}
              onClick={handleBulkProvision}
              className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {isBulkImporting
                ? 'Provisioning...'
                : `Provision ${bulkRows.filter((r) => r.valid).length} Valid User(s) & Email Credentials`}
            </button>
          </div>
        )}
      </section>
        </section>
      </div>}

      {activeAccount && <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/50" onClick={() => setActiveAccountId(null)}>
        <section role="dialog" aria-modal="true" aria-label={`Account for ${activeAccount.name}`} onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => { if (event.key === 'Escape') setActiveAccountId(null); }}
          className="h-dvh w-full max-w-md space-y-5 overflow-y-auto bg-white p-5 shadow-xl dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <h2 className="text-xl font-bold">{activeAccount.name}</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">{activeAccount.email}</p>
            </div>
            <button autoFocus type="button" aria-label="Close account" onClick={() => setActiveAccountId(null)}><X className="h-5 w-5" /></button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {accountStatus(activeAccount)}
            {activeAccount.studentCode && <span className="font-mono text-xs">{activeAccount.studentCode}</span>}
          </div>
          {activeAccount.suspensionReason && <p className="text-sm text-slate-600 dark:text-slate-300">{activeAccount.suspensionReason}</p>}
          {canEditRole(activeAccount) ? <label className="grid gap-1 text-sm font-semibold">Role
            <select aria-label={`Change role for ${activeAccount.name}`} className={field} value={activeAccount.role} disabled={roleSaving}
              onChange={async (event) => {
                const role = event.target.value;
                setRoleSaving(true);
                try {
                  const result = await promoteUserRole(activeAccount.id, role);
                  if (!result.ok) throw new Error(result.error || 'Could not update this role.');
                  setUsers(result.users);
                  refreshGovernance();
                  showToast(`Updated ${activeAccount.name}'s role.`);
                } catch (error) { showToast(error.message); }
                finally { setRoleSaving(false); }
              }}>
              <option value="student">Student</option><option value="teacher">Teacher</option>
              {fullAdmin && <><option value="admin">Admin</option><option value="co_admin">Co-admin</option></>}
            </select>
          </label> : <p className="text-sm capitalize">Role {activeAccount.role}</p>}
          {activeAccount.status === 'pending' && <button type="button" className={secondaryAction}
            onClick={() => openView('approvals', activeAccount.id)}>Review access request</button>}
          <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            {getAccountActions(activeAccount).filter((action) => action.label !== 'Change role').map(({ label, icon: Icon, onClick }) => (
              <button key={label} type="button" onClick={onClick} className={`${secondaryAction} ${label === 'Delete' || label === 'Suspend' ? 'text-rose-700 dark:text-rose-300' : ''}`}>
                <Icon className="h-4 w-4" aria-hidden="true" />{label}
              </button>
            ))}
          </div>
        </section>
      </div>}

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
                onClick={closeCreateModal}
                aria-label="Close create user modal"
                disabled={provisioning || credentialDelivery === 'sending'}
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createdCredentials ? (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 space-y-2 text-xs">
                  <p className="font-bold text-emerald-700 dark:text-emerald-400">
                    {createdCredentials.syncStatus === 'local' ? 'Account saved locally' : 'User Provisioned (Password Reset Required on Login)'}
                  </p>
                  {createdCredentials.syncStatus === 'local' && <p role="status" className="text-amber-800 dark:text-amber-300">
                    Server sync is unconfirmed. This account may be unavailable on other devices.
                  </p>}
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

                {credentialDelivery === 'sent' && (
                  <p role="status" className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    Credentials emailed to {createdCredentials.email}.
                  </p>
                )}
                {credentialDelivery === 'failed' && (
                  <p role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                    {credentialDeliveryError}
                  </p>
                )}
                {credentialDelivery !== 'sent' && (
                  <button type="button" onClick={handleEmailCredentials} disabled={credentialDelivery === 'sending'}
                    className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-60">
                    {credentialDelivery === 'sending' ? 'Sending...'
                      : credentialDelivery === 'failed' ? 'Retry Email' : 'Email Temporary Password'}
                  </button>
                )}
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
                    onClick={closeCreateModal}
                    disabled={credentialDelivery === 'sending'}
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
                    {fullAdmin && <><option value="admin">Admin</option><option value="co_admin">Co-Admin</option></>}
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
                  disabled={provisioning}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white text-xs font-bold cursor-pointer"
                >
                  {provisioning ? 'Provisioning...' : 'Provision Account'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/80 p-4">
          <form role="alertdialog" aria-modal="true" aria-labelledby="delete-user-heading" aria-describedby="delete-user-description"
            onSubmit={handleDeleteUser} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-900">
            <h2 id="delete-user-heading" className="font-bold">Delete {deleteTarget.name}?</h2>
            <p id="delete-user-description" className="text-sm text-slate-600 dark:text-slate-300">
              This permanently removes the account for {deleteTarget.email}. Course and activity records are retained.
            </p>
            {deleteError && <p role="alert" className="text-xs text-rose-600">{deleteError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" autoFocus disabled={deletingUser} onClick={() => setDeleteTarget(null)}
                className="rounded-lg border px-3 py-2 text-xs font-bold">Cancel</button>
              <button type="submit" disabled={deletingUser}
                className="rounded-lg bg-rose-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
                {deletingUser ? 'Deleting...' : 'Delete Account'}
              </button>
            </div>
          </form>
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
