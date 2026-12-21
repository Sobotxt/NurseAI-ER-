import type {
  MonthSchedule,
  PatientLoadState,
  PSSUQSubmission,
  ShiftCriteria,
  ShiftRequest,
  StaffMember,
  UnitWorkspace,
  UnplannedEvent,
} from '../types/staffing';
import { autoFillRemainingShifts, getBennerFromYears, getDaysInMonth } from '../utils/optimizer';

export const BURIRAM_HISTORICAL_2567 = {
  totalAnnualVisits: 47845,
  avgMonthlyVisits: 3988,
  avgDailyRange: '180–250 ราย/วัน',
  unplannedEventsPerMonth: 30,
  unplannedBreakdown: [
    { label: 'บุคลากรลาป่วย', avgPerMonth: 12, color: '#DC2626' },
    { label: 'บุคลากรลากิจ', avgPerMonth: 7, color: '#D97706' },
    { label: 'ออกหน่วยปฐมพยาบาล', avgPerMonth: 6, color: '#EC4899' },
    { label: 'ร้องขอวิทยากรให้ความรู้', avgPerMonth: 5, color: '#0F766E' },
  ],
  triageAnnual: [
    { id: 'critical', label: 'ฉุกเฉินวิกฤต (ESI 1)', annual: 10643, monthly: 887, color: '#DC2626', hoursPerCase: 6.04 },
    { id: 'semi_critical', label: 'ฉุกเฉินหนัก (ESI 2)', annual: 12463, monthly: 1039, color: '#EA580C', hoursPerCase: 4.2 },
    { id: 'urgent', label: 'ฉุกเฉินเร่งด่วน (ESI 3)', annual: 23528, monthly: 1961, color: '#D97706', hoursPerCase: 2.15 },
    { id: 'non_urgent', label: 'ฉุกเฉินไม่รุนแรง (ESI 4–5)', annual: 1200, monthly: 100, color: '#16A34A', hoursPerCase: 1.0 },
    { id: 'observation', label: 'สังเกตอาการ (Observation)', annual: 12932, monthly: 1078, color: '#0284C7', hoursPerCase: 1.5 },
  ],
};

// Exact 15 PSSUQ items from Appendix ข (Pages 68–70)
export const PSSUQ_ITEMS: Array<{ id: number; dimension: 'usefulness' | 'info' | 'interface'; text: string }> = [
  // ด้านที่ 1 ความเป็นประโยชน์ของระบบ (System usefulness)
  { id: 1, dimension: 'usefulness', text: 'ระบบช่วยให้การทำงานของข้าพเจ้ามีความรวดเร็วมากขึ้น' },
  { id: 2, dimension: 'usefulness', text: 'ระบบช่วยลดข้อผิดพลาดในการจัดอัตรากำลังบุคลากร' },
  { id: 3, dimension: 'usefulness', text: 'ระบบช่วยให้ข้าพเจ้าสามารถทำงานได้บรรลุเป้าหมายอย่างมีประสิทธิภาพ' },
  { id: 4, dimension: 'usefulness', text: 'ระบบช่วยให้การวางแผนกำลังคนทางการพยาบาลเป็นไปอย่างเหมาะสม' },
  { id: 5, dimension: 'usefulness', text: 'ระบบตอบสนองต่อความต้องการในการทำงานของข้าพเจ้าได้อย่างดี' },
  // ด้านที่ 2 คุณภาพข้อมูล (Information quality)
  { id: 6, dimension: 'info', text: 'ข้อมูลที่แสดงในระบบมีความถูกต้องและน่าเชื่อถือ' },
  { id: 7, dimension: 'info', text: 'ข้อมูลที่ได้รับจากระบบมีความชัดเจนและเข้าใจง่าย' },
  { id: 8, dimension: 'info', text: 'ข้อมูลในระบบมีความครบถ้วนเพียงพอต่อการนำไปใช้ในการทำงาน' },
  { id: 9, dimension: 'info', text: 'ระบบมีการปรับปรุงข้อมูลให้เป็นปัจจุบันอยู่เสมอ' },
  { id: 10, dimension: 'info', text: 'ข้อมูลที่ได้จากระบบมีความเกี่ยวข้องกับภาระงานของข้าพเจ้าโดยตรง' },
  // ด้านที่ 3 คุณภาพของการแสดงผล (Interface quality)
  { id: 11, dimension: 'interface', text: 'หน้าจอของระบบมีความสวยงามและเหมาะสมต่อการใช้งาน' },
  { id: 12, dimension: 'interface', text: 'เมนูการใช้งานมีความชัดเจนและเข้าใจง่าย' },
  { id: 13, dimension: 'interface', text: 'ระบบมีความง่ายต่อการเรียนรู้และใช้งาน' },
  { id: 14, dimension: 'interface', text: 'ระบบมีการโต้ตอบที่เป็นธรรมชาติ ไม่ซับซ้อน' },
  { id: 15, dimension: 'interface', text: 'การจัดเรียงหน้าจอและเมนูช่วยให้ข้าพเจ้าสามารถทำงานได้สะดวก' },
];

