const API_BASE = process.env.REACT_APP_API_URL || 'http://localhost:5001/api';

// Photos in lists come as links on the server, such as /api/advocates/…/photo
export const photoUrl = (photo) => (photo?.startsWith('/api/') ? API_BASE.replace(/\/api\/?$/, '') + photo : photo);

async function apiFetch(endpoint, options = {}) {
  const token = localStorage.getItem('clearcase_token');
  const headers = {
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...options.headers,
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${endpoint}`, { ...options, headers });
  const isAuthCall = endpoint.startsWith('/auth/login') || endpoint.startsWith('/auth/register');
  // Only treat a 401 as an expired session when we actually sent a token;
  // a wrong password at login must show its error instead of reloading the page.
  // keepSession: a background check must not send someone away from the page they are using.
  if (res.status === 401 && token && !isAuthCall && !options.keepSession) {
    // An old request answered late must not end a session that started after it was sent
    if (localStorage.getItem('clearcase_token') === token) {
      localStorage.removeItem('clearcase_token');
      localStorage.removeItem('clearcase_user');
      sessionStorage.setItem('clearcase_session_ended', '1'); // the login page says why they are there
      window.location.href = '/login';
    }
    throw new Error('Session expired');
  }
  let data;
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { data });
  return data;
}

// Sent with requests whose answer has changed, so the server can ask older open pages to refresh instead of
// letting them misread it (server/lib/pageVersion.js)
const PAGE_VERSION = 2;

export const api = {
  // Auth
  createConsultationRequest: (data) => apiFetch('/consultations/requests', { method: 'POST', body: JSON.stringify({ ...data, page_version: PAGE_VERSION }) }),
  register: (data) => apiFetch('/auth/register', { method: 'POST', body: JSON.stringify({ ...data, page_version: PAGE_VERSION }) }),
  resendCode: (code_id) => apiFetch('/auth/code/resend', { method: 'POST', body: JSON.stringify({ code_id }) }),
  forgotPassword: (email) => apiFetch('/auth/password/forgot', { method: 'POST', body: JSON.stringify({ email }) }),
  resetPassword: (data) => apiFetch('/auth/password/reset', { method: 'POST', body: JSON.stringify(data) }),
  verifyRegistration: (data) => apiFetch('/auth/register/verify', { method: 'POST', body: JSON.stringify(data) }),
  login: (data) => apiFetch('/auth/login', { method: 'POST', body: JSON.stringify(data) }),
  logout: () => apiFetch('/auth/logout', { method: 'POST' }),
  getMe: () => apiFetch('/auth/me'),

  // Profile (every role: view/edit own details)
  getProfile: () => apiFetch('/profile'),
  updateProfile: (data) => apiFetch('/profile', { method: 'PATCH', body: JSON.stringify(data) }),
  changePassword: (data) => apiFetch('/profile/password', { method: 'POST', body: JSON.stringify(data) }),

  // Dashboard
  getDashboard: () => apiFetch('/dashboard'),
  getClientDashboard: () => apiFetch('/dashboard/client'),
  getAdvocateDashboard: () => apiFetch('/dashboard/advocate'),
  getConsultations: () => apiFetch('/dashboard/consultations'),

  // Cases (court-filed, formerly "Matters" in CRM)
  getCases: () => apiFetch('/cases'),
  getCase: (id) => apiFetch(`/cases/${id}`),
  createCase: (data) => apiFetch('/cases', { method: 'POST', body: JSON.stringify(data) }),
  updateCaseStatus: (id, status) => apiFetch(`/cases/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  updateCase: (id, data) => apiFetch(`/cases/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  getCaseTimeline: (id) => apiFetch(`/cases/${id}/timeline`),
  assignAdvocate: (id, data) => apiFetch(`/cases/${id}/assign`, { method: 'POST', body: JSON.stringify(data) }),

  // Lightweight Matters (consultation records, bench sessions, verticals)
  getMatters: () => apiFetch('/matters'),
  getMatter: (id) => apiFetch(`/matters/${id}`),
  createMatter: (data) => apiFetch('/matters', { method: 'POST', body: JSON.stringify(data) }),
  updateMatter: (id, data) => apiFetch(`/matters/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  convertMatterToCase: (id, data) => apiFetch(`/matters/${id}/convert-to-case`, { method: 'POST', body: JSON.stringify(data) }),
  getMatterNotes: (id) => apiFetch(`/matters/${id}/notes`),
  addMatterNote: (id, data) => apiFetch(`/matters/${id}/notes`, { method: 'POST', body: JSON.stringify(data) }),
  updateMatterNote: (id, noteId, data) => apiFetch(`/matters/${id}/notes/${noteId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteMatterNote: (id, noteId) => apiFetch(`/matters/${id}/notes/${noteId}`, { method: 'DELETE' }),
  getMatterDocumentsList: (id) => apiFetch(`/matters/${id}/documents`),
  uploadMatterDocument: async (matterId, file) => {
    const token = localStorage.getItem('clearcase_token');
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${API_BASE}/matters/${matterId}/documents`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    return data;
  },
  deleteMatterDocument: (id, docId) => apiFetch(`/matters/${id}/documents/${docId}`, { method: 'DELETE' }),
  addMatterAdvocate: (id, advocate_id) => apiFetch(`/matters/${id}/advocates`, { method: 'POST', body: JSON.stringify({ advocate_id }) }),
  removeMatterAdvocate: (id, advocateId) => apiFetch(`/matters/${id}/advocates/${advocateId}`, { method: 'DELETE' }),
  getInternalAdvocates: () => apiFetch('/users/advocates'),
  getMatterChat: (id) => apiFetch(`/matters/${id}/messages`),
  sendMatterMessage: (id, data) => apiFetch(`/matters/${id}/messages`, { method: 'POST', body: JSON.stringify(data) }),

  // Documents
  getMyDocuments: () => apiFetch('/documents/my'),
  getMatterDocuments: (matterId) => apiFetch(`/documents/matter/${matterId}`),
  uploadDocument: async (matterId, file, onProgress, isClientVisible = true) => {
    const token = localStorage.getItem('clearcase_token');
    const formData = new FormData();
    formData.append('file', file);
    formData.append('matter_id', matterId);
    formData.append('is_client_visible', isClientVisible ? '1' : '0');
    const res = await fetch(`${API_BASE}/documents/upload`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    return data;
  },
  deleteDocument: (id) => apiFetch(`/documents/${id}`, { method: 'DELETE' }),

  // Messages
  getMatterMessages: (matterId) => apiFetch(`/messages/matter/${matterId}`),
  sendMessage: (data) => apiFetch('/messages', { method: 'POST', body: JSON.stringify(data) }),
  getUnreadCount: () => apiFetch('/messages/unread-count'),

  // Hearings
  getMatterHearings: (matterId) => apiFetch(`/hearings/matter/${matterId}`),
  getUpcomingHearings: () => apiFetch('/hearings/upcoming'),
  createHearing: (data) => apiFetch('/hearings', { method: 'POST', body: JSON.stringify(data) }),
  updateHearing: (id, data) => apiFetch(`/hearings/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  // Invoices
  getInvoices: () => apiFetch('/invoices'),
  createInvoice: (data) => apiFetch('/invoices', { method: 'POST', body: JSON.stringify(data) }),
  updateInvoiceStatus: (id, status) => apiFetch(`/invoices/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),

  getInvoiceTargets: () => apiFetch('/invoices/targets'),
  downloadInvoice: async (id, number = 'invoice') => {
    const res = await fetch(`${API_BASE}/invoices/${id}/pdf`, { headers: { Authorization: `Bearer ${localStorage.getItem('clearcase_token')}` } });
    if (!res.ok) throw new Error('Could not download the invoice');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await res.blob());
    link.download = `${number}.pdf`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  },

  // UPI payments
  getFees: () => apiFetch('/payments/fees'),
  getPayTo: () => apiFetch('/payments/pay-to'),
  getBookingToPay: (id) => apiFetch(`/payments/order/${id}`),
  submitBookingPayment: (id, utr) => apiFetch(`/payments/order/${id}`, { method: 'POST', body: JSON.stringify({ utr }) }),
  failBookingPayment: (id) => apiFetch(`/payments/order/${id}/failed`, { method: 'POST' }),
  getPaymentAccess: () => apiFetch('/payments/access', { keepSession: true }),
  getPaymentSettings: () => apiFetch('/payments/settings'),
  savePaymentSettings: (data) => apiFetch('/payments/settings', { method: 'PUT', body: JSON.stringify(data) }),
  getMyPayments: () => apiFetch('/payments/mine'),
  getInvoiceToPay: (id) => apiFetch(`/payments/invoice/${id}`),
  submitPayment: (id, utr) => apiFetch(`/payments/invoice/${id}`, { method: 'POST', body: JSON.stringify({ utr }) }),
  getPayments: () => apiFetch('/payments'),
  getRefunds: () => apiFetch('/payments/refunds'),
  recordRefund: (id, reference) => apiFetch(`/payments/refunds/${id}`, { method: 'PATCH', body: JSON.stringify({ reference }) }),
  reviewPayment: (id, data) => apiFetch(`/payments/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  // Clients
  getClients: () => apiFetch('/clients'),
  getClient: (id) => apiFetch(`/clients/${id}`),

  // Advocates
  getAdvocates: ({ state, spec, available } = {}) => {
    const params = new URLSearchParams();
    if (state) params.append('state', state);
    if (spec) params.append('spec', spec);
    if (available) params.append('available', 'true');
    const query = params.toString() ? `?${params.toString()}` : '';
    return apiFetch(`/advocates${query}`);
  },
  getAdvocate: (id) => apiFetch(`/advocates/${id}`),
  getAdvocateAvailability: (id) => apiFetch(`/advocates/${id}/availability`),
  getAdvocateAvailableSlots: (id, date) => apiFetch(`/advocates/${id}/available-slots?date=${date}`),
  updateAdvocateAvailability: (id, availability) => apiFetch(`/advocates/${id}/availability`, { method: 'PUT', body: JSON.stringify({ availability }) }),
  getAdvocateEarnings: (id, period) => apiFetch(`/advocates/${id}/earnings?period=${period}`),
  getOnCallAdvocate: () => apiFetch('/advocates/on-call'),
  createAdvocate: (data) => apiFetch('/advocates/admin/create', { method: 'POST', body: JSON.stringify(data) }),
  deleteAdvocate: (userId) => apiFetch(`/advocates/admin/${userId}`, { method: 'DELETE' }),

  // Users
  getTeam: () => apiFetch('/users'),
  updateTeamMember: (id, data) => apiFetch(`/users/team/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  getNotifications: () => apiFetch('/users/notifications'),
  getUnreadNotifCount: () => apiFetch('/users/notifications/unread-count', { keepSession: true }),
  markAllNotifsRead: () => apiFetch('/users/notifications/read-all', { method: 'PATCH' }),
  markNotifRead: (id) => apiFetch(`/users/notifications/${id}/read`, { method: 'PATCH' }),

  // Consultation Requests & Sessions
  getConsultationRequests: () => apiFetch('/consultations/requests'),
  requestUrgentHelp: (data) => apiFetch('/consultations/urgent', { method: 'POST', body: JSON.stringify(data) }),
  getMyConsultationRequests: () => apiFetch('/consultations/my-requests'),
  getAdvocateConsultationRequests: (advocateId) => apiFetch(`/consultations/requests/${advocateId}`),
  updateConsultationRequestStatus: (requestId, status, reason) => apiFetch(`/consultations/requests/${requestId}`, { method: 'PUT', body: JSON.stringify({ status, reason }) }),
  updateConsultationSession: (sessionId, data) => apiFetch(`/consultations/sessions/${sessionId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  scheduleConsultationRequest: (requestId, data) => apiFetch(`/consultations/requests/${requestId}/schedule`, { method: 'POST', body: JSON.stringify(data) }),
  getConsultationSessions: (advocateId) => apiFetch(`/consultations/sessions/${advocateId}`),
  getConsultationSession: (sessionId) => apiFetch(`/consultations/${sessionId}/details`),
  joinConsultation: (sessionId) => apiFetch(`/consultations/${sessionId}/join`),
  joinBenchSession: (bookingId) => apiFetch(`/bench/bookings/${bookingId}/join`),
  getAllConsultationSessions: () => apiFetch('/consultations/sessions'),
  createConsultationSession: (data) => apiFetch('/consultations/sessions', { method: 'POST', body: JSON.stringify(data) }),

  // AI Guide
  askAI: (question) => apiFetch('/ai-guide/ask', { method: 'POST', body: JSON.stringify({ question }) }),
  getAIQuestions: () => apiFetch('/ai-guide/questions'),

  // The Bench
  getBenchJudges: ({ tier, area } = {}) => {
    const p = new URLSearchParams();
    if (tier && tier !== 'all') p.append('tier', tier);
    if (area && area !== 'all') p.append('area', area);
    const q = p.toString() ? `?${p.toString()}` : '';
    return apiFetch(`/bench/judges${q}`);
  },
  getBenchJudge: (id) => apiFetch(`/bench/judges/${id}`),
  getBenchJudgeSlots: (id, date) => apiFetch(`/bench/judges/${id}/slots${date ? `?date=${date}` : ''}`),
  getBenchServices: () => apiFetch('/bench/services'),
  createBenchBooking: (data) => apiFetch('/bench/bookings', { method: 'POST', body: JSON.stringify(data) }),
  getBenchBookingByRef: (ref) => apiFetch(`/bench/bookings/ref/${ref}`),
  getMyBenchSessions: () => apiFetch('/bench/my-sessions'),
  getBenchAdminBookings: (status) => apiFetch(`/bench/admin/bookings${status && status !== 'all' ? `?status=${status}` : ''}`),
  updateBenchBooking: (id, data) => apiFetch(`/bench/admin/bookings/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  getBenchAdminStats: () => apiFetch('/bench/admin/stats'),
  getBenchAdminJudges: () => apiFetch('/bench/admin/judges'),
  createBenchJudge: (data) => apiFetch('/bench/admin/judges', { method: 'POST', body: JSON.stringify(data) }),
  deleteBenchJudge: (id) => apiFetch(`/bench/admin/judges/${id}`, { method: 'DELETE' }),

  // Google Calendar admin
  getCalendarStatus: () => apiFetch('/admin/google-status'),
  getGoogleAuthUrl: () => apiFetch('/admin/google-auth'),
};
