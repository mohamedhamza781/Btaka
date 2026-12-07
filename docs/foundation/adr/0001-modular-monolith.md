# ADR-0001: Modular Monolith Architecture for Batka

Status: Accepted · 2026-11-30 · Owner: Batka Engineering

## Context

Batka is launching its MVP parcel delivery platform across all Gaza Strip governorates from a single central operations hub. The system serves four interfaces (Customer PWA, Merchant Portal, Courier PWA, Admin Dashboard) and must remain simple to deploy and operate while supporting future expansion into store discovery, product catalogs, and food delivery.

## Options Considered

1. Distributed Microservices (separate services for orders, pricing, payments, dispatch, notifications).
2. Modular Monolith with strict module boundaries (`orders`, `pricing`, `payments`, `dispatch`, `support`, `iam`) and a single primary relational database.
3. Serverless-only functions with distributed state.

## Decision

Option 2: Modular Monolith. One deployable backend application with one PostgreSQL database, where modules communicate exclusively through public TypeScript service interfaces and explicit Hexagonal Ports.

## Consequences

- Single deployment pipeline, unified structured logging, and atomic cross-module transactions (e.g., payment confirmation + order state transition).
- Clean module boundaries enable extracting high-volume subsystems (such as notifications or future marketplace discovery) later without rewriting domain logic.
- Architectural discipline is enforced by dependency boundary tests preventing cross-module internal imports.