export const PRE_PUBLISH_CHECKLIST: Array<{ id: string; label: string }> = [
  { id: 'c1', label: 'เลือกหน่วยงาน เดือน และปีถูกต้อง' },
  { id: 'c2', label: 'รายชื่อบุคลากรและข้อมูลความพร้อมเป็นปัจจุบัน' },
  { id: 'c3', label: 'เวรที่กำหนดครบตามอัตรากำลังขั้นต่ำของแต่ละช่วงและแต่ละพื้นที่' },
  { id: 'c4', label: 'ตรวจวันพัก เวรต่อเนื่อง ชั่วโมงทำงาน และข้อกำหนดด้านความปลอดภัยตามนโยบายโรงพยาบาล' },
  { id: 'c5', label: 'ตรวจทักษะและระดับสมรรถนะของผู้ปฏิบัติงานให้เหมาะกับงานและพื้นที่รับผิดชอบ' },
  { id: 'c6', label: 'ตรวจคำขอเวร วันลา และการเปลี่ยนเวรที่ได้รับอนุมัติแล้ว' },
  { id: 'c7', label: 'ตรวจช่องว่าง สัญลักษณ์เตือน และรายการที่ระบบจัดให้อัตโนมัติ' },
  { id: 'c8', label: 'กดบันทึกและยืนยันสถานะบันทึกล่าสุด' },
];

export const DEFAULT_CRITERIA: ShiftCriteria = {
  rn: {
    // Balanced for 44 Buriram ER RNs (Pages 2 & 15) while matching Page 80 tenure tier structure
    ด: { total: 6, y0_1: 1, y1_3: 1, y3_5: 1, y5_10: 1, y10_plus: 2 },
    ช: { total: 16, y0_1: 4, y1_3: 2, y3_5: 2, y5_10: 2, y10_plus: 6 },
    บ: { total: 16, y0_1: 4, y1_3: 1, y3_5: 3, y5_10: 3, y10_plus: 5 },
  },
  paramedicAemt: {
    ด: 2,
    ช: 4,
    บ: 4,
  },
  na: {
    ด: 2,
    ช: 4,
    บ: 4,
  },
  otherTasks: {
    ด: { ems: 1, call1669: 1, service: 2, registry: 0 },
    ช: { ems: 2, call1669: 2, service: 3, registry: 1 },
    บ: { ems: 2, call1669: 2, service: 3, registry: 1 },
  },
  maxShiftsPerPerson: null,
  minShiftsPerPerson: null,
  maxConsecutive: 6,
};

// Additional 17 Novice RNs (<1 year experience, Benner: Novice)
const EXTRA_NOVICE_RN_SEEDS: Array<[string, string, string, number, string[], string?]> = [
  ['น.ส.', 'กัญญารัตน์', 'ภูมิรัมย์', 0, ['Basic CPR', 'Assisting Equipment']],
  ['น.ส.', 'จิรารัตน์', 'สุขสวัสดิ์', 0, ['Basic CPR', 'IV Access']],
  ['นาย', 'ชัยวัฒน์', 'ใจดี', 0, ['Basic CPR', 'Assisting Equipment']],
  ['น.ส.', 'ธัญญาลักษณ์', 'แสงทอง', 0, ['Basic CPR']],
  ['น.ส.', 'นภัสสร', 'เพชรรัมย์', 0, ['Basic CPR', 'Assisting Equipment']],
  ['นาย', 'พงศกร', 'ศรีประโคน', 0, ['Basic CPR', 'IV Access']],
  ['น.ส.', 'พิชญธิดา', 'วังรัมย์', 0, ['Basic CPR']],
  ['น.ส.', 'ภัทรธิดา', 'ดอกไม้', 0, ['Basic CPR', 'Assisting Equipment']],
  ['น.ส.', 'วรรณิษา', 'โพธิ์งาม', 0, ['Basic CPR']],
  ['นาย', 'สหรัฐ', 'ธรรมรัมย์', 0, ['Basic CPR', 'Assisting Equipment']],
  ['น.ส.', 'สิริกัญญา', 'ชาญชัย', 0, ['Basic CPR', 'IV Access']],
  ['น.ส.', 'อัญชิสา', 'ทองประเสริฐ', 0, ['Basic CPR']],
  ['น.ส.', 'กิตติยาภรณ์', 'บุญมา', 0, ['Basic CPR', 'Assisting Equipment']],
  ['นาย', 'ณัฐพล', 'รุ่งเรือง', 0, ['Basic CPR', 'IV Access']],
  ['น.ส.', 'เบญจมาศ', 'ล้ำเลิศ', 0, ['Basic CPR']],
  ['น.ส.', 'ปรียานุช', 'เจริญสุข', 0, ['Basic CPR', 'Assisting Equipment']],
  ['น.ส.', 'รัตติกาล', 'สุวรรณรัมย์', 0, ['Basic CPR']],
];

