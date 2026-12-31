export const SKI_LEVELS = [
  {
    id: 'wedge',
    name: '初学犁式',
    enName: 'Beginner Wedge',
    shortName: '犁式入门',
    tag: '绿道控速 · 找准重心',
    idealKneeDeg: [130, 158],
    idealAngulationDeg: [4, 18],
    minParallelRatio: 0.68,
    maxShinTorsoDiffDeg: 18,
    maxShoulderTiltDeg: 15,
    idealForeAftPct: [-6, 14]
  },
  {
    id: 'parallel',
    name: '平行进阶',
    enName: 'Parallel Progression',
    shortName: '平行进阶',
    tag: '初中级主力 · 外脚施压与顶胯',
    idealKneeDeg: [118, 150],
    idealAngulationDeg: [9, 26],
    minParallelRatio: 0.80,
    maxShinTorsoDiffDeg: 14,
    maxShoulderTiltDeg: 12,
    idealForeAftPct: [-4, 16]
  },
  {
    id: 'carving',
    name: '初级刻滑',
    enName: 'Early Carving',
    shortName: '刻滑立刃',
    tag: '中级拉弧 · 深度反弓走刃',
    idealKneeDeg: [108, 144],
    idealAngulationDeg: [14, 32],
    minParallelRatio: 0.86,
    maxShinTorsoDiffDeg: 11,
    maxShoulderTiltDeg: 10,
    idealForeAftPct: [-2, 18]
  }
];

export const CAMERA_ANGLES = [
  {
    id: 'auto',
    name: '自动判断',
    shortName: '自动',
    desc: 'AI 根据肩髋投影与面部朝向自动识别侧面 / 正面 / 背面'
  },
  {
    id: 'side',
    name: '侧面拍',
    shortName: '侧面',
    en: 'Side',
    desc: '雪道旁横拍，最准查坐后座、小腿顶鞋舌、折髋与双手前架'
  },
  {
    id: 'front',
    name: '正面拍',
    shortName: '正面',
    en: 'Front',
    desc: '弯下迎面拍摄，最直观查顶胯反弓、外脚施压、防内八字与双肩水平'
  },
  {
    id: 'back',
    name: '背面拍',
    shortName: '背面',
    en: 'Back',
    desc: '雪友跟拍正后方，最适合查换刃重心穿越、双小腿平行度与防甩肩'
  }
];

export const TURN_PHASES = [
  { id: 'T1', code: 'T1', name: '引申换刃', en: 'Transition' },
  { id: 'T2', code: 'T2', name: '入弯引导', en: 'Initiation' },
  { id: 'T3', code: 'T3', name: '弯中施压', en: 'Apex Load' },
  { id: 'T4', code: 'T4', name: '出弯控速', en: 'Completion' },
  { id: 'T5', code: 'T5', name: '释放衔接', en: 'Release' }
];

export const CHECKPOINT_META = [
  { num: 1, circle: '①', key: 'comTransfer', label: '重心转移', en: 'Weight Transfer', defaultPhase: 'T2' },
  { num: 2, circle: '②', key: 'legPressure', label: '腿部施压', en: 'Leg Pressure', defaultPhase: 'T3' },
  { num: 3, circle: '③', key: 'hipAngulation', label: '顶胯反弓', en: 'Hip Angulation', defaultPhase: 'T3' },
  { num: 4, circle: '④', key: 'separation', label: '上下身分离', en: 'Separation', defaultPhase: 'T3' },
  { num: 5, circle: '⑤', key: 'parallelStance', label: '双腿平行', en: 'Parallel Legs', defaultPhase: 'T3' },
  { num: 6, circle: '⑥', key: 'handsBalance', label: '手位稳定', en: 'Hands & Balance', defaultPhase: 'T4' }
];

