import React, { useRef } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { UnreadProvider } from './context/UnreadContext';
import Navbar from './components/Navbar';
import BottomNav from './components/BottomNav';
import PageFade from './components/PageFade';
import { IconDefs } from './components/Icon';
import Landing from './pages/Landing';
import AdvocatesList from './pages/AdvocatesList';
import AdvocateProfile from './pages/AdvocateProfile';
import BookConsultation from './pages/BookConsultation';
import ConsultationDetails from './pages/ConsultationDetails';
import Login from './pages/Login';
import Register from './pages/Register';
import ForgotPassword from './pages/ForgotPassword';
import VideoCall from './pages/VideoCall';
import Dashboard from './pages/Dashboard';
import CasesList from './pages/CasesList';
import CaseDetail from './pages/CaseDetail';
import AILegalGuide from './pages/AILegalGuide';
import DocumentVault from './pages/DocumentVault';
import SecureMessaging from './pages/SecureMessaging';
import Notifications from './pages/Notifications';
import Profile from './pages/Profile';
import PayInvoice from './pages/PayInvoice';
import PayBooking from './pages/PayBooking';
import AdvocateDashboard from './pages/AdvocateDashboard';
import CRMLayout from './pages/crm/CRMLayout';
import CRMHome from './pages/crm/CRMHome';
import CRMMatters from './pages/crm/CRMMatters';
import CRMCases from './pages/crm/CRMCases';
import CRMClients from './pages/crm/CRMClients';
import CRMTeam from './pages/crm/CRMTeam';
import CRMFinance from './pages/crm/CRMFinance';
import CRMPayments from './pages/crm/CRMPayments';
import CRMConsultations from './pages/crm/CRMConsultations';
import MattersList from './pages/matters/MattersList';
import MatterDetail from './pages/matters/MatterDetail';
import CorporateLanding from './pages/verticals/CorporateLanding';
import CreditDebitLanding from './pages/verticals/CreditDebitLanding';
import CyberCrimeLanding from './pages/verticals/CyberCrimeLanding';
import BCIDisclaimer from './components/BCIDisclaimer';
import UrgentHelp from './pages/UrgentHelp';
import CompliancePage from './pages/CompliancePage';
import CaseIntelligence from './pages/CaseIntelligence';
import CaseLibrary from './pages/CaseLibrary';
// Hidden until its buttons work: restore this import and the /case-strategy route below
// import CaseStrategy from './pages/CaseStrategy';
import CaseMonitoring from './pages/CaseMonitoring';
import BenchLanding from './pages/bench/BenchLanding';
import BenchDirectory from './pages/bench/BenchDirectory';
import BenchJudgeProfile from './pages/bench/BenchJudgeProfile';
import BenchSchedule from './pages/bench/BenchSchedule';
import BenchConfirmed from './pages/bench/BenchConfirmed';
import BenchHowItWorks from './pages/bench/BenchHowItWorks';
import BenchServices from './pages/bench/BenchServices';
import BenchMySessions from './pages/bench/BenchMySessions';
import JudgeLogin from './pages/bench/JudgeLogin';
import JudgeDashboard from './pages/bench/JudgeDashboard';
import JudgeSessionDetails from './pages/bench/JudgeSessionDetails';
import CRMBench from './pages/crm/CRMBench';
import { homeFor, CRM_PAGE_ROLES } from './utils/roleHome';
import useNewVersion from './utils/useNewVersion';
import './App.css';

// Sends signed-out visitors to sign in, then back to the page they opened (such as
// from an email). Someone who has just signed out goes to the plain sign-in page.
function ToLogin() {
  const { pathname, search } = useLocation();
  return <Navigate to="/login" replace state={{ from: pathname + search }} />;
}

function useSignedOutRedirect(user) {
  const wasSignedIn = useRef(false);
  if (user) wasSignedIn.current = true;
  return wasSignedIn.current ? <Navigate to="/login" /> : <ToLogin />;
}