export const EXTRA_NOVICE_RNS: StaffMember[] = EXTRA_NOVICE_RN_SEEDS.map(
  ([prefix, firstName, lastName, years, skills, regCode], idx) => ({
    id: `rn-${45 + idx}`,
    prefix,
    firstName,
    lastName,
    experienceYears: years,
    profession: 'RN',
    bennerLevel: 'Novice',
    skills,
    regCode: regCode || '',
    canDoRegistry: false,
    canDoEMS: false,
    canDo1669: false,
    active: true,
  })
);

// Buriram Hospital ER nursing workforce (61 RN [incl. 29 Novice] + 6 Paramedic + 10 AEMT + 13 NA = 90 total)
function buildBuriramStaff(): StaffMember[] {
  const rnSeeds: Array<[string, string, string, number, string[], string?]> = [
    // 17 Experts (>= 10 years) — starting with authentic names from Manual p.79/82/83
    ['น.ส.', 'ศศิธร', 'จันทร์ศรี', 40, ['ER Leadership', 'ACLS', 'Triage'], 'HN'],
    ['นาง', 'ธิดารัตน์', 'เจียมรัมย์', 30, ['ER Leadership', 'ACLS', 'Trauma'], 'CN'],
    ['น.ส.', 'กชพร', 'กลมกูล วานู', 27, ['ACLS', 'Trauma', 'Triage']],
    ['นาง', 'นิชาภา', 'ปั้นสกุล', 32, ['ER Leadership', 'ACLS', 'Critical Care']],
    ['น.ส.', 'อภิญญา', 'บุญรอดรัมย์', 33, ['ACLS', 'Critical Care', 'Triage']],
    ['นาง', 'ชนิดา', 'สมิธ', 29, ['ACLS', 'Trauma', 'Pediatric ER']],
    ['นาย', 'อิทธิพงษ์', 'โสภณ', 22, ['ACLS', 'ER Leadership', 'MERT', 'Triage']],
    ['น.ส.', 'จิราพร', 'ศักดิ์โกมลศรี', 11, ['ACLS', 'Trauma']],
    ['น.ส.', 'ศลิษา', 'เตาสบั้น', 27, ['ACLS', 'Critical Care', 'Triage']],
    ['นาย', 'วีระชัย', 'เปลื้องรัมย์', 10, ['ACLS', 'Trauma', 'MERT']],
    ['น.ส.', 'ศุภธิดา', 'ปิตามาตา', 10, ['ACLS', 'Pediatric ER']],
    ['น.ส.', 'สุดารัตน์', 'ครบพร', 14, ['ACLS', 'CPR/EKG', 'Triage']],
    ['น.ส.', 'อรนิตย์', 'ดวงสำราญ', 13, ['ACLS', 'Critical Care']],
    ['น.ส.', 'วรัญญา', 'ปะแตง', 13, ['ACLS', 'Trauma']],
    ['น.ส.', 'ภัทราภรณ์', 'พวงมาลัย', 16, ['ACLS', 'Critical Care', 'Triage']],
    ['นาย', 'ธงชัย', 'ภูมินา', 15, ['ACLS', 'Trauma', 'MERT']],
    ['น.ส.', 'กรณิทิพย์', 'ภูบาล', 12, ['ACLS', 'Pediatric ER']],
    // 6 Proficient (5–9 years)
    ['น.ส.', 'ชัชรินทร์', 'เจียมรัมย์', 9, ['ACLS', 'Trauma']],
    ['นาง', 'ชนมน', 'อรุณรัมย์', 9, ['ACLS', 'CPR/EKG']],
    ['น.ส.', 'ชญากุล', 'ชาญประโคน', 8, ['ACLS', 'Triage']],
    ['นาง', 'วิภา', 'ศรีชาย', 7, ['ACLS', 'Pediatric ER']],
    ['น.ส.', 'จิรัฐติกาล', 'โสมะมี', 6, ['CPR/EKG', 'Trauma']],
    ['นาย', 'บุญนำ', 'เสือประโคน', 5, ['ACLS', 'Trauma']],
    // 6 Competent (3–4 years)
    ['น.ส.', 'รุ่งฤดี', 'ทองบ่อ', 4, ['CPR/EKG', 'Triage']],
    ['น.ส.', 'อาทิตยา', 'ชะรอยรัมย์', 4, ['CPR/EKG', 'Pediatric ER']],
    ['น.ส.', 'ปัทมา', 'วงศ์สุวรรณ', 4, ['CPR/EKG', 'IV Access']],
    ['น.ส.', 'วรางคณา', 'พูนสวัสดิ์', 3, ['Trauma', 'CPR/EKG']],
    ['น.ส.', 'สิริพร', 'ใจมั่น', 3, ['Pediatric ER', 'CPR/EKG']],
    ['นาย', 'กิตติศักดิ์', 'งามสง่า', 3, ['Trauma', 'CPR/EKG']],
    // 3 Advanced Beginner (1–2 years)
    ['นาย', 'ครรชิต', 'สายทอง', 2, ['IV Access', 'Basic CPR']],
    ['น.ส.', 'พิมพ์ชนก', 'ศรีบุรีรัมย์', 2, ['IV Access', 'Basic CPR']],
    ['น.ส.', 'นันทนา', 'แก้วมณี', 1, ['IV Access', 'Basic CPR']],
    // 12 Original Novice (0 years / <1 year)
    ['น.ส.', 'น้ำทิพย์', 'ชะอุ่มผล', 0, ['Assisting Equipment', 'Basic CPR'], 'MD'],
    ['นาย', 'ธนพงษ์', 'บุญกาทอง', 0, ['Assisting Equipment', 'Basic CPR'], 'MD'],
    ['นาย', 'ปฏิภาณ', 'กุโนรัมย์', 0, ['Assisting Equipment', 'Basic CPR'], 'MD'],
    ['นาย', 'อนุชา', 'พิมพ์เสนา', 0, ['Assisting Equipment', 'Basic CPR'], 'MD'],
    ['น.ส.', 'กานต์ธิดา', 'เพ็ชรรัมย์', 0, ['Basic CPR']],
    ['น.ส.', 'ชลธิชา', 'สุขสำราญ', 0, ['Basic CPR']],
    ['น.ส.', 'ณัฐริกา', 'จันทร์เพ็ญ', 0, ['Basic CPR']],
    ['น.ส.', 'ปวีณา', 'รัตนวงศ์', 0, ['Basic CPR']],
    ['นาย', 'พีรพัฒน์', 'คงเจริญ', 0, ['Basic CPR']],
    ['น.ส.', 'มณฑิตา', 'ศรีวิไล', 0, ['Basic CPR']],
    ['น.ส.', 'สุกัญญา', 'ทองดี', 0, ['Basic CPR']],
    ['น.ส.', 'อริสรา', 'พรมมา', 0, ['Basic CPR']],
  ];

  const paramedicSeeds: Array<[string, string, string, number]> = [
    ['นาย', 'ชาญชัย', 'รัตนพล', 8],
    ['นาย', 'ณัฐวุฒิ', 'สายชล', 6],
    ['น.ส.', 'กมลชนก', 'ประเสริฐศรี', 5],
    ['นาย', 'ภานุวัฒน์', 'เข็มเพชร', 4],
    ['น.ส.', 'พรทิพย์', 'ยอดแก้ว', 3],
    ['นาย', 'สิทธินันท์', 'โพธิ์เงิน', 2],
  ];

  const aemtSeeds: Array<[string, string, string, number]> = [
    ['นาย', 'สมชาย', 'ดอนเมือง', 11],
    ['นาย', 'ประวิทย์', 'สุขใจ', 9],
    ['นาย', 'เกรียงไกร', 'บุญมี', 8],
    ['นาย', 'เอกชัย', 'มั่นคง', 7],
    ['น.ส.', 'ดวงใจ', 'แก้วใส', 6],
    ['นาย', 'วรวุฒิ', 'ไชยศรี', 5],
    ['นาย', 'สุรศักดิ์', 'ทองคำ', 4],
    ['น.ส.', 'วรรณภา', 'ใจดี', 3],
    ['นาย', 'นพดล', 'แสงจันทร์', 2],
    ['นาย', 'ธีรภัทร', 'ศรีสุข', 1],
  ];

  const naSeeds: Array<[string, string, string, number]> = [
    ['นาง', 'สมศรี', 'บุญเลิศ', 14],
    ['นาง', 'ประนอม', 'ชัยรัมย์', 12],
    ['น.ส.', 'รัตนา', 'พลอยงาม', 10],
    ['นาย', 'สมหมาย', 'เกตุแก้ว', 9],
    ['นาง', 'วันเพ็ญ', 'สีดา', 8],
    ['น.ส.', 'สุภาพร', 'อินทร์ทอง', 7],
    ['นาย', 'ประสิทธิ์', 'นาคทอง', 6],
    ['นาง', 'ลำดวน', 'คำดี', 5],
    ['น.ส.', 'กัลยา', 'ศรีสะอาด', 4],
    ['นาย', 'อนุรักษ์', 'บุญส่ง', 3],
    ['น.ส.', 'นิภาพร', 'วงศ์คำ', 2],
    ['นาย', 'พิชิต', 'มีสุข', 2],
    ['น.ส.', 'จริยา', 'อ่อนน้อม', 1],
  ];

  const list: StaffMember[] = [];
  rnSeeds.forEach(([prefix, firstName, lastName, years, skills, regCode], idx) => {
    list.push({
      id: `rn-${idx + 1}`,
      prefix,
      firstName,
      lastName,
      experienceYears: years,
      profession: 'RN',
      bennerLevel: getBennerFromYears(years),
      skills,
      regCode: regCode || '',
      canDoRegistry: false,
      canDoEMS: false,
      canDo1669: false,
      active: true,
    });
  });

  // Append the 17 additional Novice RNs right after the initial 44 RNs
  list.push(...EXTRA_NOVICE_RNS);

  paramedicSeeds.forEach(([prefix, firstName, lastName, years], idx) => {
    list.push({
      id: `pm-${idx + 1}`,
      prefix,
      firstName,
      lastName,
      experienceYears: years,
      profession: 'Paramedic',
      skills: ['EMS', '1669', 'ACLS', 'ALS'],
      canDoRegistry: false,
      canDoEMS: true,
      canDo1669: true,
      active: true,
    });
  });

  aemtSeeds.forEach(([prefix, firstName, lastName, years], idx) => {
    list.push({
      id: `aemt-${idx + 1}`,
      prefix,
      firstName,
      lastName,
      experienceYears: years,
      profession: 'AEMT',
      skills: ['EMS', '1669', 'BLS'],
      canDoRegistry: false,
      canDoEMS: true,
      canDo1669: true,
      active: true,
    });
  });

  naSeeds.forEach(([prefix, firstName, lastName, years], idx) => {
    list.push({
      id: `na-${idx + 1}`,
      prefix,
      firstName,
      lastName,
      experienceYears: years,
      profession: 'NA',
      skills: ['Service', 'Registry', 'Patient Transfer'],
      canDoRegistry: true,
      canDoEMS: false,
      canDo1669: false,
      active: true,
    });
  });

  return list;
}

