# Batka (بتكه) — Parcel Delivery Platform

> **Direct-Operations Parcel Delivery Platform for the Gaza Strip**  
> **Arabic RTL Light-Mode Interfaces · Hexagonal Modular Monolith · Electronic Payment & Receipt Verification**

---

## Overview

**Batka (بتكه)** is a parcel delivery operations platform serving individuals, merchants, employed couriers, and central operations across all governorates of the Gaza Strip (`NORTH_GAZA`, `GAZA`, `MIDDLE_AREA`, `KHAN_YUNIS`, `RAFAH`).

The platform digitizes the end-to-end delivery lifecycle — from distance/zone-based fee calculation and electronic payment with transfer receipt verification, through operations approval, manual courier dispatch, offline-capable field execution, and exception/complaint handling.

---

## Platform Interfaces

| Interface | Module | Primary Capabilities |
| :--- | :--- | :--- |
| **Customer PWA** | `client/src/modules/customer/` | Create B2C orders (door-to-door or store pickup) as guest or registered user, upload bank/e-wallet transfer receipt images, track order timeline, request edits/cancellations, submit complaints, and rate couriers. |
| **Merchant Portal** | `client/src/modules/merchant/` | Admin-provisioned business accounts, B2B order creation with agreement-based pricing, parcel readiness workflow (`NEEDS_PREPARATION` -> `READY_FOR_PICKUP`), transfer receipt attachment, assigned courier info, and Admin chat. |
| **Courier PWA** | `client/src/modules/courier/` | Offline-capable task list showing active assigned orders only, idempotent status updates (`PARCEL_PICKED_UP`, `OUT_FOR_DELIVERY`, `DELIVERED`, `DELIVERY_FAILED`), availability toggles, and maintenance/leave requests. |
| **Admin & Operations Dashboards** | `client/src/modules/admin/` | Central dispatch & ops approval (`AdminView.tsx` & `OpsMonitorView.tsx`), transfer receipt image inspection & zoom verification, manual & scheduled daily intake blackout windows, zone/distance pricing, RBAC, immutable audit logs, refunds, and support. |

---

## Key Features

- **8-State Order Lifecycle FSM:** `CREATED` -> `AWAITING_COURIER_ASSIGNMENT` -> `COURIER_ASSIGNED` -> `PARCEL_PICKED_UP` -> `OUT_FOR_DELIVERY` -> `DELIVERED` / `DELIVERY_FAILED` / `CANCELLED`.
- **Electronic Payment & Receipt Verification:** Customers and merchants attach bank transfer or e-wallet receipt images (`PaymentTransaction.receiptUrl`), which are sanitized, persisted, and displayed in both Admin and Operations dashboards with full-size zoom preview.
- **Manual & Scheduled Order Intake Blackout:** Admin and Operations can pause intake manually or configure a recurring daily blackout window (`blackoutStart` – `blackoutEnd` in `Asia/Gaza` timezone, supporting both same-day and overnight ranges) enforced across B2C and B2B order endpoints and UIs.
- **Hexagonal Architecture & Result Types:** Domain logic under `server/modules/` communicates through explicit Port interfaces with Prisma/PostgreSQL adapters in `server/adapters/prisma/` and returns typed `Result<T, E>` envelopes.
- **Real-Time Notifications & RBAC:** In-app realtime event hub (`server/modules/support/realtime-hub.ts`), role-based staff permissions, and append-only `AuditLog` entries.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Material UI (`@mui/material` 6), Vite 6
- **Backend:** Node.js, Express 4, TypeScript (`tsx`)
- **Database:** PostgreSQL with Prisma ORM 6 (`prisma/schema.prisma`)
- **Testing:** Node.js native test runner (`node --test` / `tsx --test`)

---

## Project Structure

```text
├── client/                  # React + MUI + Vite frontend (RTL Arabic UI)
│   └── src/
│       ├── components/      # Shared shell, KPI cards, receipt preview, notifications
│       ├── hooks/           # Realtime notifications hook
│       ├── modules/         # admin, auth, courier, customer, merchant, welcome
│       └── utils/           # Client-side image compression helpers
├── server/                  # Express + TypeScript modular monolith backend
│   ├── adapters/prisma/     # Concrete Prisma repository adapters
│   ├── modules/             # admin, dispatch, iam, merchants, operations, orders, payments, pricing, support
│   └── shared/              # Domain types, container, in-memory fallback store
├── prisma/                  # Prisma schema, migrations, and seed script
├── tests/                   # Unit and API integration tests
└── docs/                    # Architecture, domain specs, threat models, and standards
```

---

## Getting Started

### Prerequisites

- Node.js 20+
- PostgreSQL database

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment

Copy `.env.example` to `.env` and set your PostgreSQL connection string (`DATABASE_URL`):

```bash
cp .env.example .env
```

### 3. Setup Database

```bash
npm run db:generate
npm run db:migrate
npm run db:seed
```

### 4. Run Development Servers

Run the backend API (default port `3001`, configurable via `PORT`) and the Vite frontend:

```bash
# Terminal 1 — Backend API
npm run dev:api

# Terminal 2 — Frontend Web App
npm run dev:web
```

> By default, [vite.config.ts](vite.config.ts) proxies `/api` requests to `http://localhost:3001`.

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev:api` | Start the Express backend in watch mode (`server/index.ts`) |
| `npm run dev:web` | Start the Vite frontend dev server |
| `npm run build:web` | Build the production frontend bundle into `dist/client` |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm run test:root` | Run all Batka unit and API integration tests (`tests/**/*.test.ts`) |
| `npm run db:generate` | Generate Prisma Client |
| `npm run db:migrate` | Apply Prisma database migrations |
| `npm run db:seed` | Seed initial development data |
| `npm run secrets` | Scan repository for leaked secrets |

---

## License

MIT
