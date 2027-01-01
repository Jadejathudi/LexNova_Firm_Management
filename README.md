# ClearCase - Transparent Legal Services Platform

ClearCase is a comprehensive legal services platform designed to connect clients directly with verified advocates in India. Built with transparency, security, and user experience in mind, ClearCase revolutionizes how legal services are accessed and managed.

## Features

### For Clients

#### Public Features
- **Landing Page**: Dynamic hero section with rotating statistics, feature highlights, and clear call-to-actions
- **Advocate Directory**: Browse and filter verified advocates by specialization, location, and availability
- **Advocate Profiles**: Detailed profiles with experience, success rates, languages, and notable cases
- **Paid Consultation Booking**: 30-minute consultations with a chosen advocate, confirmed once the UPI payment is checked
- **User Registration**: Secure account creation with phone verification

#### Client Dashboard
- **Case Management**: Track all active and past matters with real-time status updates
- **Document Vault**: Secure storage and access to all case-related documents
- **Secure Messaging**: Encrypted communication with assigned advocates
- **Hearing Notifications**: Automated alerts for upcoming court dates and deadlines
- **Billing Transparency**: Clear invoices with detailed breakdowns and payment tracking

#### Consultation & Sessions
- **Video/Phone Consultations**: Integrated video calling with session timers
- **Live Session Management**: Real-time collaboration during active consultations
- **Session Recording**: Optional recording for future reference (with consent)
- **Post-Session Notes**: Automatic generation of consultation summaries

#### Retainer Agreements
- **Flexible Retainer Plans**: Essential, Standard, and Premium retainer options
- **Ongoing Support**: Continuous legal support for retained clients
- **Priority Scheduling**: Fast-tracked consultations and hearings
- **Dedicated Communication**: Direct access to retained advocate

### For Advocates

#### Advocate Dashboard
- **Request Management**: Review and accept/reject consultation requests
- **Calendar Integration**: Visual calendar with scheduled sessions and hearings
- **Client Management**: Manage retained clients and their matters
- **Earnings Tracking**: Real-time earnings dashboard with detailed breakdowns

#### Practice Management
- **Profile Management**: Comprehensive profile with specializations, experience, and credentials
- **Availability Settings**: Flexible scheduling and availability management
- **Document Management**: Secure storage of case files and templates
- **Performance Analytics**: Success rates, client satisfaction, and practice insights

#### Session Management
- **Live Sessions**: Professional video interface for client consultations
- **Session Notes**: Private notes and case documentation
- **Follow-up Tasks**: Automated task creation from session discussions
- **Client Feedback**: Post-session feedback collection

### For Internal Staff (CRM)

#### Management Dashboard
- **Firm Overview**: Key metrics, active matters, and financial summaries
- **Team Management**: Advocate assignments, performance tracking, and scheduling
- **Client Relationship Management**: Comprehensive client profiles and history
- **Financial Management**: Invoice generation, payment tracking, and financial reporting

#### Matter Management
- **Case Lifecycle Tracking**: From intake to resolution with detailed status updates
- **Document Management**: Centralized document storage with version control
- **Hearing Management**: Court date tracking, notifications, and outcome recording
- **Conflict Checking**: Automated conflict of interest detection

#### Administrative Features
- **User Management**: Role-based access control for all staff types
- **Audit Logging**: Comprehensive activity logging for compliance
- **Notification System**: Automated alerts for important events
- **Reporting**: Advanced analytics and custom report generation

## Technology Stack

### Frontend
- **React 18**: Modern React with hooks and functional components
- **React Router**: Client-side routing for single-page application
- **CSS Modules**: Scoped styling with custom design system
- **Responsive Design**: Mobile-first approach with cross-device compatibility

### Backend
- **Node.js**: Server-side JavaScript runtime
- **Express.js**: Web application framework
- **SQLite**: Lightweight database with better-sqlite3
- **JWT Authentication**: Secure token-based authentication
- **bcrypt**: Password hashing for security