function buildPartialMonthSchedule(
  staff: StaffMember[],
  yearBE: number,
  monthIndex: number,
  fillUpToDay: number,
  injectRealisticWarnings: boolean
): MonthSchedule {
  const days = getDaysInMonth(yearBE, monthIndex);
  const seed: MonthSchedule = {};
  staff.forEach((s) => {
    seed[s.id] = {};
  });

  // Pre-seed realistic leaves / missions matching thesis p.2 (ลาป่วย, ลากิจ, วิทยากร, ออกหน่วยปฐมพยาบาล)
  seed['rn-7'][2] = { code: 'ว', note: 'วิทยากรให้ความรู้ CPR' };
  seed['rn-7'][12] = { code: 'ล', note: 'ลาพักผ่อน' };
  seed['rn-8'][5] = { code: 'ป', note: 'ลาป่วย' };
  seed['rn-12'][10] = { code: 'ก', note: 'ลากิจ' };
  seed['rn-15'][14] = { code: 'ปฐม', note: 'ออกหน่วยปฐมพยาบาลงานจังหวัด' };
  seed['rn-20'][8] = { code: 'ปช', note: 'อบรม Triage เขตสุขภาพที่ 9' };
  seed['pm-1'][6] = { code: 'ปฐม', note: 'ทีม MERT / ปฐมพยาบาล' };

  // Fill full month cleanly via our optimizer, then truncate after fillUpToDay if partial
  const filled = autoFillRemainingShifts(staff, seed, days, yearBE, monthIndex, DEFAULT_CRITERIA).schedule;

  if (fillUpToDay < days) {
    for (const s of staff) {
      for (let d = fillUpToDay + 1; d <= days; d++) {
        if (filled[s.id]?.[d] && filled[s.id][d].code !== 'ล' && filled[s.id][d].code !== 'ป') {
          delete filled[s.id][d];
        }
      }
    }
  }

  // Inject a couple of realistic pre-optimization anomalies in Dec 2569 so OA Analysis is immediately informative
  // (Just like Page 81 showing น.ส.กชพร ขึ้นติดกัน 7-8 เวร and a couple double shifts!)
  if (injectRealisticWarnings) {
    for (let d = 1; d <= 8; d++) {
      filled['rn-3'][d] = { code: d % 3 === 0 ? 'บ' : 'ช' };
    }
    filled['rn-3'][14] = { code: 'ชบ', note: 'ควบเวรช่วงผู้ป่วยหนาแน่น' };
    filled['rn-5'][6] = { code: 'ชบ' };
  }

  return filled;
}

