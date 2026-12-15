# Storefront

The customer-facing shop: Next.js (App Router), TypeScript, CSS Modules. It talks to
the Django API in `../../backend`.

## Setup

```bash
npm ci                      # exact versions from package-lock.json
cp .env.example .env.local  # then adjust if the API isn't on localhost:8000
npm run dev                 # http://localhost:3000, with Django running on :8000
```

Node 22 (`engines` in package.json; Vercel uses it too).

## Scripts

- `npm run dev`: development server with hot reload.
- `npm run build`: production build; also type-checks. Needs the API running, because
  pages that are cached (`revalidate`) are first built here.
- `npm run lint`: ESLint with Next's rules.
- `npm run api:types`: regenerate `src/lib/api/schema.d.ts` from `openapi.yaml`.

## API types

The types come from the backend's OpenAPI schema. After changing the API:

```bash
cd ../../backend && python manage.py spectacular --file ../frontend/storefront/openapi.yaml
cd ../frontend/storefront && npm run api:types
```

TypeScript then shows every place in the shop that no longer matches the API.

## Styling

Plain CSS: `src/app/globals.css` holds a small reset and the design variables
(spacing, type, colours); each component has its own `*.module.css` and uses only
those variables.
