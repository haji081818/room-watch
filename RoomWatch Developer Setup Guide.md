# RoomWatch Developer Setup Guide

*How to run the RoomWatch system (React frontend, Django API, MySQL) on your own Windows computer. Written December 11, 2026 from the steps the team completed.*

## 1. What you are setting up

RoomWatch is a computer lab availability and reservation system. Three parts run at the same time:

```
Browser: React app (Vite dev server, port 4173)
   |  requests to /api/...  (the Vite proxy forwards them)
   v
Django API (port 8000): checks login, roles and booking rules
   |  reads and writes
   v
MySQL database: roomwatchdb
```

**Folders**

- `backend/` is the Django project. `config/` holds settings and URLs. `reservations/` holds the models, the API, the tests and the `seed_demo` command. Also `requirements.txt` and `.env.example`.
- `frontend/` is the React app. `vite.config.js` forwards every `/api` request to Django.
- `backend/db/schema.sql` is an old reference file. Do not run it. Django creates the tables itself through migrations.

## 2. Install these first

| Tool | Version | Check it with |
| --- | --- | --- |
| Git | any recent version | `git --version` |
| Python | 3.12 or newer (the project was built on 3.14) | `python --version` |
| Node.js and npm | the current LTS release | `node --version` |
| MySQL Server | 8.x (the team uses 8.4) | MySQL Workbench or the Windows Services list |
| VS Code | optional, but recommended | none |
| MySQL Workbench | optional, for looking at the data | none |

Use PowerShell for every command in this guide.

## 3. Quick start (only if the tools are already installed)

```
git clone https://github.com/haji081818/room-watch.git
cd room-watch/backend
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
copy .env.example .env
```

Create the database `roomwatchdb`, edit `backend/.env` (section 6), then:

```
python manage.py migrate
python manage.py seed_demo
python manage.py runserver
```

In a second terminal:

```
cd room-watch/frontend
npm install
npm run dev
```

Open the address that Vite prints (currently `http://127.0.0.1:4173`). The sections below explain each step.

## 4. Get the code

1. Choose a folder for your projects and open PowerShell there.
2. Clone the repository:

   ```
   git clone https://github.com/haji081818/room-watch.git
   cd room-watch
   ```
3. Switch to the branch the team is using. After the Django pull request is merged, that is `main`. Before that, ask the team which branch to use (for example `django-api`):

   ```
   git checkout main
   ```
4. Open the folder in VS Code with `code .`.

## 5. Set up MySQL

1. Make sure the MySQL service is running. On Windows it normally starts by itself.
2. Note your MySQL **port**. The default is 3306. The team lead's installation uses 3307. You can see yours in the Workbench connection settings.
3. Open Workbench (or any SQL client), connect as root, and create the database:

   ```
   CREATE DATABASE roomwatchdb CHARACTER SET utf8mb4;
   ```
4. **Recommended:** create a limited user instead of using root, so a leaked password cannot touch other databases. The second grant lets Django create its temporary test database:

   ```
   CREATE USER 'roomwatch'@'localhost' IDENTIFIED BY 'choose-a-strong-password';
   GRANT ALL PRIVILEGES ON roomwatchdb.* TO 'roomwatch'@'localhost';
   GRANT ALL PRIVILEGES ON test_roomwatchdb.* TO 'roomwatch'@'localhost';
   FLUSH PRIVILEGES;
   ```
5. Do **not** run `schema.sql`. If you ran it earlier, drop those tables (or the whole database) and create it again, otherwise `migrate` fails with a table-already-exists error.

## 6. Set up the backend (Django)

Run all of these from the `backend` folder.

**1. Create and activate a virtual environment**

```
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
```

Your prompt should now start with `(.venv)`. If PowerShell says running scripts is disabled, run this once in that terminal and try again:

```
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
```

**2. Install the packages**

```
python -m pip install -r requirements.txt
```

**3. Create your own `.env` file**

```
copy .env.example .env
```

Open `backend/.env` and fill it in:

| Variable | What to put |
| --- | --- |
| `DJANGO_SECRET_KEY` | A long random string. Generate one with the command below. Everyone uses their own. |
| `DJANGO_DEBUG` | `True` on your own computer |
| `DJANGO_ALLOWED_HOSTS` | Leave the value from `.env.example` |
| `CORS_ALLOWED_ORIGINS` | Leave the value from `.env.example` |
| `DB_NAME` | `roomwatchdb` |
| `DB_USER` | `root`, or the limited user you created |
| `DB_PASSWORD` | Your MySQL password |
| `DB_HOST` | `127.0.0.1` |
| `DB_PORT` | Your MySQL port (3306 or 3307, see section 5) |

