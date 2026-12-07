# Architecture: Batka (بتكه) Parcel Delivery Platform

> **Governance Foundation Document 04:** Architecture Drivers, Subsystem Boundaries & Topology.

---

## 1. Quality Attributes Driving Architectural Decisions

| Quality Attribute | Requirement Target | Architectural Implication |
| :--- | :--- | :--- |
| **Provider Independence** | Payment, WhatsApp, SMS, and Map providers are not yet finalized | Strict Hexagonal Ports & Adapters; domain depends only on TypeScript Port interfaces. |
| **Offline Resilience** | Couriers operate under intermittent Gaza connectivity | Courier PWA caches pre-loaded tasks locally and replays mutations with idempotency keys. |
| **Strict Access Isolation** | 4 distinct user roles with sensitive PII and financial data | Role-specific projection DTOs, RBAC middleware, and immutable append-only Audit Log. |
| **Future Extensibility** | Post-MVP expansion to store discovery, catalogs, and food delivery | Modular Monolith with clean module boundaries so new verticals plug in without rewrite. |
| **Arabic-First RTL UX** | Arabic-only, RTL, Light Mode, 70-20-10 color palette | CSS logical properties (`margin-inline-start`), semantic design tokens, tabular numbers. |

---

## 2. System Topology (Modular Monolith + Hexagonal Ports)

```mermaid
flowchart TD
    subgraph Interfaces ["Client Interfaces (Arabic RTL Light Mode)"]
        CPWA["Customer PWA (B2C)"]
        MPOR["Merchant Portal (B2B)"]
        DRVPWA["Courier PWA (Offline-First)"]
        ADMDASH["Admin Dashboard (Responsive)"]
    end

    subgraph Core ["Modular Monolith Domain Core"]
        ORD["Orders & Lifecycle Module"]
        PRC["Pricing & Agreements Module"]
        PAY["Payments & Refunds Module"]
        DSP["Dispatch & Courier Ops Module"]
        SUP["Complaints, Chat & Ratings Module"]
        IAM["Auth, RBAC & Audit Log Module"]
    end

    subgraph Ports ["Hexagonal Output Ports"]
        PP["PaymentGatewayPort"]
        NP["NotificationPort (In-App / WhatsApp / SMS)"]
        MP["MapGeocodingPort"]
        CLK["ClockPort & IdGeneratorPort"]
    end

    Interfaces --> Core
    Core --> Ports
    Core --> DB[("Primary Relational DB (PostgreSQL)")]
```

---

## 3. Module & Port Responsibilities

| Module / Port | Core Responsibility |
| :--- | :--- |
| **Orders & Lifecycle (`orders`)** | B2C/B2B order creation, 8-state FSM transitions, chronological timeline, edit/cancel requests, delivery failure handling. |
| **Pricing & Agreements (`pricing`)** | Dynamic B2C fee calculation (zone, distance, weight/volume, service tier) and custom B2B merchant agreements. |
| **Payments & Refunds (`payments`)** | Electronic payment initiation/verification, payment gating, and Admin-reviewed refund/compensation workflows. |
| **Dispatch & Courier Ops (`dispatch`)** | Manual courier assignment, offline-first task sync with idempotency, vehicle metadata, maintenance & leave requests. |
| **Support & Ratings (`support`)** | Text complaints (`NEW` -> `CLOSED`), Merchant/Courier-to-Admin saved chats, and post-delivery courier ratings (1–5 stars). |
| **IAM & Audit (`iam`)** | Guest/Customer/Merchant/Courier/Staff authentication, RBAC permission enforcement, operating hours/pause config, and immutable Audit Log. |
| **Hexagonal Ports** | `PaymentGatewayPort`, `NotificationPort`, `MapGeocodingPort`, `ClockPort` — swappable adapters with contract tests. |