export const RHYTHM_PRESETS = [
  {
    id: 'medium_parallel',
    name: '中弯平行节奏',
    cadenceLabel: '1.8s / 弯',
    pressMs: 1150,
    switchMs: 650,
    desc: '初中级蓝道最舒服的平行转弯频率：压实外脚 1.15s → 引申换刃 0.65s'
  },
  {
    id: 'wedge_steady',
    name: '初学犁式换重心',
    cadenceLabel: '2.4s / 弯',
    pressMs: 1550,
    switchMs: 850,
    desc: '绿道练重心从左脚稳稳倒到右脚，留足时间感受外脚承重再换下一弯'
  },
  {
    id: 'short_snap',
    name: '小弯连续点杖',
    cadenceLabel: '1.15s / 弯',
    pressMs: 720,
    switchMs: 430,
    desc: '高频紧凑换刃与上下身分离训练，适合练脚下快切、上身稳朝山下'
  },
  {
    id: 'carve_arc',
    name: '大弯顶胯拉弧',
    cadenceLabel: '2.6s / 弯',
    pressMs: 1850,
    switchMs: 750,
    desc: '充裕弯中蓄压时间，专练入弯顶胯反弓、外腿踩死切出干净双轨'
  }
];

export const BEGINNER_FAULT_GUIDES = [
  {
    id: 'backseat',
    tag: '侧面必查',
    angleHint: '侧面拍',
    title: '坐后座 (Backseat)',
    symptom: '屁股明显落后于脚踝，小腿直立不顶鞋舌，板头轻飘容易失控加速。',
    cue: '「小腿胫骨全程轻顶雪鞋鞋舌，想象脚底前掌在踩油门！」',
    drill: '绿道双手扶膝滑行 2 趟：滑行时掌心轻扶髌骨上方，强迫踝膝微曲前压，立刻告别屁股后坐。'
  },
  {
    id: 'inside_weight',
    tag: '正面 / 背面',
    angleHint: '正面 & 背面',
    title: '外脚没踩实 / 倒内脚',
    symptom: '转弯时害怕把重心全给山下外侧板，内侧板反而承重打滑、板尾横扫刹车。',
    cue: '「弯中敢把 80% 体重压在外侧板，内侧板轻到随时能抬起来！」',
    drill: '单腿外脚抬内板尾（Javelin / 鹤立）：中低速转弯过滚落线后，轻抬内侧雪板板尾 5 厘米滑 2 秒。'
  },
  {
    id: 'banking',
    tag: '正面 / 背面',
    angleHint: '正面 & 背面',
    title: '不会顶胯 / 整个人内倒 (Banking)',
    symptom: '想立刃时把整个人像木板一样往山坡里倒，肩比胯更靠里，雪板瞬间失去抓雪力侧滑摔倒。',
    cue: '「胯往弯内顶进去，外侧肩膀压住往山下立，身体折出漂亮 C 字！」',
    drill: '摸外膝顶胯滑行：右转时左手去轻摸左膝外侧（左转反之），天然锁定顶胯反弓与外肩下压！'
  },
  {
    id: 'a_frame',
    tag: '正面 / 背面',
    angleHint: '正面 & 背面',
    title: '内八字 / X型膝 (A-Frame)',
    symptom: '弯中内侧膝盖往外腿方向磕碰，双膝距离比双脚踝还窄，内侧板不立刃甚至踩住外板。',
    cue: '「内侧膝盖主动往弯心方向推，双小腿像铁轨一样保持平行！」',
    drill: '无杖夹拳头滑行：感受双膝间始终留出一个拳头宽度，入弯时“小脚趾侧”主动滚刃带动内膝入弯。'
  },
  {
    id: 'counter_rotation',
    tag: '正面 / 背面',
    angleHint: '正面 & 背面',
    title: '甩肩膀拧转弯（上下身不分家）',
    symptom: '靠猛甩上半身和手臂把板子硬抡过来，雪板横搓刹死，下一弯完全衔接不上。',
    cue: '「拉链正对山下滚落线，只让肚脐以下像雨刮器一样左右摆！」',
    drill: '双手平举雪杖当方向盘（对着山下）：滑完一整条绿道/蓝道，雪杖始终平行于山底水平线不跟着转！'
  },
  {
    id: 'dropped_hands',
    tag: '三视角通用',
    angleHint: '侧面 & 正面',
    title: '垂手后甩 & 低头盯板头',
    symptom: '两只手掉在屁股两侧甚至往后甩，顺手把整个重心拽进后座；低头看板尖导致提前慌张。',
    cue: '「双手像端着一杯热拿铁稳在视野前下方，眼睛看前面 10 米雪道！」',
    drill: '端盘子前架滑行：想象胸前 30 厘米端着托盘，转弯全程确保余光都能看见两只手套。'
  }
];

