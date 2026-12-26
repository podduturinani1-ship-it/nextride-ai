# NextRide AI — Stage 1 & 1.5

A modern, Uber-inspired ride-hailing platform built with **React + TypeScript + Vite**, **Flask REST API**, **MongoDB**, and **Leaflet + OpenStreetMap**.

## Quick Start

### 1. Backend (Flask API)

```powershell
cd backend
copy .env.example .env
# Edit .env to set SECRET_KEY and MONGO_URI
.\.venv\Scripts\python.exe run.py
```

Generate a strong `SECRET_KEY`:
```powershell
python -c "import secrets; print(secrets.token_hex(32))"
```

API runs at `http://localhost:5000`. Health status is reported truthfully at `GET http://localhost:5000/api/health`.

### 2. Frontend (React + Vite)

```powershell
cd frontend
npm.cmd install   # Use npm.cmd on Windows if PowerShell blocks npm.ps1
npm.cmd run dev
```

App runs at `http://localhost:5173` and proxies `/api` to `http://127.0.0.1:5000`.

## MongoDB Persistence Setup

### Option A: Local MongoDB Community Server
1. Install MongoDB Community Server (Windows installer or service).
2. Ensure the `MongoDB` Windows service is running on port `27017`.
3. In `backend/.env`:
   ```env
   MONGO_URI=mongodb://localhost:27017
   MONGO_DB_NAME=nextride_ai
   ALLOW_IN_MEMORY_FALLBACK=false
   ```
4. Restart the backend and verify `GET http://localhost:5000/api/health` returns `"mode": "mongodb"` and `"is_persistent": true`.

### Option B: MongoDB Atlas (Cloud)
1. Create a free M0 cluster at https://www.mongodb.com/atlas.
2. Create a database user and add your IP (or `0.0.0.0/0` for dev testing) in Network Access.
3. Copy your connection string into `backend/.env`:
   ```env
   MONGO_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority
   MONGO_DB_NAME=nextride_ai
   ALLOW_IN_MEMORY_FALLBACK=false
   ```
4. Never commit `backend/.env` (excluded via `.gitignore`).

## Demo Accounts (seeded when `SEED_DEMO_DATA=true` in development)

| Role | Email | Password | Vehicle |
|---|---|---|---|
| Passenger | `passenger@nextride.demo` | `DemoPass123` | — |
| Driver (Economy) | `driver@nextride.demo` | `DemoDriver123` | Maruti Suzuki Dzire |
| Driver (Auto) | `auto@nextride.demo` | `DemoDriver123` | Bajaj RE Auto |
| Driver (Bike) | `bike@nextride.demo` | `DemoDriver123` | Honda Activa 6G |
| Driver (Premium) | `premium@nextride.demo` | `DemoDriver123` | Honda City ZX |

## Automated Tests

```powershell
cd backend
.\.venv\Scripts\python.exe -m unittest tests/test_api.py -v
```

Frontend type-check & production build:
```powershell
cd frontend
npm.cmd run build
```

## Stage Scope

Implements **standard single-leg ride hailing only** with passenger and driver portals. Advanced features (metro-assisted journey planning, two-stage remote destination allocation, next-ride prediction) are **not** implemented yet.