export function createInitialWorkspaces(): UnitWorkspace[] {
  const staff = buildBuriramStaff();
  const dec2569 = buildPartialMonthSchedule(staff, 2569, 11, 21, true); // Days 1-21 filled, 22-31 ready for "จัดที่เหลือ"
  const nov2569 = buildPartialMonthSchedule(staff, 2569, 10, 30, false);
  const oct2569 = buildPartialMonthSchedule(staff, 2569, 9, 31, false);

  return [
    {
      id: 'buriram-er',
      name: 'อุบัติเหตุและฉุกเฉิน',
      staff,
      criteria: DEFAULT_CRITERIA,
      months: {
        '2569-10': {
          key: '2569-10',
          yearBE: 2569,
          monthIndex: 9,
          schedule: oct2569,
          savedAt: '20:15 น.',
          checklistDone: { c1: true, c2: true, c3: true, c4: true, c5: true, c6: true, c7: true, c8: true },
        },
        '2569-11': {
          key: '2569-11',
          yearBE: 2569,
          monthIndex: 10,
          schedule: nov2569,
          savedAt: '21:40 น.',
          checklistDone: { c1: true, c2: true, c3: true, c4: true, c5: true, c6: true, c7: true, c8: true },
        },
        '2569-12': {
          key: '2569-12',
          yearBE: 2569,
          monthIndex: 11,
          schedule: dec2569,
          savedAt: '22:50 น.',
          checklistDone: { c1: true, c2: true, c3: false, c4: false, c5: true, c6: true, c7: false, c8: false },
        },
      },
    },
  ];
}

