# NurseAI-ER — โรงพยาบาลบุรีรัมย์

แพลตฟอร์มจัดอัตรากำลังบุคลากรทางการพยาบาลแบบเรียลไทม์โดยใช้ปัญญาประดิษฐ์ สำหรับแผนกอุบัติเหตุและฉุกเฉิน (ER) โรงพยาบาลบุรีรัมย์

## ความสามารถหลัก

- **ตารางเวรประจำเดือน (`Roster`)**: จัดเวรและแก้ไขช่องเวรรายวัน กำหนดภาระงานรอง (`EMS`, `1669`, `SV`, `RG`) ตรวจสอบสิทธิ์ผู้ปฏิบัติหน้าที่ จัดเวรอัตโนมัติ และออกเอกสาร PDF (`รายงานสรุปภาระงาน` และ `ตารางเวรติดประกาศ`)
- **พอร์ทัลบุคลากร (`Portal`)**: ดูตารางเวรของตนเองและทีม ส่งคำขอเวรล่วงหน้า/ขอหยุด/ขอลา และยื่นหรือตอบรับคำขอแลกเวร
- **แดชบอร์ดเรียลไทม์ (`Real-Time Dashboard`)**: ติดตามจำนวนผู้ป่วยแยกตามโซนความรุนแรง (ESI 1–5 / สังเกตอาการ) เหตุการณ์ไม่คาดคิด และขอคำแนะนำจัดอัตรากำลังด้วย AI
- **วิเคราะห์ผลและภาระงาน (`Analytics`)**: ตรวจสอบผลการวิเคราะห์ OA (Optimization Analysis) เช่น กฎเวร ข้อขัดแย้งสิทธิ์งานรอง ความสมดุลเวรดึก/บ่าย/วันหยุด พร้อมสรุปข้อเสนอแนะจาก AI
- **แบบประเมินความพึงพอใจ (`PSSUQ`)**: บันทึกและดูผลประเมินความพึงพอใจการใช้งานระบบ
- **แจ้งเตือน LINE (`LINE Notify Drawer`)**: ร่างและให้ AI ช่วยสรุปข้อความแจ้งเตือนการเปลี่ยนแปลงเวรด่วนสำหรับส่งต่อเข้ากลุ่ม LINE
- **ระบบสิทธิ์ผู้ใช้งาน 4 ระดับ (`Admin` & RBAC)**:
  1. `user` — ผู้ใช้งานทั่วไป (ดูเวร, ขอเวร, แลกเวร, ทำแบบประเมิน PSSUQ)
  2. `scheduler` — ผู้จัดเวร (จัดตารางเวร, รับแลกเวร, ใช้ AI และแดชบอร์ดเรียลไทม์)
  3. `approver` — ผู้อนุมัติเวร (อนุมัติคำขอเวร/แลกเวร และอนุมัติรับรองตารางเวรประจำเดือน)
  4. `admin` — ผู้ดูแลระบบ (จัดการบัญชีผู้ใช้, เชิญกำหนดสิทธิ์ล่วงหน้า, และตรวจสอบ Audit Log)

## เทคโนโลยีที่ใช้

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS 4, `lucide-react`, `motion`, `jspdf`, `html2canvas-pro`
- **Backend**: Node.js + Express (`server.ts`) เชื่อมต่อ `@google/genai` (Gemini API) และตรวจสอบ Firebase ID Token ฝั่งเซิร์ฟเวอร์
- **Database & Auth**: Firebase Authentication (Google Sign-In) และ Cloud Firestore พร้อม Security Rules (`firestore.rules`)

## โครงสร้างโปรเจกต์

```text
├── src/
│   ├── components/         # UI ของแต่ละโมดูล (Roster, Portal, RealTime, Analytics, PSSUQ, Admin, PDF, LINE)
│   ├── data/               # ข้อมูลเริ่มต้นของหน่วยงานและเกณฑ์ภาระงาน
│   ├── types/              # TypeScript types กลางของระบบ
│   ├── utils/              # อัลกอริทึมจัดเวร/วิเคราะห์ OA และฟังก์ชัน RBAC
│   ├── App.tsx
│   ├── firebase.ts         # การตั้งค่า Firebase SDK และ Firestore helpers
│   └── main.tsx
├── server.ts               # Express server + AI proxy routes (/api/ai/*) + Vite middleware
├── firebase-applet-config.json
├── firebase-applet-config.example.json
├── firebase-blueprint.json
├── firestore.rules
├── firestore.rules.test.ts
├── security_spec.md
├── .env.example
└── package.json
```

## การติดตั้งและรันบนเครื่อง (Local Setup)