export const SAMPLE_RUNS = [
  {
    id: 'sample-ski-front',
    title: '正面迎拍 · 顶胯反弓与外脚施压',
    subtitle: '真实雪道实拍 · 重点看顶胯 C 型折角、外腿承重与防内八字',
    level: 'parallel',
    angle: 'front',
    url: './samples/demo-ski-front.mp4',
    poster: './samples/demo-ski-front.jpg',
    credit: 'Wikimedia CC BY 3.0'
  },
  {
    id: 'sample-ski-side',
    title: '侧面横拍 · 重心前压与腿部屈伸',
    subtitle: '真实雪道实拍 · 重点看防坐后座、小腿顶鞋舌、折髋与双手前架',
    level: 'parallel',
    angle: 'side',
    url: './samples/demo-ski-side.mp4',
    poster: './samples/demo-ski-side.jpg',
    credit: 'Wikimedia CC BY 3.0'
  },
  {
    id: 'sample-ski-back',
    title: '背面跟拍 · 换刃重心转移与双腿平行',
    subtitle: '真实雪道实拍 · 重点看双轨平行、连续换刃过板心与防甩肩内倒',
    level: 'parallel',
    angle: 'back',
    url: './samples/demo-ski-back.mp4',
    poster: './samples/demo-ski-back.jpg',
    credit: 'Wikimedia CC BY 3.0'
  }
];

export const CHINA_LLM_PRESETS = [
  {
    id: 'qwen',
    name: '通义千问 Qwen-VL',
    endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    model: 'qwen-vl-plus'
  },
  {
    id: 'glm',
    name: '智谱 GLM-4V',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    model: 'glm-4v-flash'
  },
  {
    id: 'doubao',
    name: '火山豆包视觉',
    endpoint: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
    model: 'doubao-1-5-vision-pro-32k-250115'
  },
  {
    id: 'ollama',
    name: '本地 Ollama',
    endpoint: 'http://127.0.0.1:11434/v1/chat/completions',
    model: 'qwen2.5vl:7b'
  }
];

export function getLevelById(id) {
  return SKI_LEVELS.find((l) => l.id === id) || SKI_LEVELS[1];
}

export function getAngleById(id) {
  return CAMERA_ANGLES.find((a) => a.id === id) || CAMERA_ANGLES[0];
}

export function getAngleLabel(angle) {
  if (angle === 'side') return '侧面拍 (Side)';
  if (angle === 'back') return '背面拍 (Back)';
  return '正面拍 (Front)';
}

export function getAngleShort(angle) {
  if (angle === 'side') return '侧面';
  if (angle === 'back') return '背面';
  return '正面';
}

export function getScoreGrade(score) {
  if (score >= 90) return { grade: 'S', label: '雪道老炮范儿', tone: 'great' };
  if (score >= 83) return { grade: 'A+', label: '走刃流畅', tone: 'great' };
  if (score >= 76) return { grade: 'A', label: '框架扎实', tone: 'good' };
  if (score >= 68) return { grade: 'B+', label: '稳步进阶', tone: 'steady' };
  if (score >= 60) return { grade: 'B', label: '打磨基本功', tone: 'steady' };
  return { grade: 'C+', label: '找准突破口', tone: 'start' };
}
