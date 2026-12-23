# Odsjaj panel

The staff dashboard: Vite + React + TypeScript, a single-page app that calls the Django API.

```bash
cp .env.example .env.local   # then set VITE_API_URL if the API isn't on localhost:8000
npm install
npm run dev                  # http://localhost:5173
```

`http://localhost:5173` has to be in `FRONTEND_ORIGINS` in `backend/.env`, and
`DASHBOARD_URL` has to point here, or the browser blocks the API calls (CORS).

After an API change, regenerate the types (from `backend/`):

```bash
env/bin/python manage.py spectacular --file ../frontend/dashboard/openapi.yaml
cd ../frontend/dashboard && npm run api:types
```
