                            # RoomWatch

### COT Computer Lab Availability and Reservation System

RoomWatch is a web-based system designed to help BSIT students and faculty at Cebu Technological University – Danao Campus find available classrooms, computer laboratories and submit room reservation requests.

The system aims to make lecture and laboratory scheduling more convenient by providing room availability information, reservation management, and AI-powered smart room recommendations. It also helps authorized staff manage computer laboratories, class schedules, and reservation requests.

---

## Group Information

**Group Name:** CodeBrew  
**Section:** BSIT 3B – DAY  
**Institution:** Cebu Technological University – Danao Campus

## Group Members

| No. | Name                  | Role   | GitHub                                                                       |
| --- | --------------------- | ------ | ---------------------------------------------------------------------------- |
| 1   | Jahred Inguito        | Leader | [@haji081818](https://github.com/haji081818)                                 |
| 2   | Xyril Xian Ogario     | Member | [@molypoly47](https://github.com/molypoly47)                                 |
| 3   | Lester Batucan        | Member | [@St1nky80085](https://github.com/St1nky80085)                               |
| 4   | Edgil Manjac          | Member | [@greekfreak2](https://github.com/greekfreak2)                               |
| 5   | Kent Ivan Lubas       | Member | [@kentivan63-art](https://github.com/kentivan63-art)                         |
| 6   | Alix Supangan         | Member | [@alixsupangan2122324-dotcom](https://github.com/alixsupangan2122324-dotcom) |
| 7   | Mary Antonette Quiros | Member | [@antonetteCalo](https://github.com/antonetteCalo)                           |

---

## Problem and Users

BSIT students and faculty at CTU Danao often have difficulty identifying which computer laboratories are available or when an occupied room will become free. They sometimes need to walk from room to room just to find an available laboratory.

RoomWatch aims to address this problem by providing a centralized system for checking laboratory availability and requesting reservations.

**Target Users:**

- Students
- Faculty
- Facility Staff

---

## Main Features

1. **Computer Lab Directory** – Displays COT computer laboratories with their seating capacity and number of computers.

2. **Room Availability** – Automatically determines whether a computer laboratory is Free, In Use, or Reserved by checking its class schedules, approved reservations, and the current date and time. It also displays the next available time slot.

3. **Class Schedule Management** – Allows authorized staff to add, edit, and delete computer laboratory schedules. The system checks for overlapping schedules to prevent conflicts and ensure accurate room availability.

4. **Room Reservation Requests** – Allows students and faculty to request available rooms for specific dates and time slots. Staff can review, approve, or decline reservation requests.

5. **Staff Dashboard** – Provides an overview of room availability, upcoming reservations, and room utilization statistics.

---

## Emerging-Technology Feature

### AI-Powered Smart Room Recommendations

RoomWatch will integrate AI to help students and faculty find suitable available classrooms based on their specific needs.

Users can enter their preferred date, time, and required room capacity, allowing the AI to interpret their requests and recommend rooms that match their requirements.

The system will retrieve actual room availability from the database to ensure that its recommendations are accurate.

### How It Works

1. **User Input** – The user enters the preferred date, start time, end time, number of students, and class type (Lecture or Computer Lab).

2. **Database Checking** – The backend retrieves computer laboratory information, including seating capacity, computer count, class schedules, and approved reservations from the MySQL database.

3. **Automatic Availability Calculation** – The backend checks the requested date and time against existing class schedules and approved reservations. It excludes rooms with overlapping schedules, reservation conflicts, insufficient capacity, or maintenance restrictions.

4. **AI Recommendations** – The remaining eligible rooms are sent to the AI, which ranks the most suitable options based on the user's requirements and generates a short explanation for each recommendation.

5. **Results and Reservation** – The system displays the recommended rooms, starting with the most suitable option. The user can select a room and submit a reservation request, which authorized staff can approve or decline.

---

## Technologies

| Technology          | Purpose                               |
| ------------------- | ------------------------------------- |
| React.js            | Frontend development                  |
| Vite                | Frontend development environment      |
| Python              | Backend runtime                       |
| Django + DRF        | Backend API (the middle man)          |
| MySQL               | Database management                   |
| Groq API            | Planned AI recommendation integration |
| Git & GitHub        | Version control and collaboration     |

---

## Project Structure

```text
RoomWatch/
├── frontend/
│   ├── public/
│   ├── src/
│   └── package.json
│
├── backend/
│   ├── config/              # Django project settings and URLs
│   ├── reservations/        # Models, API views, services, tests
│   ├── manage.py
│   └── requirements.txt
│
├── .gitignore
└── README.md
```

---

## Development Status

**Current Phase:** Frontend and API development

RoomWatch's backend is a Django REST API that serves the React frontend and communicates with MySQL. Django acts as the middleman of the system. Students and faculty can sign in, check lab availability, and request or cancel reservations. Staff can approve requests, manage lab schedules and room maintenance status, oversee user accounts, and view the dashboard.

The Express backend has been fully removed. Django is now the system's only backend.

The recommendation endpoint filters available labs based on capacity and schedule availability, then uses AI to rank eligible rooms and provide recommendation explanations.

---

## Installation and Setup

### Prerequisites

- Node.js and npm (frontend)
- Python 3.12+ (backend)
- MySQL
- Git
- Visual Studio Code (recommended)

### 1. Clone the Repository

```bash
git clone https://github.com/haji081818/room-watch.git
cd room-watch
```

### 2. Set Up the Frontend

```bash
cd frontend
npm install
npm run dev
```

Open the local URL displayed in your terminal.

### 3. Set Up the Backend (Django API)

Create the `roomwatchdb` database in MySQL Workbench or with `CREATE DATABASE roomwatchdb CHARACTER SET utf8mb4;` — do **not** run `backend/db/schema.sql`; Django builds the tables itself through migrations.

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
copy .env.example .env
```

Edit `backend/.env` with your MySQL credentials (`DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`) and a `DJANGO_SECRET_KEY`, then:

```powershell
python manage.py migrate
python manage.py seed_demo
python manage.py runserver
```

The API runs on `http://127.0.0.1:8000`. The frontend's Vite dev server proxies every `/api` call to it, so no extra frontend configuration is needed. `seed_demo` creates the demo accounts, sample labs and class schedules (local development only — never run it on a shared server); `python manage.py createsuperuser` creates a staff account instead.

---

## Academic Information

- **CC316** – Applications Development and Emerging Technologies
- **PC316** – Systems Integration and Architecture
- **PC317** – Introduction to Human Computing
- **PC3180** – Database Management

**Academic Year:** 2026–2027  
**Semester:** First Semester

---

_RoomWatch – Making campus computer laboratory reservations easier, smarter, and more accessible._

---

## Member Contributions

Each group member contributes to the RoomWatch project through development, database management, testing, and documentation.

<<<<<<< HEAD
| Member                | Contribution                           | Commit Status |
| --------------------- | -------------------------------------- | ------------- |
| Jahred Inguito        | Project setup and README documentation | Completed     |
| Xyril Xian Ogario     | UI/UX and Frontend Setup               | Completed     |
| Lester Batucan        | UI and Frontend Design                 | Processing    |
| Edgil Manjac          | To be updated                          | Pending       |
| Kent Ivan Lubas       | Database Tables Setup                  | Completed     |
| Alix Supangan         | Groq AI integration                    | Completed     |
| Mary Antonette Quiros | To be updated                          | Pending       |
=======
| Member                | Contribution                                               | Commit Status |
| --------------------- | -----------------------------------------------------------| ------------- |
| Jahred Inguito        | Project setup and README documentation                     | Completed     |
| Xyril Xian Ogario     | UI/UX and Frontend Setup                                   | Completed     |
| Lester Batucan        | Frontend Development and UI Implementation                 | Completed     |
| Edgil Manjac          | Backend Development - Django API and server-side logic     | Completed     |
| Kent Ivan Lubas       | Database Tables Setup                                      | Completed     |
| Alix Supangan         | AI Implementation - AI-powered room recommendations        | Completed     |
| Mary Antonette Quiros | Documentation & Tester                                     | Completed     |
>>>>>>> 3cceb00 (Update README.md)