function PrivateRoute({ children }) {
  const { user, loading } = useAuth();
  const toLogin = useSignedOutRedirect(user);
  if (loading) return <div className="loading">Loading...</div>;
  return user ? children : toLogin;
}

function ClientRoute({ children }) {
  const { user, loading } = useAuth();
  const toLogin = useSignedOutRedirect(user);
  if (loading) return <div className="loading">Loading...</div>;
  if (!user) return toLogin;
  if (user.role !== 'client') return <Navigate to={homeFor(user.role)} replace />;
  return children;
}

function InternalRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="loading">Loading...</div>;
  if (!user) return <Navigate to="/login" />;
  if (user.role === 'client') return <Navigate to="/dashboard" />;
  if (user.role === 'judge') return <Navigate to="/judge/dashboard" />;
  return children;
}

// Guards a CRM page by role; other roles go to their own home page
function CrmPage({ path, children }) {
  const { user } = useAuth();
  const allowed = CRM_PAGE_ROLES[path];
  if (allowed && user && !allowed.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return children;
}

function RoleOnly({ roles, children }) {
  const { user } = useAuth();
  if (user && !roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return children;
}

function JudgeRoute({ children }) {
  const { user, loading } = useAuth();
  const toLogin = useSignedOutRedirect(user);
  if (loading) return <div className="loading">Loading...</div>;
  if (!user) return toLogin;
  if (user.role !== 'judge') return <Navigate to={homeFor(user.role)} replace />;
  return children;
}

function ClientLayout({ children }) {
  return (
    <>
      <Navbar />
      {children}
      <BottomNav />
    </>
  );
}

function InternalLayout({ children }) {
  return (
    <>
      <Navbar />
      {children}
    </>
  );
}

function AppRoutes() {
  useNewVersion();
  return (
    <>
      <IconDefs />
      <BCIDisclaimer />
      <PageFade>
      <Routes>
      {/* Public routes */}
      <Route path="/" element={<Landing />} />
      <Route path="/advocates" element={<AdvocatesList />} />
      <Route path="/advocates/:id" element={<AdvocateProfile />} />
      <Route path="/book" element={<BookConsultation />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/call/:sessionId" element={<PrivateRoute><VideoCall /></PrivateRoute>} />
      <Route path="/call/bench/:bookingId" element={<PrivateRoute><VideoCall /></PrivateRoute>} />
      <Route path="/ai-guide" element={<><Navbar /><AILegalGuide /><BottomNav /></>} />
      <Route path="/urgent" element={<UrgentHelp />} />
      <Route path="/compliance" element={<CompliancePage />} />
      <Route path="/corporate" element={<CorporateLanding />} />
      <Route path="/credit-debit" element={<CreditDebitLanding />} />
      <Route path="/cyber-crime" element={<CyberCrimeLanding />} />
      <Route path="/intelligence" element={<CaseIntelligence />} />
      <Route path="/case-library" element={<CaseLibrary />} />
      {/* <Route path="/case-strategy" element={<CaseStrategy />} /> */}
      <Route path="/case-monitoring" element={<CaseMonitoring />} />

      {/* The Bench — standalone feature, own nav, no existing layout */}
      <Route path="/bench" element={<BenchLanding />} />
      <Route path="/bench/directory" element={<BenchDirectory />} />
      <Route path="/bench/how-it-works" element={<BenchHowItWorks />} />
      <Route path="/bench/services" element={<BenchServices />} />
      <Route path="/bench/judges/:id" element={<BenchJudgeProfile />} />
      <Route path="/bench/schedule/:judgeId" element={<BenchSchedule />} />
      <Route path="/bench/confirmed/:ref" element={<PrivateRoute><BenchConfirmed /></PrivateRoute>} />
      <Route path="/bench/my-sessions" element={<BenchMySessions />} />

      {/* Judge Portal Routes */}
      <Route path="/judge/login" element={<JudgeLogin />} />
      <Route path="/judge/dashboard" element={<JudgeRoute><JudgeDashboard /></JudgeRoute>} />
      <Route path="/judge/session/:bookingId" element={<JudgeRoute><JudgeSessionDetails /></JudgeRoute>} />

      {/* Client routes */}
      <Route path="/dashboard" element={
        <ClientRoute><ClientLayout><Dashboard /></ClientLayout></ClientRoute>
      } />
      <Route path="/advocate-dashboard" element={
        <PrivateRoute><RoleOnly roles={['senior_advocate', 'junior_advocate']}><ClientLayout><AdvocateDashboard /></ClientLayout></RoleOnly></PrivateRoute>
      } />
      <Route path="/consultation/:id" element={
        <PrivateRoute><ClientLayout><ConsultationDetails /></ClientLayout></PrivateRoute>
      } />
      <Route path="/pay/booking/:orderId" element={
        <ClientRoute><ClientLayout><PayBooking /></ClientLayout></ClientRoute>
      } />
      <Route path="/pay/:invoiceId" element={
        <ClientRoute><ClientLayout><PayInvoice /></ClientLayout></ClientRoute>
      } />
      <Route path="/cases" element={
        <ClientRoute><ClientLayout><CasesList /></ClientLayout></ClientRoute>
      } />
      <Route path="/cases/:id" element={
        <PrivateRoute><ClientLayout><CaseDetail /></ClientLayout></PrivateRoute>
      } />
      <Route path="/documents" element={
        <PrivateRoute><ClientLayout><DocumentVault /></ClientLayout></PrivateRoute>
      } />
      <Route path="/chat" element={
        <PrivateRoute><RoleOnly roles={['managing_partner', 'advisor', 'senior_advocate', 'junior_advocate', 'judge', 'client']}><ClientLayout><SecureMessaging /></ClientLayout></RoleOnly></PrivateRoute>
      } />
      <Route path="/notifications" element={
        <PrivateRoute><ClientLayout><Notifications /></ClientLayout></PrivateRoute>
      } />
      <Route path="/profile" element={
        <PrivateRoute><ClientLayout><Profile /></ClientLayout></PrivateRoute>
      } />
      <Route path="/matters" element={
        <PrivateRoute><RoleOnly roles={['managing_partner', 'advisor', 'senior_advocate', 'junior_advocate', 'judge', 'client']}><ClientLayout><MattersList /></ClientLayout></RoleOnly></PrivateRoute>
      } />
      <Route path="/matters/:id" element={
        <PrivateRoute><RoleOnly roles={['managing_partner', 'advisor', 'senior_advocate', 'junior_advocate', 'judge', 'client']}><ClientLayout><MatterDetail /></ClientLayout></RoleOnly></PrivateRoute>
      } />

      {/* CRM (internal) routes */}
      <Route path="/crm" element={
        <InternalRoute><InternalLayout><CRMLayout /></InternalLayout></InternalRoute>
      }>
        <Route index element={<CrmPage path="/crm"><CRMHome /></CrmPage>} />
        <Route path="matters" element={<CrmPage path="/crm/matters"><CRMMatters /></CrmPage>} />
        <Route path="cases" element={<CrmPage path="/crm/cases"><CRMCases /></CrmPage>} />
        <Route path="clients" element={<CrmPage path="/crm/clients"><CRMClients /></CrmPage>} />
        <Route path="team" element={<CrmPage path="/crm/team"><CRMTeam /></CrmPage>} />
        <Route path="finance" element={<CrmPage path="/crm/finance"><CRMFinance /></CrmPage>} />
        {/* Open to the roles the managing partner chose; the server refuses the others */}
        <Route path="payments" element={<CRMPayments />} />
        <Route path="consultations" element={<CrmPage path="/crm/consultations"><CRMConsultations /></CrmPage>} />
        <Route path="bench" element={<CrmPage path="/crm/bench"><CRMBench /></CrmPage>} />
      </Route>

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" />} />
      </Routes>
      </PageFade>
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <UnreadProvider>
          <AppRoutes />
        </UnreadProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
