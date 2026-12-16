# Approved dependencies

Every dependency is pinned to an exact version and listed here before it is installed.
An agent never adds a row: it proposes one in the pull request, and a person approves it.

| Package           | Version | License    | Why we need it                        | Approved by       |
| ----------------- | ------- | ---------- | ------------------------------------- | ----------------- |
| @emotion/react    | 11.14.0 | MIT        | MUI styling engine                    | Muath, 2026-11-30 |
| @emotion/styled   | 11.14.0 | MIT        | MUI styled components engine          | Muath, 2026-11-30 |
| @mui/icons-material | 6.4.1 | MIT        | Material icons for MUI                | Muath, 2026-11-30 |
| @mui/material     | 6.4.1   | MIT        | React Material UI component library   | Muath, 2026-11-30 |
| @prisma/client    | 6.2.1   | Apache-2.0 | Type-safe PostgreSQL client           | Muath, 2026-12-01 |
| @types/express    | 5.0.0   | MIT        | TypeScript types for Express          | Muath, 2026-11-30 |
| @types/node       | 22.10.2 | MIT        | Node types for TypeScript             | Muath, 2026-11-02 |
| @types/react      | 19.0.2  | MIT        | TypeScript types for React            | Muath, 2026-11-30 |
| @types/react-dom  | 19.0.2  | MIT        | TypeScript types for React DOM        | Muath, 2026-11-30 |
| @vitejs/plugin-react | 4.7.0 | MIT | Vite React JSX/Fast Refresh plugin | Mohamed, 2026-12-15 |
| eslint | 9.39.5 | MIT | Lint gate | Mohamed, 2026-12-15 |
| express           | 4.22.3  | MIT        | Node.js HTTP API framework            | Mohamed, 2026-12-14 |
| helmet            | 9.0.0   | MIT        | HTTP security headers                 | Mohamed, 2026-12-14 |
| prettier | 3.10.3 | MIT | Format gate | Mohamed, 2026-12-15 |
| prisma            | 6.2.1   | Apache-2.0 | PostgreSQL schema & migrations CLI    | Muath, 2026-12-01 |
| react             | 19.0.0  | MIT        | Frontend UI library                   | Muath, 2026-11-30 |
| react-dom         | 19.0.0  | MIT        | React DOM renderer                    | Muath, 2026-11-30 |
| redis             | 6.4.0   | MIT        | Shared codes and rate limits          | Mohamed, 2026-12-14 |
| tsx | 4.23.16 | MIT | Runs TypeScript tests without a build | Mohamed, 2026-12-15 |
| typescript        | 5.7.2   | Apache-2.0 | Type checking                         | Muath, 2026-11-02 |
| typescript-eslint | 8.76.0 | MIT | TypeScript rules for eslint | Mohamed, 2026-12-15 |
| vite | 6.4.6 | MIT | Frontend bundler & dev server | Mohamed, 2026-12-15 |
| web-push | 3.6.7 | MPL-2.0 | Notifications while the app is closed | Mohamed, 2026-12-16 |
| zod               | 4.6.7   | MIT        | Request schema validation             | Mohamed, 2026-12-14 |

## Before you approve a new row

1. The package exists on the registry under exactly this name, and its repository and maintainers look real (not a hallucinated or look-alike name).
2. It is maintained: recent releases, open issues answered.
3. The license is in our allowed list: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC.
4. Nothing we already have, or ten lines of our own code, does the same job.