Generate a secret key:

```
python -c 'from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())'
```

Rules for `.env`:

- No spaces around the `=` sign. If the password contains `#`, `$` or spaces, wrap it in single quotes.
- Never commit it, never paste it in chat, and never show it in a screenshot or screen share. It is already ignored by Git.
- A password you typed earlier into the same terminal with `$env:DB_PASSWORD` overrides `.env`. Clear it with `Remove-Item Env:DB_PASSWORD -ErrorAction SilentlyContinue`.

**4. Create the tables**

```
python manage.py migrate
```

This builds every table in `roomwatchdb` from the project's migration files.

**5. Add demo data and a login**

```
python manage.py seed_demo
```

This creates demo users (student, faculty and staff), sample rooms and class schedules. It is safe to run twice and it refuses to run when `DJANGO_DEBUG` is False. The demo accounts are for local testing only. Their emails and passwords are listed in the backend section of `README.md`.

To make your own staff account instead, run:

```
python manage.py createsuperuser
```

It asks for an email, full name, role (type `staff`) and password. The email is what you log in with.

**6. Start the backend**

```
python manage.py runserver
```

Open `http://127.0.0.1:8000` in a browser. You should see a short JSON message saying the RoomWatch API is ok. Leave this terminal open.

## 7. Set up the frontend (React)

Open a **second** terminal (the **+** button in the VS Code terminal panel).

```
cd frontend
npm install
npm run dev
```

Vite prints a **Local** address (currently `http://127.0.0.1:4173`). Open it in the browser. You do not need to configure the API address. `vite.config.js` forwards every `/api` call to `http://127.0.0.1:8000`, so the browser never has to deal with CORS. Do not set `VITE_API_URL` unless you are told to.

## 8. Run the system every day

You need three things running: MySQL (a background Windows service), Django, and Vite. Closing a terminal or pressing Ctrl+C stops that server, and the frontend then shows a 502 error.

- **Terminal 1:** `cd backend`, activate `.venv`, `python manage.py runserver`
- **Terminal 2:** `cd frontend`, `npm run dev`
- **Optional shortcuts:** if the repository has `start-dev.ps1` in its root, one command starts both servers in one terminal: `powershell -ExecutionPolicy Bypass -File ./start-dev.ps1`. If it has `.vscode/tasks.json`, use Terminal, Run Task, Start RoomWatch.

After every `git pull`, run these so your computer matches the code:

```
cd backend
python -m pip install -r requirements.txt
python manage.py migrate
cd ../frontend
npm install
```

## 9. Check that everything works

1. Open the frontend address and log in with a demo account. A wrong password should show `Email or password is incorrect.`
2. As a student or faculty user: view the rooms, check availability, and request a room for a future time.
3. Open MySQL Workbench and run `SELECT * FROM reservations;` against `roomwatchdb`. The new request is there with status `pending`. Refresh the result after each step.
4. Log in as staff, approve the request, and check that the status in the database changes to `approved`.
5. Optional: run the automated tests with `python manage.py test` from `backend`. They take about 7 minutes and need MySQL permission to create a temporary `test_roomwatchdb` database.

## 10. Working as a team

- **Branches:** never push straight to `main`. Make a branch, push it, and open a pull request for review.
- **Before every commit:** run `git status`. `.env`, `.venv`, `node_modules` and `__pycache__` must never appear in the list.
- **Changing the database:** edit `backend/reservations/models.py`, then run `python manage.py makemigrations` and `python manage.py migrate`. Commit the new migration file in `reservations/migrations/`. Everyone else then runs `migrate` after pulling.
- **Never** edit a migration that has already been merged, and never change tables by hand in Workbench. The models and migrations are the source of truth.
- **Two people create a migration with the same number:** run `python manage.py makemigrations --merge` and commit the result.
- **Frontend work:** only change files in `frontend/`. If you need a new endpoint or a different response, ask the backend owner first and update the API plan.
- **Any file with a secret in it** (`.env`) stays out of Git, screenshots and chat messages.

## 11. The API at a glance (for frontend contributors)

The full contract is in `docs/DJANGO_API_PLAN.md`, section 6, if that file is in the repository.

