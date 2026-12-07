# Brief: Batka (بتكه) — Parcel Delivery Platform

> **Governance Foundation Document 01:** High-Level Vision, Purpose & Boundaries.  
> **Source:** Derived from `brief.md` (Version 1.0, November 2026)  
> **Geographic Scope:** Gaza Strip, Palestine (All Governorates)  
> **Primary Language (UI):** Arabic (RTL, Light Mode in MVP)

---

## 1. Problem Statement

Parcel delivery operations in the Gaza Strip face significant operational friction for both individuals and merchants due to:

- Reliance on manual coordination, phone calls, and ad-hoc messaging to send and track parcels.
- Difficulty organizing intra-governorate and inter-governorate delivery requests.
- Lack of a unified system connecting customers, merchants, couriers, and operations administration.
- Poor visibility into real-time order status, chronological milestones, and pickup/delivery timestamps.
- Complexity in managing orders across multiple merchants and varying pricing agreements.
- Ambiguous handling of failed deliveries, cancellations, and damaged or lost parcels.

Batka operates as a **direct-operations parcel delivery company** (managing its own employed couriers and operations, NOT a third-party courier marketplace). The platform digitizes the full delivery lifecycle from order creation and pricing through electronic payment, manual courier dispatch, pickup, and final delivery or exception handling.

---

## 2. Target Audience & Interfaces

| Persona / Interface | Role & Value Proposition |
| :--- | :--- |
| **Individuals (Customer PWA)** | Send parcels door-to-door or arrange pickup of off-platform store purchases; create orders as guest or registered user, pay electronically, track timeline, and rate couriers. |
| **Merchants & Businesses (Merchant Portal)** | Single-account portal (provisioned by Admin) to submit delivery orders for customers who ordered via phone/WhatsApp, manage readiness state, view agreement pricing, and chat with Admin. |
| **Batka Couriers (Courier PWA)** | Employed drivers using an offline-capable PWA to view assigned active tasks only, update pickup/delivery/failure states via buttons, submit maintenance/leave requests, and chat with Admin. |
| **Operations & Admin (Admin Dashboard)** | Responsive web dashboard for a single central operations hub: manual courier dispatch, dynamic/merchant pricing, operating hours/pause controls, RBAC, immutable audit logs, refunds, and support. |

---

## 3. Success Metrics (MVP)

- Total orders created and successfully completed.
- Delivery success rate (completed vs. failed/cancelled).
- Average time from order creation to courier assignment.
- Average pickup and delivery turnaround time.
- Failed delivery rate and breakdown by failure reason.
- Repeat order volume from individuals and active merchant count.
- Average courier rating (1–5 stars) from completed orders.
- Total order payment volume, refund volume, and demand distribution by governorate/area.

---

## 4. Strict Boundaries: In-Scope (MVP) vs. Out-of-Scope

### In-Scope (MVP v1.0)
- **Parcel Delivery Only:** Standard parcels transportable under normal operating conditions (food, medicine, and special-handling items excluded; Admin evaluates exceptions).
- **Geographic Operations:** All Gaza Strip governorates (intra- and inter-governorate) managed from a single central hub (no independent branch system).
- **Electronic Payment Only:** No Cash on Delivery (COD); per-order payment via pluggable payment gateway port (no prepaid wallet/credit balance for merchants in MVP).
- **Manual Dispatch:** Admin manually assigns employed couriers to orders.
- **Arabic-Only RTL Light-Mode UI:** Customer and Courier PWAs + Merchant Portal + Responsive Admin Dashboard.

### Out-of-Scope (Deferred to Post-MVP Roadmap)
- In-app browsing of stores/restaurants, product catalogs, menus, or direct marketplace ordering.
- Food delivery, personal shopping/purchasing on behalf of customers, or POS integrations.
- Operating as a marketplace for external delivery companies.
- Live GPS tracking of couriers or standalone fleet/payroll/expense accounting systems.
- Promo/discount coupons, photo/signature/OTP proof of delivery, or PDF waybill/invoice generation.
- Bulk Excel order upload or advanced analytics for merchants.
