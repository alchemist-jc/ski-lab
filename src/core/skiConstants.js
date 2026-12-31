export const SKI_LEVELS = [
  {
    id: 'beginner',
    name: '推坡换刃',
    enName: 'Beginner Edge Link',
    shortName: '推坡换刃',
    tag: '绿道落叶飘 → 初学 S 弯换刃',
    idealKneeDeg: [122, 156],
    idealHipFoldDeg: [118, 162],
    idealAngulationDeg: [4, 22],
    maxShoulderTiltDeg: 16,
    idealStanceWidthPct: [14, 34]
  },
  {
    id: 'intermediate',
    name: '走刃进阶',
    enName: 'Linked Turns',
    shortName: '走刃进阶',
    tag: '初中级主力 · 稳前脚重心、顶胯与防反拧',
    idealKneeDeg: [114, 148],
    idealHipFoldDeg: [124, 164],
    idealAngulationDeg: [8, 26],
    maxShoulderTiltDeg: 13,
    idealStanceWidthPct: [15, 34]
  },
  {
    id: 'carving',
    name: '初级刻滑',
    enName: 'Early Carving',
    shortName: '初级刻滑',
    tag: '中级走刃拉弧 · 深度压刃与流畅换刃',
    idealKneeDeg: [104, 140],
    idealHipFoldDeg: [126, 166],
    idealAngulationDeg: [12, 32],
    maxShoulderTiltDeg: 11,
    idealStanceWidthPct: [16, 36]
  }
];

export const BOARD_STANCES = [
  { id: 'regular', name: '左脚在前 (Regular)', shortName: '左前 Regular' },
  { id: 'goofy', name: '右脚在前 (Goofy)', shortName: '右前 Goofy' }
];

export const CAMERA_ANGLES = [
  {
    id: 'auto',
    name: '逐帧自动判断',
    shortName: '自动',
    desc: 'AI 逐帧识别正面/侧面/背面，并自动锁定最清晰片段评分'
  },
  {
    id: 'side',
    name: '侧面拍',
    shortName: '侧面',
    en: 'Side',
    desc: '道边横拍，最准查前脚重心、前刃顶胯、后刃防坐马桶与屈伸施压'
  },
  {
    id: 'front',
    name: '正面拍',
    shortName: '正面',
    en: 'Front',
    desc: '迎面拍摄，最直观查换刃重心过板、防反拧肩板对齐与立刃角度'
  },
  {
    id: 'back',
    name: '背面拍',
    shortName: '背面',
    en: 'Back',
    desc: '雪友后方跟拍，最适合看连续前/后刃切换、防甩后手与轨迹连贯'
  }
];

export const TURN_PHASES = [
  { id: 'T1', code: 'T1', name: '换刃引申', en: 'Edge Release' },
  { id: 'T2', code: 'T2', name: '入弯压前', en: 'Initiation' },
  { id: 'T3', code: 'T3', name: '弯中施压', en: 'Apex Load' },
  { id: 'T4', code: 'T4', name: '出弯稳刃', en: 'Completion' },
  { id: 'T5', code: 'T5', name: '释放衔接', en: 'Transition' }
];

export const CHECKPOINT_META = [
  { num: 1, circle: '①', key: 'comTransfer', label: '重心转移', en: 'Weight Shift', defaultPhase: 'T2' },
  { num: 2, circle: '②', key: 'legPressure', label: '腿部施压', en: 'Leg Pressure', defaultPhase: 'T3' },
  { num: 3, circle: '③', key: 'hipPush', label: '顶胯髋位', en: 'Hip Alignment', defaultPhase: 'T3' },
  { num: 4, circle: '④', key: 'antiCounter', label: '防反拧对齐', en: 'Shoulder Align', defaultPhase: 'T3' },
  { num: 5, circle: '⑤', key: 'stanceKnees', label: '站姿与双膝', en: 'Stance & Knees', defaultPhase: 'T3' },
  { num: 6, circle: '⑥', key: 'handsGaze', label: '手位与视线', en: 'Hands & Gaze', defaultPhase: 'T4' }
];