### สิ่งที่ต้องมี
- Node.js 22 ขึ้นไป (แนะนำให้รองรับการรัน `server.ts` โดยตรง)
- Bun หรือ npm สำหรับติดตั้งแพ็กเกจ

### ขั้นตอน

1. ติดตั้ง dependencies:
   ```bash
   npm install
   # หรือใช้ bun install
   ```

2. คัดลอกไฟล์ตัวแปรสภาพแวดล้อมและใส่ค่าจริง:
   ```bash
   cp .env.example .env
   ```
   กำหนดค่าใน `.env`:
   - `GEMINI_API_KEY` — API Key สำหรับเรียกใช้ Gemini API ฝั่งเซิร์ฟเวอร์ (ห้ามใส่ไว้ในโค้ดหรือ commit ขึ้น GitHub)
   - `APP_URL` — URL ที่ให้บริการแอป (เช่น `http://localhost:3000`)
   - `PORT` *(ไม่บังคับ)* — พอร์ตของเซิร์ฟเวอร์ (ค่าเริ่มต้น `3000`)

3. ตรวจสอบการตั้งค่า Firebase:
   - หากนำไปใช้กับโปรเจกต์ Firebase ของตนเอง ให้คัดลอก `firebase-applet-config.example.json` ไปแทนที่ `firebase-applet-config.json` แล้วกรอกค่าจาก Firebase Console
   - ตรวจสอบและปรับรายชื่อผู้ดูแลระบบเริ่มต้น (`BOOTSTRAPPED_ADMIN_EMAILS`) ใน `src/firebase.ts` และ `isBootstrappedOwnerEmail` ใน `firestore.rules` ให้ตรงกับบัญชีของคุณก่อน deploy Security Rules

4. รันโหมดพัฒนา:
   ```bash
   npm run dev
   ```
   เปิดเบราว์เซอร์ที่ `http://localhost:3000`

## คำสั่งที่ใช้ได้ (Scripts)

| คำสั่ง | คำอธิบาย |
| --- | --- |
| `npm run dev` | รันเซิร์ฟเวอร์พัฒนา (`tsx server.ts`) พร้อม Vite middleware |
| `npm run build` | สร้างไฟล์ production frontend ลงโฟลเดอร์ `dist/` |
| `npm run lint` | ตรวจสอบ TypeScript types (`tsc --noEmit`) |
| `npm start` | รันเซิร์ฟเวอร์ production (`node server.ts`) หลัง `npm run build` |
| `npm run clean` | ลบโฟลเดอร์ `dist/` และ `server.js` |

## การ Deploy

### GitHub Pages (Frontend + Firebase)
โปรเจกต์ตั้งค่า `base: './'` ใน `vite.config.ts` และมีไฟล์ `.github/workflows/deploy-pages.yml` สำหรับ build อัตโนมัติแล้ว:
1. ไปที่ **Settings → Pages** ใน GitHub repository แล้วเลือก **Source: GitHub Actions** *(อย่าเลือก Deploy from a branch แบบ `/` root เพราะจะทำให้เบราว์เซอร์เปิดไฟล์ `/src/main.tsx` ที่ยังไม่ build และขึ้นหน้าขาว)*
2. เพิ่มโดเมนของเว็บไซต์ (เช่น `<username>.github.io`) ใน **Firebase Console → Authentication → Settings → Authorized domains** เพื่อให้เข้าสู่ระบบด้วย Google ได้

> หมายเหตุ: GitHub Pages ให้บริการเฉพาะไฟล์ static (หน้าเว็บ, Firebase Auth, Firestore ทำงานได้ปกติ) แต่ฟีเจอร์ AI ที่เรียก `/api/ai/*` ต้องรันบนโฮสต์ที่รองรับ Node.js server เช่น Cloud Run, Render หรือ Railway โดยสั่ง `npm run build && NODE_ENV=production npm start` พร้อมตั้งค่า `GEMINI_API_KEY`

## หมายเหตุด้านความปลอดภัย

- ไฟล์ `.env*` (ยกเว้น `.env.example`), ไฟล์ `.pem`, log และโฟลเดอร์ `.aistudio/` ถูกเพิ่มไว้ใน `.gitignore` แล้วเพื่อป้องกันการเผลอ commit ข้อมูลสำคัญ
- `firebase-applet-config.json` เป็นค่าตั้งค่าฝั่ง client ของ Firebase Web SDK โดยการป้องกันข้อมูลจริงอาศัย `firestore.rules` และ Firebase Authentication (รายละเอียดดูได้ที่ `security_spec.md`)
- API routes ฝั่ง AI (`/api/ai/staffing-advice`, `/api/ai/analyze-oa`, `/api/ai/line-summarize`) บังคับตรวจสอบ Firebase ID Token (`email_verified == true`) ทุกครั้งก่อนเรียก Gemini API
