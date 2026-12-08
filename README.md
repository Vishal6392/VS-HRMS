# GridNest HRMS - Multi-Shift Attendance & Workforce Operations Platform

Production-ready, responsive web application for employee attendance, break tracking, shift rosters, geofenced verification, and payroll-ready reporting.

---

## 🌟 Key Features

1. **Role-Based Access**:
   - **Employee**: Mobile-first dashboard, today's shift card, one-touch punch, live duration counters, break management, personal attendance history, break logs, profile & forced first-login password change.
   - **HR / SuperAdmin**: Desktop SaaS dashboard, KPI metrics, live attendance explorer, employee master CRUD, shift & roster management, geofence & photo verification, Excel/CSV exports, month lock controls, and administrative audit logs.

2. **Shift Engine Architecture**:
   - **General Shift**: Daytime schedule with grace period, late detection, and overtime calculation.
   - **Night Shift**: Crosses midnight safely without false absences.
   - **Split Shift**: Two duty segments in one day with accurate net hours.

3. **Security & Audit Controls**:
   - Strict environment secret validation (`JWT_SECRET`, `REFRESH_TOKEN_SECRET`), short-lived access tokens + `httpOnly` rotating refresh cookies, login lockout protection, rate limiting, Helmet security headers, OTP-verified password resets, and hard payroll month-lock guards across all attendance/roster write paths.

---

## 🚀 Quick Start (Local Development)

### Prerequisites
- Node.js (v18+)
- MongoDB (In `development`, if `MONGODB_URI` is empty, embedded in-memory MongoDB starts automatically; in `production`, `MONGODB_URI` is strictly required)

### Installation & Run

1. Install dependencies:
   ```bash
   npm run install-all
   ```

2. Configure environment variables (copy `.env.example` to `server/.env` and set strong `JWT_SECRET`, `REFRESH_TOKEN_SECRET`, and `SUPERADMIN_*` values).

3. Run development servers:
   ```bash
   npm run dev
   ```

4. Run tests:
   ```bash
   npm test
   ```

5. Open your browser at `http://localhost:5173`.

---

## ☁️ Deployment on Render

Pre-configured via [render.yaml](render.yaml):
1. Connect your repository in Render via **New +** -> **Blueprint**.
2. Configure required secrets (`MONGODB_URI`, `CLIENT_URL`, `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`).
3. Render automatically builds `client/dist` and launches Express from `server/src/index.js`.