export const RHYTHM_PRESETS = [
  {
    id: 'linked_s_turn',
    name: '单板标准 S 弯',
    cadenceLabel: '2.0s / 弯',
    pressMs: 1300,
    switchMs: 700,
    desc: '蓝道最舒服的前/后刃走刃节奏：压刃蓄力 1.3s → 压前脚引申换刃 0.7s'
  },
  {
    id: 'beginner_switch',
    name: '初学换刃慢节奏',
    cadenceLabel: '2.6s / 弯',
    pressMs: 1750,
    switchMs: 850,
    desc: '留足时间体会重心压前脚、顺畅过板心换刃，告别换刃慌张卡刃'
  },
  {
    id: 'quick_edge',
    name: '快节奏连续换刃',
    cadenceLabel: '1.35s / 弯',
    pressMs: 850,
    switchMs: 500,
    desc: '高频紧凑换刃与膝踝弹性吸收训练，练出利落不拖泥带水的切雪感'
  },
  {
    id: 'deep_carve',
    name: '大弯压刃拉弧',
    cadenceLabel: '2.8s / 弯',
    pressMs: 2050,
    switchMs: 750,
    desc: '拉长前刃顶胯与后刃压刃蓄力时间，在宽道上画出干净单轨刻痕'
  }
];

export const BEGINNER_FAULT_GUIDES = [
  {
    id: 'back_foot',
    tag: '换刃必查',
    angleHint: '侧面 & 背面',
    title: '重心压后脚 / 扫雪搓雪',
    symptom: '怕速度把重心缩在后脚上，板头翘起切不进雪，只能靠后脚硬甩板尾搓雪减速，换刃特别费劲。',
    cue: '「入弯先给前脚 60% 体重！想象前膝盖主动往板头斜前方顶出去」',
    drill: '绿道“前脚点压换刃”练 2 趟：每次准备换刃前，刻意把前侧髋部向板头方向挪半步再倾倒换刃，板子立刻听话拐弯！'
  },
  {
    id: 'toe_butt_out',
    tag: '前刃高频',
    angleHint: '侧面 & 背面',
    title: '前刃撅屁股 / 不顶胯',
    symptom: '滑前刃时屁股往后撅、上身往前趴，重心留在雪板后方，前刃根本踩不实、稍微加速就板尾侧滑。',
    cue: '「前刃小腿稳顶鞋舌，把胯往前上方顶出去，像把皮带扣送向雪道上方！」',
    drill: '前刃“拉链贴墙”练 2 趟：滑前刃时有意识收紧臀部并向前顶胯，让膝盖、髋部、胸口尽量贴在同一个平面上，不折腰撅屁股。'
  },
  {
    id: 'heel_toilet',
    tag: '后刃高频',
    angleHint: '侧面 & 正面',
    title: '后刃“坐马桶” / 塌腰折腹',
    symptom: '滑后刃时屁股大幅掉到后刃外面、上身前趴平衡，看起来像坐马桶，雪板失压搓雪还特别费大腿。',
    cue: '「后刃立直后背像靠着椅背滑，用脚尖微勾+屈膝立刃，别把屁股甩出雪板！」',
    drill: '后刃“贴背滑行”练 2 趟：推后刃时想象背后贴着一面隐形墙，抬头看滑行方向，靠微微屈膝与提脚尖控速而不是弯腰撅臀。'
  },
  {
    id: 'counter_rot',
    tag: '初中级头号坑',
    angleHint: '正面 & 背面',
    title: '反拧 / 甩后手拧转弯',
    symptom: '换刃时猛甩后手和肩膀，上半身往右拧、下半身往左别着劲，导致出弯板尾横扫刹车甚至卡刃摔跤。',
    cue: '「双手像抓着裤缝贴在板头板尾上方，肩膀永远和雪板保持一条线！」',
    drill: '抓裤缝滑行 2 趟：双手轻抓雪裤外侧裤缝完成一整条绿道/蓝道连续换刃，彻底戒掉甩手臂借力反拧！'
  },
  {
    id: 'stiff_legs',
    tag: '三视角通用',
    angleHint: '侧面 & 正面',
    title: '僵尸直腿 / 蹲死不屈伸',
    symptom: '全程双腿笔直僵硬（膝角 >160°），或者从头蹲到底一动不动，遇到雪包立刻弹飞失衡。',
    cue: '「换刃微微站高卸压，过滚落线逐渐屈膝把压力踩进雪板里！」',
    drill: '“起—压”节奏换刃练：配合上方节拍器，在换刃瞬间轻柔引申减重，入弯后顺着离心力慢慢屈膝压实雪板。'
  },
  {
    id: 'gaze_hands',
    tag: '姿态加分项',
    angleHint: '三视角通用',
    title: '低头盯雪板 & 大风车手臂',
    symptom: '眼睛一直死盯自己脚下的雪板，手臂乱举乱挥找平衡，不仅动作难看还会提前僵硬。',
    cue: '「前手轻指你想去的方向，眼睛看前方 8~10 米雪道，后手自然垂稳！」',
    drill: '前手指路滑行：滑行时用前手食指轻轻指向你想滑去的下一个弯点，头和视线先转过去，身体和板子自然丝滑跟上！'
  }
];

