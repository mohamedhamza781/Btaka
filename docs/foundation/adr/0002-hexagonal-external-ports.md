# ADR-0002: Hexagonal Ports for Unfinalized External Providers

Status: Accepted · 2026-11-30 · Owner: Batka Engineering

## Context

Per `brief.md` Section 22, key external providers are not yet finalized before detailed implementation:
- Electronic payment gateway provider(s) (bank cards, e-wallets).
- Notification providers (WhatsApp Business API and SMS).
- Map/geocoding service used optionally by Admin to pin addresses.

## Decision

Isolate all external provider integrations behind explicit TypeScript Output Ports (`PaymentGatewayPort`, `NotificationPort`, `MapGeocodingPort`) in the domain/application layer. Concrete adapters reside strictly in `src/adapters/` and are verified with offline contract tests.

## Consequences

- Domain workflows (`orders`, `payments`, `dispatch`) can be built, unit-tested, and mutation-tested immediately using deterministic in-memory fake adapters.
- Multiple payment or notification providers can be supported simultaneously or swapped without modifying core business rules.
- Adapters must map external errors into typed `Result<T, E>` values and never leak raw provider exceptions into the domain.
