import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

const PORT = Number(process.env.PORT || getArgValue('--port')) || 3000;
const HOST = process.env.HOST || getArgValue('--host') || '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

function loadFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
        return parsed.projectId;
      }
    }
  } catch (err) {
    console.error('[Firebase Config Read Error]', err);
  }
  return '';
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(FIREBASE_CERTS_URL);
  if (!resp.ok) {
    throw new Error('ไม่สามารถดึงข้อมูลใบรับรองความปลอดภัย Firebase ได้');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = now + Math.max(60_000, maxAgeMs);
  return cachedCerts;
}

interface FirebaseTokenClaims {
  sub: string;
  email: string;
  email_verified: boolean;
  aud: string;
  iss: string;
  iat: number;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  firebaseUser?: {
    uid: string;
    email: string;
  };
}

async function verifyFirebaseIdToken(token: string): Promise<{ uid: string; email: string } | null> {
  if (!FIREBASE_PROJECT_ID) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  let header: { alg?: string; kid?: string };
  let claims: FirebaseTokenClaims;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }

  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) return null;

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signature = Buffer.from(sigB64, 'base64url');
  if (!verifier.verify(certPem, signature)) {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    claims.aud !== FIREBASE_PROJECT_ID ||
    claims.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
    typeof claims.sub !== 'string' ||
    !claims.sub ||
    claims.sub.length > 128 ||
    typeof claims.exp !== 'number' ||
    claims.exp <= nowSec ||
    typeof claims.iat !== 'number' ||
    claims.iat > nowSec + 300 ||
    claims.email_verified !== true ||
    typeof claims.email !== 'string' ||
    !claims.email
  ) {
    return null;
  }

  return { uid: claims.sub, email: claims.email };
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ ok: false, error: 'กรุณาเข้าสู่ระบบด้วยบัญชี Google ก่อนใช้งานส่วนนี้' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  try {
    const verified = await verifyFirebaseIdToken(token);
    if (!verified) {
      res.status(401).json({
        ok: false,
        error: 'เซสชัน Firebase หมดอายุหรือไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่',
      });
      return;
    }
    req.firebaseUser = verified;
    next();
  } catch (err) {
    console.error('[Firebase Token Verification Error]', err);
    res.status(401).json({
      ok: false,
      error: 'ไม่สามารถตรวจสอบสิทธิ์ Firebase ได้ในขณะนี้',
    });
  }
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY ยังไม่ได้ถูกตั้งค่าในสภาพแวดล้อมเซิร์ฟเวอร์');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      firebaseProjectConfigured: Boolean(FIREBASE_PROJECT_ID),
    });
  });

  app.post('/api/ai/staffing-advice', requireFirebaseAuth, async (req, res) => {
    try {
      const {
        scenarioText,
        shiftLabel,
        dateLabel,
        patients,
        productivityPct,
        requiredHours,
        suppliedHours,
        onDutyStaff,
        availableOffDutyStaff,
        zoneSummary,
      } = req.body ?? {};

      const ai = getAiClient();

      const prompt = `คุณคือระบบสนับสนุนการตัดสินใจด้วยปัญญาประดิษฐ์ (NurseAI-ER) สำหรับหัวหน้าแผนกอุบัติเหตุและฉุกเฉิน โรงพยาบาลบุรีรัมย์ (โรงพยาบาลศูนย์ระดับตติยภูมิ เขตสุขภาพที่ 9)
อ้างอิงหลักการ Johnson & Lee (2022), ระดับความเชี่ยวชาญของ Benner (Novice, Advanced Beginner, Competent, Proficient, Expert), เกณฑ์ MOPH ED Triage / ESI 5 ระดับ, มาตรฐานค่าผลิตภาพทางการพยาบาล (Nursing Productivity 85%–115%) และจริยธรรม AI ที่โปร่งใสอธิบายเหตุผลได้ (Explainable AI: Braun et al., 2020)

ข้อมูลสถานการณ์ปัจจุบัน (${dateLabel || 'วันนี้'} · ${shiftLabel || 'เวรปัจจุบัน'}):
- จำนวนผู้ป่วยแยกตามโซน/ความรุนแรง: ${JSON.stringify(patients || {})}
- ชั่วโมงการพยาบาลที่ผู้ป่วยต้องการ: ${requiredHours ?? 0} ชม. | ชั่วโมงที่มีอยู่จริง: ${suppliedHours ?? 0} ชม.
- ค่าผลิตภาพทางการพยาบาล (Productivity): ${productivityPct ?? 0}% (มาตรฐาน 85%–115%)
- สรุปกำลังคนรายโซนปัจจุบัน: ${JSON.stringify(zoneSummary || [])}
- รายชื่อบุคลากรที่ขึ้นเวรปัจจุบัน (ตัวอย่าง): ${JSON.stringify((onDutyStaff || []).slice(0, 24))}
- รายชื่อบุคลากรนอกเวรที่พักผ่อนเพียงพอและพร้อมเรียกเสริม: ${JSON.stringify((availableOffDutyStaff || []).slice(0, 15))}
- คำสั่งหรือสถานการณ์เพิ่มเติมจากหัวหน้าเวร: "${scenarioText || 'วิเคราะห์ภาพรวมอัตรากำลังปัจจุบันและเสนอแนวทางปรับให้เหมาะสมที่สุด'}"

โปรดวิเคราะห์และให้คำแนะนำเป็นภาษาไทยอย่างกระชับ ชัดเจน และนำไปปฏิบัติได้จริงทันทีสำหรับหัวหน้าแผนก ER`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'ตอบกลับเป็น JSON ตามโครงสร้างที่กำหนดเท่านั้น ใช้ภาษาไทยทางการแพทย์และการบริหารการพยาบาลที่ถูกต้อง อ้างอิงชื่อบุคลากรจริงจากข้อมูลที่ส่งมาเท่านั้น ห้ามแต่งชื่อใหม่',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              riskLevel: {
                type: Type.STRING,
                description: 'ระดับความเสี่ยง: NORMAL, WARNING, หรือ CRITICAL',
              },
              executiveSummary: {
                type: Type.STRING,
                description: 'สรุปสถานการณ์และเหตุผลเชิงหลักฐาน (2-3 ประโยค)',
              },
              zoneAdjustments: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    zone: { type: Type.STRING },
                    action: { type: Type.STRING },
                    reason: { type: Type.STRING },
                  },
                },
                description: 'คำแนะนำการเกลี่ยกำลังคนระหว่าง 5 โซน',
              },
              recommendedCallIns: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    staffId: { type: Type.STRING },
                    staffName: { type: Type.STRING },
                    role: { type: Type.STRING },
                    targetZone: { type: Type.STRING },
                    rationale: { type: Type.STRING },
                  },
                },
                description: 'รายชื่อบุคลากรที่แนะนำให้เรียกเสริมจากรายการนอกเวรที่ส่งมา (ถ้าจำเป็น)',
              },
              explainabilityNotes: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'เหตุผลความโปร่งใสในการตัดสินใจ (Explainability) 2-4 ข้อ',
              },
            },
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json({ ok: true, advice: parsed });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'ไม่สามารถเชื่อมต่อระบบ AI ได้';
      console.error('[AI Staffing Error]', err);
      res.status(500).json({ ok: false, error: message });
    }
  });

  app.post('/api/ai/analyze-oa', requireFirebaseAuth, async (req, res) => {
    try {
      const { monthLabel, unitName, oaSummary, topIssues, criteriaSummary } = req.body ?? {};
      const ai = getAiClient();

      const prompt = `คุณคือผู้ช่วยวิเคราะห์ตารางเวรพยาบาลอัจฉริยะ (NurseAI-ER) แผนกอุบัติเหตุและฉุกเฉิน โรงพยาบาลบุรีรัมย์
ข้อมูลผลการจัดตารางเวร (OA: Optimization Analysis) ของหน่วยงาน "${unitName}" เดือน "${monthLabel}":
- สรุปตัวชี้วัด OA: ${JSON.stringify(oaSummary || {})}
- เกณฑ์ภาระงานที่ตั้งไว้: ${JSON.stringify(criteriaSummary || {})}
- รายการคำเตือนและข้อขัดแย้งสำคัญ: ${JSON.stringify((topIssues || []).slice(0, 12))}

โปรดสรุปผลวิเคราะห์และเสนอแนวทางแก้ไขเรียงตามลำดับความสำคัญ 3-5 ข้อเป็นภาษาไทยที่ชัดเจน เพื่อให้หัวหน้าแผนกนำไปปรับปรุงตารางเวรให้สมดุล ยุติธรรม และลดภาวะเหนื่อยล้าของพยาบาล`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'ตอบเป็น JSON ตามโครงสร้าง ใช้ภาษาไทยชัดเจน กระชับ และอิงจากตัวเลขที่ได้รับจริงเท่านั้น',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              overallStatus: { type: Type.STRING },
              summary: { type: Type.STRING },
              prioritizedActions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    impact: { type: Type.STRING },
                    recommendation: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({ ok: true, analysis: parsed });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'ไม่สามารถวิเคราะห์ผล OA ด้วย AI ได้';
      console.error('[AI OA Analysis Error]', err);
      res.status(500).json({ ok: false, error: message });
    }
  });

  app.post('/api/ai/line-summarize', requireFirebaseAuth, async (req, res) => {
    try {
      const { title, rawMessage, eventType, groupName, contextMetadata } = req.body ?? {};
      if (!rawMessage || typeof rawMessage !== 'string') {
        res.status(400).json({ ok: false, error: 'กรุณาระบุข้อความต้นฉบับสำหรับให้ AI สรุป' });
        return;
      }

      const ai = getAiClient();

      const prompt = `คุณคือผู้ช่วยสื่อสารทางการพยาบาล (NurseAI-ER) ประจำกลุ่ม LINE "${groupName || 'ER Buriram Nurse Team'}" แผนกอุบัติเหตุและฉุกเฉิน โรงพยาบาลบุรีรัมย์
ช่วยสรุปและเรียบเรียงข้อความแจ้งเตือนเวรด่วนให้กระชับ อ่านจบเข้าใจได้ใน 5 วินาทีบนหน้าจอมือถือของพยาบาล โดยยังคงข้อมูลสำคัญครบถ้วน (วัน/เวลา, เวร, ชื่อบุคลากรหรือจำนวนที่ขาด, และการดำเนินการที่ต้องการ)

ข้อมูลต้นฉบับ:
- ประเภทเหตุการณ์: ${eventType || 'shift_change'}
- หัวข้อ: ${title || 'แจ้งเตือนเปลี่ยนแปลงเวรด่วน'}
- บริบทเพิ่มเติม: ${JSON.stringify(contextMetadata || {})}
- ข้อความร่างเดิม:
"""
${rawMessage}
"""

ข้อกำหนดรูปแบบผลลัพธ์:
- ใช้ภาษาไทยสุภาพ ชัดเจน เหมาะสำหรับแจ้งเตือนในกลุ่ม LINE พยาบาล
- ความยาว 3–5 บรรทัดแบบมีหัวข้อสั้นๆ อ่านง่าย (ห้ามแต่งชื่อคนหรือตัวเลขใหม่ที่ไม่มีในข้อมูลต้นฉบับ)
- ปิดท้ายด้วยคำถามหรือการยืนยันสั้นๆ เช่น "รบกวนตอบกลับในกลุ่มหากสะดวกขึ้นเวรแทนครับ/ค่ะ" (เฉพาะกรณีขอเวรเสริมหรือสลับเวร)`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'ตอบกลับเป็น JSON ตามโครงสร้างเท่านั้น ใช้ภาษาไทยที่กระชับ เป็นมืออาชีพ และห้ามแต่งข้อมูลที่ไม่มีในต้นฉบับ',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summarizedMessage: {
                type: Type.STRING,
                description: 'ข้อความที่สรุปแล้วพร้อมส่งเข้ากลุ่ม LINE (3-5 บรรทัด)',
              },
              keyPoints: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'ประเด็นสำคัญที่สกัดได้ 2-3 ข้อ',
              },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({ ok: true, result: parsed });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'ไม่สามารถให้ AI ช่วยสรุปข้อความ LINE ได้';
      console.error('[AI LINE Summarize Error]', err);
      res.status(500).json({ ok: false, error: message });
    }
  });

  if (!isProd) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vitePromise = (async () => {
      const { createServer: createViteServer } = await import('vite');
      return createViteServer({
        server: {
          middlewareMode: true,
          ...(disableHmr ? { ws: false, hmr: false } : {}),
        },
        appType: 'spa',
      });
    })();

    vitePromise.catch((err) => {
      console.error('Failed to initialize Vite middleware:', err);
    });

    if (disableHmr) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const vite = await vitePromise;
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed) return next();
          const code = transformed.code.replace(
            /transport\.connect\s*\(\s*createHMRHandler\s*\(\s*handleMessage\s*\)\s*\)\s*;?/,
            '/* HMR disabled */',
          );
          res.type('application/javascript').send(code);
        } catch (err) {
          next(err);
        }
      });
    }

    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`NurseAI-ER Server listening on http://${HOST}:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