export const SAMPLE_RUNS = [
  {
    id: 'sample-board-side',
    title: '侧面横拍 · 重心屈伸与防坐马桶',
    subtitle: '实拍单板远近变尺 · 测智能追焦放大、膝踝施压与顶胯折髋',
    level: 'intermediate',
    stance: 'regular',
    angle: 'auto',
    url: './samples/demo-board-side.mp4',
    poster: './samples/demo-board-side.jpg',
    credit: 'Mixkit 公开实拍'
  },
  {
    id: 'sample-board-front',
    title: '正面迎拍 · 换刃压刃与防反拧',
    subtitle: '实拍单板迎面换刃 · 测逐帧视角识别、肩板对齐与前脚重心',
    level: 'intermediate',
    stance: 'regular',
    angle: 'auto',
    url: './samples/demo-board-front.mp4',
    poster: './samples/demo-board-front.jpg',
    credit: 'Mixkit 公开实拍'
  },
  {
    id: 'sample-board-back',
    title: '背面远景跟拍 · 小人物树林自动追焦',
    subtitle: '16:9 树林小人物实战 · 验证绝不误认树林、自动放大追焦与 S 弯反拧诊断',
    level: 'intermediate',
    stance: 'regular',
    angle: 'auto',
    url: './samples/demo-board-back.mp4',
    poster: './samples/demo-board-back.jpg',
    credit: 'Mixkit 公开实拍'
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

export function getStanceById(id) {
  return BOARD_STANCES.find((s) => s.id === id) || BOARD_STANCES[0];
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

export function getAngleColor(angle) {
  if (angle === 'side') return '#FF5A1F';
  if (angle === 'back') return '#10B981';
  if (angle === 'front') return '#38BDF8';
  return '#64748B';
}

export function getScoreGrade(score) {
  if (score >= 90) return { grade: 'S', label: '雪道大神范儿', tone: 'great' };
  if (score >= 83) return { grade: 'A+', label: '走刃丝滑', tone: 'great' };
  if (score >= 76) return { grade: 'A', label: '框架扎实', tone: 'good' };
  if (score >= 68) return { grade: 'B+', label: '稳步进阶', tone: 'steady' };
  if (score >= 60) return { grade: 'B', label: '打磨基本功', tone: 'steady' };
  return { grade: 'C+', label: '找准突破口', tone: 'start' };
}
