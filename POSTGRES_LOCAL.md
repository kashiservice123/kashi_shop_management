# Local PostgreSQL Connection Guide

Use these details to connect from **pgAdmin 4**, **DBeaver**, `psql`, or any backend project's `.env` file.

---

## 1. pgAdmin 4 / GUI Connection Details

| Field | Value |
|---|---|
| **Server Name** | `localhost` *(or `Kashi Local`)* |
| **Host name/address** | `localhost` |
| **Port** | `5432` |
| **Maintenance database** | `postgres` *(shows all databases under one server)* |
| **Username** | `postgres` |
| **Password** | `postgres` |
| **SSL Mode** | `Prefer` / `Disable` *(local)* |

### Steps in pgAdmin 4
1. Open **pgAdmin 4**.
2. Right-click **Servers** → **Register** → **Server...**
3. **General** tab → **Name**: `localhost`
4. **Connection** tab:
   - **Host name/address**: `localhost`
   - **Port**: `5432`
   - **Maintenance database**: `postgres`
   - **Username**: `postgres`
   - **Password**: `postgres`
   - Check **Save password**
5. Click **Save**.

---

## 2. Available Local Databases

| Database Name | Purpose / Project |
|---|---|
| `ksm` | Kashi Shop Management |
| `kashi_parlour` | Kashi Parlour |
| `kashi_news` | Kashi News |
| `kashi_school` | Kashi School |
| `kashi_software_crm` | Kashi Software CRM |
| `postgres` | Default system database |

---

## 3. Ready-to-Paste `.env` (Key-Value Format) for Each Project

### Kashi Shop Management (`ksm`)
```env
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=ksm
```

### Kashi Parlour (`kashi_parlour`)
```env
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=kashi_parlour
```

### Kashi News (`kashi_news`)
```env
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=kashi_news
```

### Kashi School (`kashi_school`)
```env
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=kashi_school
```

### Kashi Software CRM (`kashi_software_crm`)
```env
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=kashi_software_crm
```

---

## 4. Quick Terminal (`psql`) Commands

Connect to a database:
```bash
PGPASSWORD=postgres psql -h localhost -U postgres -d ksm
```

Create a new database:
```bash
PGPASSWORD=postgres psql -h localhost -U postgres -c "CREATE DATABASE new_db_name;"
```

List all databases:
```bash
PGPASSWORD=postgres psql -h localhost -U postgres -l
```