export const INITIAL_PATIENT_LOAD: PatientLoadState = {
  critical: 5,       // ESI 1 (แดง)
  semi_critical: 9,  // ESI 2 (ชมพู/ส้ม)
  urgent: 18,        // ESI 3 (เหลือง)
  non_urgent: 7,     // ESI 4-5 (เขียว)
  observation: 10,   // สังเกตอาการ
};

export const INITIAL_UNPLANNED_EVENTS: UnplannedEvent[] = [
  {
    id: 'ue-1',
    dateKey: '2569-12-05',
    day: 5,
    staffId: 'rn-8',
    staffName: 'น.ส.จิราพร ศักดิ์โกมลศรี',
    type: 'ลาป่วย',
    shiftAffected: 'บ',
    replacementStaffName: 'น.ส.อรนิตย์ ดวงสำราญ',
    status: 'จัดเวรแทนแล้ว',
    note: 'ไข้หวัดใหญ่ แจ้งก่อนขึ้นเวร 4 ชม.',
  },
  {
    id: 'ue-2',
    dateKey: '2569-12-10',
    day: 10,
    staffId: 'rn-12',
    staffName: 'น.ส.สุดารัตน์ ครบพร',
    type: 'ลากิจ',
    shiftAffected: 'ช',
    replacementStaffName: 'น.ส.วรัญญา ปะแตง',
    status: 'จัดเวรแทนแล้ว',
    note: 'ธุระครอบครัวด่วน',
  },
  {
    id: 'ue-3',
    dateKey: '2569-12-14',
    day: 14,
    staffId: 'rn-15',
    staffName: 'น.ส.ภัทราภรณ์ พวงมาลัย',
    type: 'ออกหน่วยปฐมพยาบาล',
    shiftAffected: 'ช',
    status: 'รอดำเนินการ',
    note: 'ทีมปฐมพยาบาลงานกีฬาจังหวัดบุรีรัมย์',
  },
  {
    id: 'ue-4',
    dateKey: '2569-12-02',
    day: 2,
    staffId: 'rn-7',
    staffName: 'นายอิทธิพงษ์ โสภณ',
    type: 'วิทยากร',
    shiftAffected: 'ช',
    replacementStaffName: 'นายวีระชัย เปลื้องรัมย์',
    status: 'จัดเวรแทนแล้ว',
    note: 'วิทยากรอบรมการคัดกรอง MOPH ED Triage',
  },
];