### Security & Compliance
- **DPDP Act 2023 Compliance**: Data protection and privacy compliance
- **End-to-end Encryption**: Secure communication channels
- **Role-based Access Control**: Granular permissions system
- **Audit Logging**: Comprehensive activity tracking

## Getting Started

### Prerequisites
- Node.js 18+
- npm or yarn
- Git

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/yourusername/clearcase-legal-platform.git
   cd clearcase-legal-platform
   ```

2. **Install server dependencies**
   ```bash
   cd server
   npm install
   ```

3. **Install client dependencies**
   ```bash
   cd ../client
   npm install
   ```

4. **Set up the database**

   Create `server/.env` with `DATABASE_URL`, `JWT_SECRET` and `MANAGING_PARTNER_PASSWORD`, then:
   ```bash
   cd ../server
   npm run setup
   npm run migrate
   ```

5. **Start the development servers**

   Terminal 1 (Server):
   ```bash
   cd server
   npm start
   ```

   Terminal 2 (Client):
   ```bash
   cd client
   npm start
   ```

6. **Access the application**
   - Client app: http://localhost:3000
   - Server API: http://localhost:5001

### First Account

`npm run setup` adds the managing partner named in `server/db/setup.js`, with the password in `MANAGING_PARTNER_PASSWORD`. It never changes an account that already exists, and deploys don't run it. The managing partner adds the rest of the team in the app.

Never commit database backups or passwords.

## API Documentation

### Authentication Endpoints
- `POST /api/auth/login` - User login
- `POST /api/auth/register` - Start registration (emails a 6-digit code)
- `POST /api/auth/code/resend` - Send a new sign-up or reset code
- `POST /api/auth/register/verify` - Enter the code; creates the account and signs in. Run `npm run migrate:email-verification` once per database first
- `POST /api/auth/password/forgot` - Email a password reset code
- `POST /api/auth/password/reset` - Enter the code and save a new password
- Sign-in and code requests are limited per email and address (`server/lib/limits.js`)
- `GET /api/reminders/run` - Email everyone who has something booked tomorrow. Vercel Cron calls it daily (`server/vercel.json`) and needs `CRON_SECRET`
- `POST /api/auth/logout` - User logout

### UPI Payment Endpoints
Clients pay the firm's own UPI ID, number or QR code, then enter the reference number. Staff confirm it by hand. The database tables it needs are added automatically on deploy (see Database Updates).

A client's consultation or Urgent Help request waits in `booking_orders` until its payment is confirmed. Confirming creates the booking, its matter and a paid invoice, and sends the client one email with the invoice attached (`server/lib/bookings.js`). Staff book without paying.

A booking is `awaiting_payment` for 5 minutes, `checking` for up to 1 hour once the client enters the transaction number, then `confirmed` or `failed`. Nobody else can book its time while it is being paid or checked. It fails when no number arrives in time, the client says the payment did not work, or staff do not find the money or do not check within the hour. An unchecked payment stays on the list: staff can still confirm it, or the client can enter the same number on a new booking. The time is then free again and the client is told by email and in the app. A client who did pay can still enter the number on a failed booking. Bookings that ran out of time are failed within about a minute of any request to the server, and by the daily reminders job.

UPI payments are on by default and use the firm's details in `server/lib/paymentSettings.js` until the managing partner saves others on their profile. There they also choose which roles can check payments (billing at first), the messages clients see about when we get back to them, and the advocate on call. Urgent Help alerts go to the managing partner and the advocate on call, in the app only.

- `GET /api/payments/fees` - Consultation and Urgent Help fees, and the messages to clients (public)
- `GET /api/payments/pay-to` - UPI details behind the Pay icon in the signed-in top bar (display only)
- `GET`, `PUT /api/payments/settings` - UPI details, fees, messages, roles that check payments, advocate on call, and the name and address on invoices (managing partner)
- `POST /api/consultations/requests`, `POST /api/consultations/urgent` - Ask for a booking; returns `order_id` to pay for (client)
- `GET`, `POST /api/payments/order/:id` - Booking and UPI details; report a payment (client)
- `POST /api/payments/order/:id/failed` - The payment did not work, so fail the booking (client)
- `GET`, `POST /api/payments/invoice/:id` - Invoice and UPI details; report a payment (client)
- `GET /api/payments/mine` - Payment status of the client's invoices, and bookings being paid, checked or recently failed
- `GET /api/payments/access` - Whether the signed-in person can check payments
- `GET /api/payments`, `PATCH /api/payments/:id` - Reported payments; mark received or not received (managing partner and the roles they chose)
- `GET /api/payments/refunds`, `PATCH /api/payments/refunds/:id` - Refunds for cancelled consultations; record that one was sent (managing partner, billing)
- `GET /api/invoices/:id/pdf` - Download an invoice
- `POST /api/invoices` - Raise an invoice for a case (`matter_id`) or a matter (`light_matter_id`). No GST is added for now. The due date can't be in the past
- `PATCH /api/invoices/:id/status` - Send, mark paid or waive. A paid invoice stays paid; unpaid ones become overdue the day after their due date

### Client Endpoints
- `GET /api/matters` - Get user's matters
- `GET /api/matters/:id` - Get specific matter details
- `GET /api/documents` - Get user's documents
- `POST /api/messages` - Send message

### Consultation Changes
`PATCH /api/consultations/sessions/:id` with an `action` of `complete`, `move` or `cancel` (front desk, or the session's own advocate). Completing a paid consultation adds the fee to the advocate's pending earnings. Cancelling or declining a paid one records a refund to send (`server/lib/sessions.js`). Refunds are sent by hand outside ClearCase.

Bookings must fall in the advocate's working hours (`server/lib/slots.js`). An advocate with open consultations cannot be deleted, and past ones are kept after a delete.

### Advocate Endpoints
- `GET /api/advocate/requests` - Get consultation requests
- `POST /api/advocate/requests/:id/respond` - Respond to request
- `GET /api/advocate/calendar` - Get calendar events

### CRM Endpoints
- `GET /api/crm/matters` - Get all matters
- `GET /api/crm/clients` - Get all clients
- `GET /api/crm/team` - Get team members
- `GET /api/crm/finance` - Get financial data

## Allowed Websites

Only ClearCase's own addresses can use the API from a browser (`server/lib/cors.js`): `CLIENT_URL`, clearcase.in, the client's Vercel addresses, and localhost on your own computer. Add others in `ALLOWED_ORIGINS`, separated by commas.

The server runs in Singapore (`regions` in `server/vercel.json`), to be near the database. Vercel keeps the public advocate and judge lists for a minute, so a change can take a moment to show to visitors.

## Database Updates

Every Vercel deploy of the server runs `server/db/migrate.js` first (the `vercel-build` script). It applies each step in its list once per database, using that environment's `DATABASE_URL`. If a step fails, the deploy stops and the live version keeps running. For a database used only on your own computer, run `npm run migrate` in `server`.

## Database Schema

The application uses SQLite with the following main tables:
- `users` - User accounts and roles
- `clients` - Client information
- `matters` - Legal matters/cases
- `hearings` - Court hearing records
- `documents` - File storage metadata
- `invoices` - Billing and payment records
- `messages` - Secure messaging
- `consultations` - Consultation bookings

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

This project is licensed under the MIT License - see the LICENSE file for details.

## Support

For support and questions:
- Email: support@clearcase.in
- Phone: +91 40 4567 8900
- Documentation: [Internal Wiki]

## Roadmap

### Phase 1 (Current)
- ✅ Client registration and authentication
- ✅ Advocate directory and profiles
- ✅ Basic consultation booking
- ✅ CRM for internal management

### Phase 2 (Upcoming)
- 🔄 Video consultation integration
- 🔄 Advanced document management
- 🔄 Mobile app development
- 🔄 AI-powered legal research

### Phase 3 (Future)
- 📋 Court integration APIs
- 📋 Multi-language support
- 📋 Advanced analytics
- 📋 Third-party integrations

---

**ClearCase** - Making legal services transparent, accessible, and efficient for everyone in India.