- **Base path:** `/api`, with no trailing slash.
- **Login:** `POST /api/auth/login` with `{email, password}` returns `{token, user}`. Send the token as `Authorization: Bearer <token>` on every other call. Tokens expire after 8 hours and stop working after logout.
- **Errors:** every error body is `{error: '<message>'}`. A 401 means sign in again. A 403 means staff only.
- **Everyone signed in:** `GET /api/rooms`, `GET /api/availability?date=`, `POST /api/recommendations`, `POST /api/reservations` (requires a `purpose`), `GET /api/reservations/mine`, `PATCH /api/reservations/{id}/cancel`, `DELETE /api/reservations/{id}`.
- **Staff only:** `GET /api/reservations?status=`, `PUT /api/bookings/{id}/approve`, `PUT /api/bookings/{id}/decline` (a reason is required), `DELETE /api/staff/reservations/{id}`, the `/api/schedules` routes, `PATCH /api/rooms/{id}` and `PUT /api/rooms/{id}/maintenance`, `GET /api/staff/dashboard`, `GET /api/staff/summary`, `GET /api/staff/overview`, `GET /api/staff/requests/pending`, `GET/POST /api/staff/accounts`, `PUT /api/staff/accounts/{id}/deactivate`, `GET /api/ai/insights`.
- **Account management:** staff can list, create and deactivate accounts through `/api/staff/accounts`. Deactivating a user also revokes their login tokens.
- **No sign-up route yet.** Accounts come from `createsuperuser`, `seed_demo` or the admin site at `/admin`. A sign-up screen needs a new backend route first.
- Dates are `YYYY-MM-DD`. Times are sent as `HH:MM` in 24-hour form and returned as `HH:MM:SS`.

## 12. Troubleshooting

| What you see | Cause | Fix |
| --- | --- | --- |
| `ModuleNotFoundError: No module named 'rest_framework'` (or another package) | The virtual environment is not active, or the packages are not installed | Activate `.venv` so the prompt shows `(.venv)`, then `python -m pip install -r requirements.txt` |
| `can't open file ... manage.py` | Wrong folder | `manage.py` commands run in `backend`, `npm` commands in `frontend`, `git` commands from the repo root |
| `(1045) Access denied for user` | The password Django sends does not match MySQL | Check `DB_USER` and `DB_PASSWORD` in `backend/.env`. Clear any old `$env:DB_PASSWORD` variable. Try the same login in Workbench |
| `(2003) Can't connect to MySQL server` | MySQL is stopped or `DB_PORT` is wrong | Start the MySQL service and set `DB_PORT` to the port in your Workbench connection |
| `(1049) Unknown database 'roomwatchdb'` | The database was never created | Run the `CREATE DATABASE` command from section 5 |
| `Table ... already exists` during `migrate` | Tables were created earlier from `schema.sql` | In a development database with no data you need, drop the tables (or the database), recreate it, and run `migrate` again |
| `ImproperlyConfigured` about the secret key | `DJANGO_SECRET_KEY` is empty while `DJANGO_DEBUG` is not True | Fill in both values in `backend/.env` |
| Vite prints `http proxy error ... ECONNREFUSED 127.0.0.1:8000`, or the browser shows 502 | Django is not running | Start `python manage.py runserver` and try again |
| `Email or password is incorrect.` | No user with that email, or the password is wrong | Run `seed_demo` or `createsuperuser`, and check the `users` table in Workbench |
| `Something went wrong. Try again.` | The response was not a normal JSON error | Read the Django terminal and the Network tab in the browser (F12) |
| `Too many attempts. Try again in a minute.` | Login is limited to 10 tries per minute | Wait a minute |
| `Invalid HTTP_HOST header` or `DisallowedHost` | The address you use is not in `DJANGO_ALLOWED_HOSTS` | Add it to the comma-separated list in `.env` and restart Django |
| `npm error ENOENT ... package.json` | Wrong folder | `cd frontend` first |
| `running scripts is disabled on this system` | PowerShell execution policy | `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` in that terminal |
| A port (8000 or 4173) is already in use | An old server is still running | Close the old terminal, or find the process with `netstat -ano` and stop it |
| Vim opens during a `git merge` | Git wants a commit message | Press Esc, type `:wq`, press Enter |
| `pip install` fails while building `mysqlclient` | Windows build tools are missing | Install Microsoft C++ Build Tools, or ask the team which Python version has a ready-made package |
| Errors about a missing column or table after pulling | A new migration was not applied | `python manage.py migrate` |

## 13. Security reminders

- Keep `.env` private. Close the `.env` tab before screen sharing or taking screenshots.
- Use a strong, unique MySQL password. If it has ever appeared in a screenshot or chat, change it.
- Do not use `root` anywhere except your own computer.
- The secret key from the first commit of `settings.py` is in the Git history. Before any real deployment, generate a new key and set it only in the environment.
- Demo accounts are for local testing. Never run `seed_demo` on a shared or public server.
- The frontend keeps the login token in `localStorage`, so any cross-site scripting bug could expose it. Avoid `dangerouslySetInnerHTML`, and consider a Content-Security-Policy.