export const INITIAL_PSSUQ_SUBMISSIONS: PSSUQSubmission[] = [
  {
    id: 'pssuq-1',
    participantCode: 'ER-001',
    role: 'หัวหน้าแผนก / ผู้จัดตารางเวร',
    submittedAt: '18 ต.ค. 2569',
    scores: { 1: 5, 2: 5, 3: 5, 4: 5, 5: 5, 6: 5, 7: 4, 8: 5, 9: 5, 10: 5, 11: 5, 12: 5, 13: 4, 14: 5, 15: 5 },
    comment: 'ลดเวลาการจัดตารางเวรรายเดือนลงได้อย่างชัดเจน และระบบ OA ช่วยเตือนเวรติดกันเกิน 6 วันได้ทันที',
  },
  {
    id: 'pssuq-2',
    participantCode: 'ER-004',
    role: 'พยาบาลวิชาชีพ (Expert)',
    submittedAt: '19 ต.ค. 2569',
    scores: { 1: 5, 2: 5, 3: 4, 4: 5, 5: 4, 6: 5, 7: 5, 8: 4, 9: 5, 10: 5, 11: 4, 12: 5, 13: 5, 14: 4, 15: 5 },
    comment: 'กราฟจำนวนเวรต่อคนช่วยให้เห็นความยุติธรรมในการกระจายเวรดึกและเวรวันหยุดชัดเจนขึ้นมาก',
  },
  {
    id: 'pssuq-3',
    participantCode: 'ER-011',
    role: 'พยาบาลวิชาชีพ (Proficient)',
    submittedAt: '20 ต.ค. 2569',
    scores: { 1: 4, 2: 5, 3: 5, 4: 4, 5: 5, 6: 4, 7: 5, 8: 5, 9: 4, 10: 5, 11: 5, 12: 4, 13: 5, 14: 5, 15: 4 },
    comment: 'แดชบอร์ดเรียลไทม์แสดงค่า Productivity 85–115% ช่วยให้หัวหน้าเวรตัดสินใจขอเสริมกำลังคนในโซนวิกฤตได้เร็วขึ้น',
  },
  {
    id: 'pssuq-4',
    participantCode: 'ER-019',
    role: 'พยาบาลวิชาชีพ (Competent)',
    submittedAt: '21 ต.ค. 2569',
    scores: { 1: 5, 2: 4, 3: 5, 4: 5, 5: 4, 6: 5, 7: 4, 8: 5, 9: 5, 10: 4, 11: 5, 12: 5, 13: 4, 14: 4, 15: 5 },
    comment: 'ใช้งานง่ายกว่าโปรแกรม Excel เดิมมาก ไม่ต้องกลัวสูตรพังหรือข้อมูลไม่อัปเดต',
  },
  {
    id: 'pssuq-5',
    participantCode: 'ER-032',
    role: 'นักปฏิบัติการฉุกเฉินการแพทย์ (Paramedic)',
    submittedAt: '22 ต.ค. 2569',
    scores: { 1: 4, 2: 4, 3: 5, 4: 4, 5: 5, 6: 5, 7: 5, 8: 4, 9: 5, 10: 5, 11: 4, 12: 5, 13: 5, 14: 4, 15: 4 },
    comment: 'แสดงภารกิจ EMS และ 1669 แยกชัดเจนในตารางเวร ทำให้วางแผนทีมออกเหตุได้สะดวก',
  },
  {
    id: 'pssuq-6',
    participantCode: 'ER-048',
    role: 'เจ้าพนักงานฉุกเฉินการแพทย์ (AEMT)',
    submittedAt: '23 ต.ค. 2569',
    scores: { 1: 5, 2: 5, 3: 4, 4: 5, 5: 5, 6: 4, 7: 5, 8: 5, 9: 5, 10: 4, 11: 5, 12: 4, 13: 5, 14: 5, 15: 5 },
    comment: 'สีเวร ช/บ/ด ชัดเจนทั้งโหมดสว่างและโหมดมืด ดูง่ายบนหน้าจอแผนก',
  },
];

export const INITIAL_LINE_NOTIFY_STATE: import('../types/staffing').LineNotifyState = {
  settings: {
    enabled: true,
    groupName: 'ER Buriram Nurse Team',
    includeShiftSummary: true,
  },
  drafts: [
    {
      id: 'ln-draft-seed-1',
      createdAt: '14 ธ.ค. 2569 · 13:45 น.',
      eventType: 'sudden_leave',
      title: 'แจ้งภารกิจด่วน — ออกหน่วยปฐมพยาบาล (เวรเช้า 14 ธ.ค.)',
      message:
        '[NurseAI-ER แจ้งเตือนเวรด่วน]\nวันที่ 14 ธ.ค. 2569 · เวรเช้า (08:00–16:00 น.)\nน.ส.ภัทราภรณ์ พวงมาลัย (RN Expert) ติดภารกิจออกหน่วยปฐมพยาบาลงานกีฬาจังหวัดบุรีรัมย์\nสถานะ: รอจัดบุคลากรเสริมเพื่อรักษาเกณฑ์ RN เวรเช้า 16 คน — ท่านใดสะดวกขึ้นเวรแทนรบกวนแจ้งหัวหน้าเวรครับ',
      contextMetadata: {
        dateLabel: '14 ธันวาคม 2569',
        shiftLabel: 'เวรเช้า (08:00–16:00 น.)',
        staffName: 'น.ส.ภัทราภรณ์ พวงมาลัย',
        deficitSummary: 'ขาด RN 1 คนในเวรเช้า',
      },
    },
  ],
  messages: [
    {
      id: 'ln-msg-seed-1',
      sentAt: '10 ธ.ค. 2569 · 07:10 น.',
      senderLabel: 'NurseAI-ER Notify',
      eventType: 'call_in',
      title: 'จัดเวรแทนลากิจด่วนเรียบร้อย',
      message:
        '[แจ้งปรับเวรด่วน · เวรเช้า 10 ธ.ค. 2569]\nน.ส.สุดารัตน์ ครบพร ติดลากิจด่วน → น.ส.วรัญญา ปะแตง (Expert) รับขึ้นเวรแทนเรียบร้อยแล้ว อัตรากำลังเวรเช้าครบเกณฑ์ปลอดภัย 100% ครับ',
      readByCount: 54,
      aiEnhanced: true,
    },
    {
      id: 'ln-msg-seed-2',
      sentAt: '14 ธ.ค. 2569 · 08:05 น.',
      senderLabel: 'NurseAI-ER Notify',
      eventType: 'shift_change',
      title: 'สรุปอัตรากำลังประจำวัน (14 ธ.ค. 2569)',
      message:
        '[สรุปกำลังคน ER รพ.บุรีรัมย์ ประจำวันที่ 14 ธ.ค. 2569]\nเวรเช้า: ปฏิบัติงานพร้อมเกณฑ์ความปลอดภัย | เวรบ่าย: เตรียมรับผู้ป่วยช่วงบ่าย-เย็น | เวรดึก: ครบเกณฑ์ RN และ ACLS ครับ',
      readByCount: 61,
      aiEnhanced: false,
    },
  ],
};

export const INITIAL_SHIFT_REQUESTS: ShiftRequest[] = [
  {
    id: 'sr-seed-1',
    unitId: 'buriram-er',
    staffId: 'rn-8',
    staffName: 'น.ส.จิราพร ศักดิ์โกมลศรี',
    profession: 'RN',
    monthKey: '2569-12',
    startDay: 24,
    endDay: 25,
    requestType: 'request_off',
    priority: 'hard',
    reason: 'เดินทางร่วมงานครอบครัวต่างจังหวัด (แจ้งล่วงหน้าก่อนจัดเวรช่วงปลายเดือน)',
    status: 'pending',
    createdAt: '14 ธ.ค. 2569 · 09:20 น.',
  },
  {
    id: 'sr-seed-2',
    unitId: 'buriram-er',
    staffId: 'rn-19',
    staffName: 'นางชนมน อรุณรัมย์',
    profession: 'RN',
    monthKey: '2569-12',
    startDay: 27,
    endDay: 27,
    requestType: 'prefer_shift',
    desiredShift: 'ช',
    priority: 'soft',
    reason: 'สะดวกขึ้นเวรเช้าในวันอาทิตย์ เพื่อรับ-ส่งบุตรในช่วงเย็น',
    status: 'pending',
    createdAt: '14 ธ.ค. 2569 · 10:15 น.',
  },
  {
    id: 'sr-seed-3',
    unitId: 'buriram-er',
    staffId: 'pm-2',
    staffName: 'นายณัฐวุฒิ สายชล',
    profession: 'Paramedic',
    monthKey: '2569-12',
    startDay: 28,
    endDay: 29,
    requestType: 'prefer_duty',
    desiredShift: 'ช',
    desiredDuty: 'EMS',
    priority: 'soft',
    reason: 'ขอปฏิบัติหน้าที่ทีมออกเหตุ EMS ช่วงวันหยุดปลายปี (เตรียมความพร้อมรถ ALS)',
    status: 'approved',
    createdAt: '12 ธ.ค. 2569 · 15:30 น.',
    reviewedAt: '13 ธ.ค. 2569 · 11:00 น.',
    reviewerNote: 'อนุมัติตามสิทธิ์ EMS และความเหมาะสมของทีมช่วงเทศกาล',
    appliedToSchedule: true,
  },
  {
    id: 'sr-seed-4',
    unitId: 'buriram-er',
    staffId: 'na-3',
    staffName: 'น.ส.รัตนา พลอยงาม',
    profession: 'NA',
    monthKey: '2569-12',
    startDay: 26,
    endDay: 26,
    requestType: 'avoid_shift',
    avoidedShift: 'ด',
    priority: 'hard',
    reason: 'นัดตรวจสุขภาพประจำปีช่วงเช้าวันที่ 27 ธ.ค. ไม่สะดวกอยู่เวรดึกคืนวันที่ 26 ธ.ค.',
    status: 'approved',
    createdAt: '11 ธ.ค. 2569 · 14:10 น.',
    reviewedAt: '12 ธ.ค. 2569 · 08:45 น.',
    reviewerNote: 'รับทราบ งดจัดเวรดึกวันที่ 26 ธ.ค. ในระบบจัดเวรอัตโนมัติแล้ว',
  },
  {
    id: 'sr-seed-5',
    unitId: 'buriram-er',
    staffId: 'rn-8',
    staffName: 'น.ส.จิราพร ศักดิ์โกมลศรี',
    profession: 'RN',
    monthKey: '2570-01',
    startDay: 10,
    endDay: 12,
    requestType: 'request_leave',
    desiredShift: 'ปช',
    priority: 'hard',
    reason: 'อบรมฟื้นฟูวิชาการการพยาบาลผู้ป่วยวิกฤตฉุกเฉิน เขตสุขภาพที่ 9 จ.นครราชสีมา',
    status: 'pending',
    createdAt: '14 ธ.ค. 2569 · 11:05 น.',
  },
  {
    id: 'sr-seed-6',
    unitId: 'buriram-er',
    staffId: 'aemt-3',
    staffName: 'นายเกรียงไกร บุญมี',
    profession: 'AEMT',
    monthKey: '2570-01',
    startDay: 1,
    endDay: 2,
    requestType: 'prefer_duty',
    desiredShift: 'บ',
    desiredDuty: '1669',
    priority: 'soft',
    reason: 'ขออาสาช่วยศูนย์สั่งการ 1669 ช่วงเทศกาลปีใหม่ 1–2 ม.ค.',
    status: 'pending',
    createdAt: '14 ธ.ค. 2569 · 13:00 น.',
  },
];


