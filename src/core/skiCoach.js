import { getAngleLabel, getLevelById, getScoreGrade, getStanceById } from './skiConstants.js';

/**
 * Snowboard-first 3-view (Side / Front / Back) Coaching & Skeletal Telemetry Engine.
 * Speaks crisp, practical CASI/AASI snowboarding biomechanics in plain Chinese for young riders.
 */

export function getCheckpointStatus(score) {
  if (score >= 82) return { id: 'good', label: '达标', symbol: '✓', color: '#10B981' };
  if (score >= 66) return { id: 'warn', label: '可优化', symbol: '!', color: '#F59E0B' };
  return { id: 'bad', label: '优先改', symbol: '✕', color: '#EF4444' };
}

export function buildDetectionAudit(quality) {
  const pct = Math.round((quality?.avgConfidence || 0) * 100);
  const locked = quality?.lockedFrames ?? 0;
  const total = quality?.totalFrames ?? 1;
  const lockRatio = locked / Math.max(1, total);
  const angleMix = quality?.angleMixText || getAngleLabel(quality?.resolvedAngle);

  let level = 'high';
  let badge = `已锁准滑手 ${locked}/${total}帧 · 置信 ${pct}%`;
  let summary = '高清局部追焦已精准锁定滑手 33 关节点，已自动排除背景树林/路人干扰，骨骼角度与 ①~⑥ 改进标记可靠。';

  if (locked === 0 || pct < 48) {
    level = 'low';
    badge = locked === 0 ? '未自动锁定滑手 · 请点人纠偏' : `锁定帧偏少 ${locked}/${total}帧 · 置信 ${pct}%`;
    summary = '这段视频里人物偏小、遮挡较多或背景复杂，系统已拒绝误画假骨架。点击画面上方「🎯 点人纠偏」并点一下画面中的你，即可精准重锁并高清重算！';
  } else if (lockRatio < 0.72 || pct < 70) {
    level = 'mid';
    badge = `基本锁定 ${locked}/${total}帧 · 置信 ${pct}%`;
    summary = '大部分关键帧已准确锁定滑手，个别远景或遮挡帧未检出（已自动跳过未画假线）。若想更稳，可拖动下方区间滑块只分析清晰的那 1 个弯，或点「点人纠偏」。';
  }

  const checks = [
    {
      label: '人物追焦锁定率',
      ok: lockRatio >= 0.7 && locked >= 4,
      detail: `${locked} / ${total} 帧锁准真实滑手（绝不误画树林）`
    },
    {
      label: '33 关节骨骼置信度',
      ok: pct >= 68 && locked > 0,
      detail: locked > 0 ? `局部高清裁剪平均置信 ${pct}%` : '等待点人锁定'
    },
    {
      label: '分析片段动态完整',
      ok: Boolean(quality?.hasClearTurnCycle),
      detail: quality?.hasClearTurnCycle ? '检出清晰屈伸/换刃动态变化' : '片段偏直或幅度较轻，可框选换刃段重算'
    },
    {
      label: '逐帧视角分布',
      ok: true,
      detail: angleMix
    }
  ];

  return { level, pct, locked, total, badge, summary, checks };
}

/**
 * Structured major skeletal angle telemetry cards (6 cards adapted per view).
 */
export function buildSkeletalMetrics(rawStats, angle, level) {
  const isSide = angle === 'side';
  const [minK, maxK] = level.idealKneeDeg;
  const [minH, maxH] = level.idealHipFoldDeg;

  const kneeStatus = (deg) => {
    if (deg >= minK - 5 && deg <= maxK + 5) return 'good';
    if (deg >= minK - 16 && deg <= maxK + 14) return 'warn';
    return 'bad';
  };
  const hipStatus = (deg) => {
    if (deg >= minH - 4 && deg <= maxH + 4) return 'good';
    if (deg >= minH - 16 && deg <= maxH + 12) return 'warn';
    return 'bad';
  };

  if (isSide) {
    const comVal = rawStats.foreAftBalancePct;
    const comStatus = comVal >= -6 && comVal <= 18 ? 'good' : comVal >= -14 ? 'warn' : 'bad';
    return [
      {
        label: '前后重心偏移',
        value: `${comVal >= 0 ? '+' : ''}${comVal.toFixed(1)}%`,
        target: '-6% ~ +18% 居中略前',
        status: comStatus,
        note: comVal < -6 ? '重心明显偏后（后脚/后坐倾向）' : comVal > 18 ? '前扑偏多，注意立稳核心' : '质心稳压双脚中前部'
      },
      {
        label: '弯中主膝弯曲角',
        value: `${Math.round(rawStats.apexPrimaryKneeDeg)}°`,
        target: `${minK}° ~ ${maxK}°`,
        status: kneeStatus(rawStats.apexPrimaryKneeDeg),
        note:
          rawStats.apexPrimaryKneeDeg > maxK + 5
            ? '腿部偏直，缺乏屈膝缓冲压刃'
            : rawStats.apexPrimaryKneeDeg < minK - 5
            ? '弯中蹲得偏深（注意留出弹性）'
            : '膝踝弹性屈伸范围很舒服'
      },
      {
        label: '顶胯 / 折髋角',
        value: `${Math.round(rawStats.hipFoldDeg)}°`,
        target: `${minH}° ~ ${maxH}°`,
        status: hipStatus(rawStats.hipFoldDeg),
        note:
          rawStats.hipFoldDeg < minH - 4
            ? '折腰/撅屁股明显（未顶胯立脊柱）'
            : rawStats.hipFoldDeg > maxH + 4
            ? '髋部过度挺直，缺运动蓄力感'
            : '顶胯立背到位，核心不塌腰'
      },
      {
        label: '脊柱直立倾角',
        value: `${Math.round(rawStats.torsoForwardDeg)}°`,
        target: '8° ~ 28°',
        status: rawStats.torsoForwardDeg >= 6 && rawStats.torsoForwardDeg <= 30 ? 'good' : rawStats.torsoForwardDeg <= 40 ? 'warn' : 'bad',
        note: rawStats.torsoForwardDeg > 30 ? '上身前趴塌腰（易坐马桶/撅臀）' : '脊柱舒展立直，重心稳'
      },
      {
        label: '屈伸动态行程',
        value: `${rawStats.verticalPumpPct.toFixed(1)}%`,
        target: '≥ 7% 身高起伏',
        status: rawStats.verticalPumpPct >= 7 ? 'good' : rawStats.verticalPumpPct >= 4 ? 'warn' : 'bad',
        note: rawStats.verticalPumpPct < 6 ? '全程高度较僵硬，换刃缺引申' : '引申换刃 → 下压蓄力节奏清晰'
      },
      {
        label: '站姿宽度比例',
        value: `${Math.round(rawStats.stanceWidthPct)}%`,
        target: `${level.idealStanceWidthPct[0]}% ~ ${level.idealStanceWidthPct[1]}%`,
        status: rawStats.stanceWidthPct >= 10 ? 'good' : 'warn',
        note: '反映单板两脚站距与支撑稳度'
      }
    ];
  }

  // Front & Back view skeletal angle telemetry
  const [minA, maxA] = level.idealAngulationDeg;
  const angStatus =
    rawStats.hipAngulationDeg >= minA - 2 && rawStats.hipAngulationDeg <= maxA + 8
      ? 'good'
      : rawStats.hipAngulationDeg >= minA - 6
      ? 'warn'
      : 'bad';
  const shStatus =
    rawStats.shoulderTiltDeg <= level.maxShoulderTiltDeg
      ? 'good'
      : rawStats.shoulderTiltDeg <= level.maxShoulderTiltDeg + 6
      ? 'warn'
      : 'bad';

  return [
    {
      label: '弯中主膝弯曲角',
      value: `${Math.round(rawStats.apexPrimaryKneeDeg)}°`,
      target: `${minK}° ~ ${maxK}°`,
      status: kneeStatus(rawStats.apexPrimaryKneeDeg),
      note: `左膝 ${Math.round(rawStats.apexLeftKneeDeg)}° / 右膝 ${Math.round(rawStats.apexRightKneeDeg)}°`
    },
    {
      label: '顶胯 / 压刃反弓',
      value: `${rawStats.hipAngulationDeg >= 0 ? '+' : ''}${rawStats.hipAngulationDeg.toFixed(1)}°`,
      target: `+${minA}° ~ +${maxA}°`,
      status: angStatus,
      note: rawStats.hipAngulationDeg < minA - 2 ? '髋未充分顶出或整身内倒' : '立刃顶胯与上身平衡协调'
    },
    {
      label: '换刃重心横移幅',
      value: `${rawStats.comLateralSpanPct.toFixed(1)}%`,
      target: '≥ 16% 身高幅',
      status: rawStats.comLateralSpanPct >= 15 ? 'good' : rawStats.comLateralSpanPct >= 9 ? 'warn' : 'bad',
      note: rawStats.comLateralSpanPct < 12 ? '重心过板心偏浅，换刃犹豫' : '前/后刃切换重心穿越果断'
    },
    {
      label: '双肩水平倾角',
      value: `${rawStats.shoulderTiltDeg.toFixed(1)}°`,
      target: `≤ ${level.maxShoulderTiltDeg}°`,
      status: shStatus,
      note: rawStats.shoulderTiltDeg > level.maxShoulderTiltDeg ? '肩膀倾斜/甩肩反拧偏大' : '双肩平稳，肩板保持对齐'
    },
    {
      label: '折髋立背角',
      value: `${Math.round(rawStats.hipFoldDeg)}°`,
      target: `${minH}° ~ ${maxH}°`,
      status: hipStatus(rawStats.hipFoldDeg),
      note: rawStats.hipFoldDeg < minH - 4 ? '弯腰折腹偏深（防撅屁股/坐马桶）' : '核心挺立，传力通透'
    },
    {
      label: '双膝空间比',
      value: `${rawStats.kneeAnkleRatio.toFixed(2)}`,
      target: '≥ 0.80 防内扣',
      status: rawStats.kneeAnkleRatio >= 0.80 ? 'good' : rawStats.kneeAnkleRatio >= 0.70 ? 'warn' : 'bad',
      note: rawStats.kneeAnkleRatio < 0.78 ? '双膝略内扣，注意微外展稳刃' : '双膝支撑舒展无内扣'
    }
  ];
}

export function generateBoardCoaching({ levelId, stanceId, angle, metrics, rawStats, checkpoints, quality }) {
  const level = getLevelById(levelId);
  const stance = getStanceById(stanceId);
  const gradeInfo = getScoreGrade(metrics.total);

  const items = checkpoints.map((cp) => {
    const st = getCheckpointStatus(cp.score);
    return enrichCheckpointCoaching(cp, st, angle, level, stance, rawStats);
  });

  const sortedByWeakest = [...items].sort((a, b) => a.score - b.score);
  const weakest = sortedByWeakest[0];
  const strongest = [...items].sort((a, b) => b.score - a.score)[0];
  const allSolid = weakest.score >= 82;

  const primaryFocus = allSolid
    ? {
        checkpointNum: strongest.num,
        circle: strongest.circle,
        phaseId: 'T3',
        phaseLabel: '弯中施压',
        title: `这一段 6 项单板核心指标全部绿标！可以尝试更快换刃节奏与更深立刃`,
        whyItMatters: `在「${level.name}」标准下，你的重心、膝踝屈伸、顶胯与防反拧已经很干净，下一步重点是在蓝道保持流畅连贯换刃。`,
        cue: '「保持前脚主动入弯，前刃顶胯、后刃立背，把好动作连成整条雪道！」',
        drillTitle: '连续匀速 S 弯节奏挑战',
        drillDetail: '切换到「动作与节奏」Tab 打开单板 S 弯节拍器，在蓝道连滑 8 个对称前后刃弯，把这套框架刻进肌肉记忆。'
      }
    : {
        checkpointNum: weakest.num,
        circle: weakest.circle,
        phaseId: weakest.phaseId,
        phaseLabel: weakest.phaseLabel,
        title: weakest.focusHeadline,
        whyItMatters: weakest.whyItMatters,
        cue: weakest.cue,
        drillTitle: weakest.drillTitle,
        drillDetail: weakest.drillDetail
      };

  const strengths = items
    .filter((i) => i.score >= 78)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((i) => `${i.circle} ${i.label}（${i.score}分）：${i.praiseText}`);

  if (strengths.length === 0) {
    strengths.push(
      `${strongest.circle} ${strongest.label}相对最稳（${strongest.score}分），下一趟先把画面里标红/黄的 ${weakest.circle} ${weakest.label} 调顺，走刃流畅度会立刻跃升。`
    );
  }

  let verdictHeadline = '';
  if (quality.lockedFrames === 0) {
    verdictHeadline = '暂未在画面中自动锁准人物，点「🎯 点人纠偏」轻点自己即可立刻重算！';
  } else if (metrics.total >= 88) {
    verdictHeadline = `${getAngleLabel(angle)}单板框架很帅！重心、压刃和上下身协调都在高水准线上。`;
  } else if (metrics.total >= 78) {
    verdictHeadline = `整体姿态流畅，把 ${weakest.circle} ${weakest.label} 再收紧一点就能冲 88+！`;
  } else if (metrics.total >= 68) {
    verdictHeadline = `基本功在线，标红/黄的 ${weakest.circle} ${weakest.label} 是当前最影响走刃与换刃的环节。`;
  } else {
    verdictHeadline = `已锁定你的滑行特征，下一趟雪道只专注改好 ${weakest.circle} ${weakest.label} 这 1 件事就够了！`;
  }

  const speechScript = `单板综合评分 ${metrics.total} 分，评级 ${gradeInfo.grade}。${verdictHeadline} 下一趟只改这一件事：${primaryFocus.cue} ${primaryFocus.whyItMatters}`;

  return {
    grade: gradeInfo.grade,
    gradeLabel: gradeInfo.label,
    gradeTone: gradeInfo.tone,
    verdictHeadline,
    primaryFocus,
    strengths,
    checkpoints: items,
    skeletalMetrics: buildSkeletalMetrics(rawStats, angle, level),
    detectionAudit: buildDetectionAudit(quality),
    speechScript
  };
}

function enrichCheckpointCoaching(cp, status, angle, level, stance, raw) {
  const base = {
    ...cp,
    statusId: status.id,
    statusLabel: status.label,
    statusSymbol: status.symbol,
    statusColor: status.color
  };

  const isSide = angle === 'side';
  const isBack = angle === 'back';
  const leadFootName = stance.id === 'goofy' ? '右脚（前脚）' : '左脚（前脚）';

  // ① WEIGHT TRANSFER (重心转移与前脚控板)
  if (cp.key === 'comTransfer') {
    if (isSide) {
      const fa = raw.foreAftBalancePct;
      const backFootHeavy = fa < -6;
      if (status.id === 'good') {
        return {
          ...base,
          measuredText: `重心居中 ${fa >= 0 ? '+' : ''}${fa.toFixed(1)}%`,
          proRangeText: '参考 -6%~+18% 居中略前',
          shortSummary: `侧面质心垂线稳稳压在双脚中前部（${fa >= 0 ? '+' : ''}${fa.toFixed(1)}%），没有把重心躲到后脚扫雪，入弯响应非常积极。`,
          praiseText: '前后重心居中偏前，雪板板头抓雪很听话。',
          focusHeadline: '保持前脚主动控板重心',
          whyItMatters: '重心居中略偏前脚，板头才吃得住雪，换刃不会卡刃搓雪。',
          cue: `「换刃前先给${leadFootName} 60% 体重，前膝轻顶板头方向！」`,
          drillTitle: '绿道前脚引导入弯练',
          drillDetail: '每次准备换刃时刻意先将重心向板头方向轻推半步，体会板头主动切入雪面的丝滑感。'
        };
      }
      return {
        ...base,
        measuredText: backFootHeavy ? `重心偏后 ${fa.toFixed(1)}%` : `前扑偏大 +${fa.toFixed(1)}%`,
        proRangeText: '参考 -6%~+18% 居中略前',
        shortSummary: backFootHeavy
          ? `侧面重心垂线明显落在后侧（${fa.toFixed(1)}%），属于单板初中级最典型的“怕快缩后脚/后坐”，导致板头飘、只能靠后脚甩尾搓雪。`
          : `重心过度往前扑（+${fa.toFixed(1)}%），过雪包或变坡时容易板头扎雪不稳。`,
        praiseText: '滑行稳度不错，把重心稍微拉回两脚中心偏前脚马上轻快很多。',
        focusHeadline: backFootHeavy
          ? `改掉重心压后脚！敢把体重压给${leadFootName}（当前偏后 ${Math.abs(fa).toFixed(1)}%）`
          : '收稳前扑，把质心压回雪板正中偏前',
        whyItMatters: backFootHeavy
          ? '单板靠板头切雪带出转弯弧线；重心一躲到后脚，板头失压就会一路横搓扫雪、换刃极易卡刃摔倒！'
          : '上身往前扑过头会让后脚发轻、遇到硬雪容易打滑失控。',
        cue: backFootHeavy
          ? `「别怕速度往后躲！想象${leadFootName}脚底在踩油门，把髋部往前脚上方送！」`
          : '「两脚均匀踩实雪板，靠屈膝降重心，别整个人往前趴！」',
        drillTitle: backFootHeavy ? '绿道“前脚踩死换刃”练 × 2趟' : '平坡居中弹跳找重心 × 10次',
        drillDetail: backFootHeavy
          ? `找一条宽绿道，滑行时默念“压${leadFootName} → 换刃”，每次换刃前先轻轻把重心移向前脚鞋尖/鞋跟再倾倒，2 趟彻底戒掉后脚扫雪！`
          : '在缓坡做轻幅上下弹性起伏，感受双脚板底均匀压雪的居中黄金点。'
      };
    }

    // Front or Back: Lateral COM cross-over across toe/heel edge
    const span = raw.comLateralSpanPct;
    if (status.id === 'good') {
      return {
        ...base,
        measuredText: `重心横移 ${span.toFixed(1)}%`,
        proRangeText: '参考 ≥ 16% 身高幅',
        shortSummary: isBack
          ? `背面轨迹清晰显示前/后刃切换时重心果断跨越雪板中线（横移幅 ${span.toFixed(1)}%），换刃干脆不拖拉。`
          : `正面检出清晰的左右换刃重心转移弧线（横移幅 ${span.toFixed(1)}%），入弯敢于向新刃方向倾倒。`,
        praiseText: '换刃时重心跨越雪板果断流畅，转弯衔接很顺。',
        focusHeadline: '保持换刃重心果断过板心',
        whyItMatters: '重心先于雪板跨越滚落线，才能顺畅完成前刃↔后刃切换。',
        cue: '「换刃瞬间放松旧刃，主动把骨盆送向新刃一侧！」',
        drillTitle: '滚落线连贯 S 弯换重心练',
        drillDetail: '在蓝道做节奏均匀的大半径 S 弯，感受每次出弯顺势把重心倒进下一弯。'
      };
    }
    return {
      ...base,
      measuredText: `过板偏浅 ${span.toFixed(1)}%`,
      proRangeText: '参考 ≥ 16% 身高幅',
      shortSummary: `片段中重心跨越雪板左右边缘的幅度偏小（仅 ${span.toFixed(1)}%），常见于单板换刃犹豫、只靠拧腰甩板而身体没真正倒向新刃。`,
      praiseText: '滑行路线平稳，换刃时胆子放大一点把重心倒过去就丝滑了。',
      focusHeadline: `换刃果断让重心跨过雪板（当前横移仅 ${span.toFixed(1)}%）`,
      whyItMatters: '身体不敢跨过板心倒向新刃时，雪板只能长时间平着搓雪，很容易在换刃瞬间卡到旧刃摔跤。',
      cue: '「别只靠脚硬拧板！先把胯和胸口整体向新弯内侧倾倒，雪板自然立起新刃！」',
      drillTitle: '绿道“大步倾倒换刃”练 × 2趟',
      drillDetail: '在宽缓绿道拉大转弯幅度，刻意感受每次换刃时骨盆明显从板的一侧平滑移到另一侧，再渐进压刃。'
    };
  }

  // ② LEG PRESSURE & FLEXION (腿部施压与屈伸)
  if (cp.key === 'legPressure') {
    const knee = raw.apexPrimaryKneeDeg;
    const pump = raw.verticalPumpPct;
    const [minK, maxK] = level.idealKneeDeg;

    if (status.id === 'good') {
      return {
        ...base,
        measuredText: `主膝 ${Math.round(knee)}° · 屈伸 ${pump.toFixed(0)}%`,
        proRangeText: `参考膝角 ${minK}°~${maxK}°`,
        shortSummary: `弯中膝关节弯曲蓄压非常到位（${Math.round(knee)}°），配合 ${pump.toFixed(0)}% 的引申-下压行程，既能稳稳吃住雪面颠簸又能把雪板压弯走刃。`,
        praiseText: `膝角 ${Math.round(knee)}° 弹性充沛，屈伸施压节奏很地道。`,
        focusHeadline: '巩固引申换刃与渐进压刃',
        whyItMatters: '有节奏的膝踝屈伸能自动吸收雪包震动并释放雪板回弹。',
        cue: '「换刃轻柔站高卸压，弯中渐进屈膝把板刃踩实！」',
        drillTitle: '“起-压”节拍器走刃练',
        drillDetail: '跟着节拍器在蓝道练“换刃引申—弯中渐进下压”，把腿部避震器用满。'
      };
    }

    const tooStiff = knee > maxK + 5;
    const lowPump = pump < 5.5;
    return {
      ...base,
      measuredText: tooStiff ? `腿部偏直 ${Math.round(knee)}°` : lowPump ? `缺屈伸变化 (${pump.toFixed(0)}%)` : `蹲姿偏深 ${Math.round(knee)}°`,
      proRangeText: `参考 ${minK}°~${maxK}° · 屈伸 ≥ 7%`,
      shortSummary: tooStiff
        ? `弯中双腿膝角偏直（实测 ${Math.round(knee)}°），像“僵尸直腿”硬扛雪面，过颠簸容易弹跳、板刃也压不实。`
        : lowPump
        ? `滑行全程重心高低几乎不变（屈伸行程仅 ${pump.toFixed(1)}%），缺少“换刃引申减重 → 弯中下压施压”的弹性节奏。`
        : `弯中蹲得偏低过深（${Math.round(knee)}°），容易大腿过早乳酸爆炸且换刃起身迟钝。`,
      praiseText: '下盘支撑基础在线，把膝踝屈伸弹性调活会立刻丝滑一个档次。',
      focusHeadline: tooStiff
        ? `改掉“僵尸直腿”！弯中主动屈膝压刃（当前 ${Math.round(knee)}°）`
        : lowPump
        ? '加入“换刃引申 → 弯中下压”的腿部屈伸节奏'
        : `留出腿部缓冲余量，别一口气蹲死（当前 ${Math.round(knee)}°）`,
      whyItMatters: tooStiff
        ? '单板膝盖伸太直就没有减震和施压杠杆，一压硬雪或雪包板刃立刻抖动侧滑。'
        : '换刃时不会伸展减重、弯中不会渐进屈膝施压，会让换刃很沉重、板尾容易扫雪。',
      cue: tooStiff
        ? '「全程保持膝盖像弹簧微弯，前刃小腿顶鞋舌、后刃柔和屈膝吃住压力！」'
        : '「换刃默念“起”微微站高减重，入弯默念“压”顺着弯道慢慢屈膝踩实！」',
      drillTitle: '“起—压”动态屈伸换刃练 × 2趟',
      drillDetail: '选一条缓坡，每次换刃过滚落线前先轻微伸展膝盖让雪板变轻，换完新刃后像压弹簧一样渐进屈膝把刃压稳。'
    };
  }

  // ③ HIP PUSH & ALIGNMENT (顶胯与髋位对齐 — 单板核心！)
  if (cp.key === 'hipPush') {
    const fold = raw.hipFoldDeg;
    const ang = raw.hipAngulationDeg;
    const [minH, maxH] = level.idealHipFoldDeg;
    const [minA] = level.idealAngulationDeg;

    if (status.id === 'good') {
      return {
        ...base,
        measuredText: isSide ? `顶胯折髋 ${Math.round(fold)}°` : `反弓 +${ang.toFixed(1)}° · 髋 ${Math.round(fold)}°`,
        proRangeText: isSide ? `参考 ${minH}°~${maxH}° 不撅臀` : `参考反弓 ≥ +${minA}°`,
        shortSummary: isSide
          ? `侧面看髋部挺立顺畅（折髋角 ${Math.round(fold)}°），没有前刃“撅屁股”或后刃“坐马桶”折腰，体重直接传到板刃上！`
          : `弯中髋部推进与反弓角度清晰（+${ang.toFixed(1)}°），立刃扎实又没整个人硬倒，单板走刃姿态很酷！`,
        praiseText: '髋位对齐扎实、顶胯舒展不撅屁股，刃角抓雪很稳。',
        focusHeadline: '稳固前刃顶胯与后刃立背框架',
        whyItMatters: '髋部是单板全身最重的质心块，髋在哪压，刃就在哪咬雪。',
        cue: '「前刃皮带扣向前上方顶出去，后刃立直脊柱别坐出雪板！」',
        drillTitle: '前刃顶胯 + 后刃贴墙巩固练',
        drillDetail: '继续保持前刃收臀顶胯、后刃挺胸立背的清晰肌肉记忆。'
      };
    }

    const buttOutOrToilet = fold < minH - 4;
    const banking = !isSide && ang < minA - 2;
    return {
      ...base,
      measuredText: buttOutOrToilet ? `折腰/撅臀 (${Math.round(fold)}°)` : `顶胯不足 (${ang.toFixed(1)}°)`,
      proRangeText: isSide ? `参考 ${minH}°~${maxH}°` : `参考反弓 ≥ +${minA}°`,
      shortSummary: buttOutOrToilet
        ? `检测到明显折髋弯腰（折髋角仅 ${Math.round(fold)}°，参考 ≥ ${minH}°）——单板最常见表现为前刃“撅屁股不顶胯”或后刃“坐马桶塌腰”，导致雪板立不起刃、极易侧滑！`
        : banking
        ? `弯中顶胯反弓偏浅（仅 ${ang.toFixed(1)}°），身体倾向于直板内倒，雪板抓雪容错率偏低。`
        : `髋部发力推进偏直硬（${Math.round(fold)}°），入弯缺少主动送胯立刃的感觉。`,
      praiseText: '基础平衡不错，把髋部往前上方多顶出 5 厘米姿态立刻变高级！',
      focusHeadline: buttOutOrToilet
        ? `改掉撅屁股/坐马桶！立直上身主动顶胯（当前折髋 ${Math.round(fold)}°）`
        : `加强弯中主动顶胯立刃（当前反弓 ${ang.toFixed(1)}°）`,
      whyItMatters: '单板只要一弯腰撅屁股，全身重量就会掉到雪板边缘外面，前刃抓不住雪、后刃一遇硬雪直接屁股着地！',
      cue: '「前刃把皮带扣主动往前上方顶出、小腿紧贴鞋舌；后刃立直腰背像靠椅背滑，绝不折腰撅屁股！」',
      drillTitle: '前刃顶胯“贴墙滑行”练 × 2趟',
      drillDetail: '在绿道专练前刃：收紧臀大肌把胯向前顶过脚尖上方，同时肩背立直不前趴；练后刃时挺胸抬头靠屈膝与勾脚尖控刃，立刻告别撅屁股与坐马桶！'
    };
  }

  // ④ ANTI-COUNTER-ROTATION & SHOULDER ALIGNMENT (防反拧与肩板对齐)
  if (cp.key === 'antiCounter') {
    if (isSide) {
      const torso = raw.torsoForwardDeg;
      if (status.id === 'good') {
        return {
          ...base,
          measuredText: `脊柱前倾 ${Math.round(torso)}°`,
          proRangeText: '参考 8°~28° 立直稳态',
          shortSummary: `侧面躯干保持稳健立直（前倾 ${Math.round(torso)}°），核心绷住不乱晃，发力传递高效。`,
          praiseText: '躯干挺立干练，核心控制非常稳。',
          focusHeadline: '保持核心立直不弯腰',
          whyItMatters: '躯干立稳了，下肢换刃才不会被上半身惯性拖偏。',
          cue: '「胸口自然打开，用下肢屈伸而不是弯腰来找平衡！」',
          drillTitle: '抱胸/抓裤缝核心稳态滑行',
          drillDetail: '缓坡双手轻贴裤缝滑行，体会纯靠下肢立刃转弯的利落感。'
        };
      }
      return {
        ...base,
        measuredText: `躯干前趴 ${Math.round(torso)}°`,
        proRangeText: '参考 8°~28°',
        shortSummary: `侧面检测到上半身明显前趴折腰（前倾 ${Math.round(torso)}°），容易联动引发撅屁股或坐马桶，换刃动作变笨重。`,
        praiseText: '滑行敢于发力，把胸口抬正立起马上帅很多。',
        focusHeadline: `挺起上半身，改掉弯腰前趴（当前前倾 ${Math.round(torso)}°）`,
        whyItMatters: '弯腰低头会让核心散掉、视线变短，遇到陡一点的雪道更容易慌张摔倒。',
        cue: '「抬头看前方 10 米，把胸口挺正，靠弯膝盖而不是弯腰来降重心！」',
        drillTitle: '抓裤缝立背滑行 × 2趟',
        drillDetail: '在缓坡双手轻贴雪裤外侧滑行 2 趟，强迫脊柱挺立、抬头看远方，迅速修正前趴习惯。'
      };
    }

    const shTilt = raw.shoulderTiltDeg;
    const upperTwist = raw.upperSwayDeg;
    if (status.id === 'good') {
      return {
        ...base,
        measuredText: `肩倾 ${shTilt.toFixed(1)}°`,
        proRangeText: `参考 ≤ ${level.maxShoulderTiltDeg}°`,
        shortSummary: `弯中双肩平稳对齐（倾斜仅 ${shTilt.toFixed(1)}°），换刃时没有用甩肩膀、拧麻花来硬带雪板，滑行非常干净！`,
        praiseText: `双肩水平控在 ${shTilt.toFixed(1)}° 内，肩板对齐无反拧。`,
        focusHeadline: '继续保持肩板一线不反拧',
        whyItMatters: '肩膀与雪板保持对齐，换刃才丝滑不卡刃、出弯板尾不乱甩。',
        cue: '「双肩像焊在雪板正上方，前肩轻带入弯，后肩绝不反甩！」',
        drillTitle: '抓裤缝肩板对齐巩固练',
        drillDetail: '保持换刃时上半身安静跟随，不靠甩臂借力。'
      };
    }
    return {
      ...base,
      measuredText: `肩倾/反拧 ${shTilt.toFixed(1)}°`,
      proRangeText: `参考 ≤ ${level.maxShoulderTiltDeg}°`,
      shortSummary: `检测到弯中双肩大幅倾斜或拧动（肩倾 ${shTilt.toFixed(1)}°，上身摆幅 ${Math.round(upperTwist)}°），存在单板初中级最常见的“反拧 / 甩后手强拧转弯”倾向。`,
      praiseText: '转弯果断，把乱甩的肩膀和后手收稳立刻从新手变进阶范儿！',
      focusHeadline: `戒掉甩肩反拧！稳住双肩与雪板对齐（当前肩倾 ${shTilt.toFixed(1)}°）`,
      whyItMatters: '用上半身反方向猛甩来强拧雪板，会让板尾剧烈搓雪失速，甚至在换刃时直接“推后刃变卡前刃”摔大跤。',
      cue: '「双手抓稳雪裤裤缝！肩膀和雪板始终保持一条直线，靠前脚和顶胯带动转弯！」',
      drillTitle: '抓裤缝防反拧滑行 × 2趟',
      drillDetail: '接下来 2 趟全程把两只手轻贴在雪裤外侧裤缝上不离开，强迫自己放弃甩手借力，体会肩、髋、板整体联动转弯的丝滑感！'
    };
  }

  // ⑤ STANCE & KNEE ALIGNMENT (站姿与双膝空间)
  if (cp.key === 'stanceKnees') {
    const ratio = raw.kneeAnkleRatio;
    const stanceW = raw.stanceWidthPct;
    if (status.id === 'good') {
      return {
        ...base,
        measuredText: isSide ? `站距 ${Math.round(stanceW)}% 身高` : `双膝比 ${ratio.toFixed(2)}`,
        proRangeText: isSide ? '站距稳健对称' : '参考 ≥ 0.80 无内扣',
        shortSummary: `双脚站距与双膝支撑空间协调稳固（膝踝比 ${ratio.toFixed(2)}），没有双膝内塌，能均匀分配板头板尾支撑力。`,
        praiseText: '下盘站姿宽窄适中、双膝支撑稳健不内扣。',
        focusHeadline: '保持舒展对称的下盘站姿',
        whyItMatters: '双膝微外展留出空间，不仅保护半月板，还能让压刃发力更直接。',
        cue: '「双膝微微向脚尖外侧打开，像稳稳扎马步踩在雪板上！」',
        drillTitle: '微外展双膝压刃热身',
        drillDetail: '上雪前穿板感受两膝朝向与固定器角度一致、不向内磕碰。'
      };
    }
    const knockKnees = !isSide && ratio < 0.78;
    return {
      ...base,
      measuredText: knockKnees ? `双膝略内扣 (${ratio.toFixed(2)})` : `站姿同步待收紧`,
      proRangeText: '参考膝踝比 ≥ 0.80',
      shortSummary: knockKnees
        ? `弯中双膝间距明显窄于两脚踝间距（比值 ${ratio.toFixed(2)}），双膝有向内塌陷（X型内扣）趋势，发力卸掉且容易伤膝盖。`
        : `两腿屈伸同步性与站姿支撑略不均衡，前后脚协同还可进一步收稳。`,
      praiseText: '站姿基础稳定，微调双膝朝向就能让压刃更扎实。',
      focusHeadline: knockKnees ? `打开双膝空间，改掉弯中膝盖内扣（比值 ${ratio.toFixed(2)}）` : '理顺前后腿同步屈伸协同',
      whyItMatters: knockKnees
        ? '双膝往里塌会让重心锁死、压不住板刃，高速颠簸时还会给膝关节内侧韧带带来额外压力。'
        : '前后腿配合不同步会让雪板扭转不均匀、出弯不稳。',
      cue: '「双膝顺着固定器脚尖方向微微向外撑开，绝不往中间磕！」',
      drillTitle: '“膝对脚尖”缓坡压刃练 × 2趟',
      drillDetail: '在绿道滑行时时刻留意膝盖朝向正对雪鞋脚尖上方，前刃用两膝共同轻压鞋舌、后刃共同稳收，护膝又稳刃！'
    };
  }

  // ⑥ HANDS BALANCE & GAZE STABILITY (手位平衡与视线)
  const handsScore = raw.handsCalmScore;
  const headScore = raw.headStabilityScore;
  if (status.id === 'good') {
    return {
      ...base,
      measuredText: `手位 ${handsScore}分 · 视线稳态 ${headScore}分`,
      proRangeText: '双手稳架板头尾 · 目视前方',
      shortSummary: `双手自然垂稳在雪板板头/板尾上方（${handsScore}分），没有大风车乱甩手臂，头部视线平稳（${headScore}分），滑行范儿很轻松！`,
      praiseText: '手臂安静不乱挥、视线稳看前方，整体节奏很松弛。',
      focusHeadline: '保持轻松手位与提前看路',
      whyItMatters: '眼睛看哪、前手引向哪，单板就会自然往哪走，手臂越安静换刃越利落。',
      cue: '「前手轻指目标方向，后手自然垂稳，眼睛提前看前方 8~10 米！」',
      drillTitle: '前手指路滑行练',
      drillDetail: '滑行时用前手轻指下一个弯的落点，让眼神和肩线提前引导转弯。'
    };
  }

  const flailing = handsScore < 76;
  return {
    ...base,
    measuredText: flailing ? `手臂乱挥 (${handsScore}分)` : `视线/头晃 (${headScore}分)`,
    proRangeText: '手稳在腰胯旁 · 抬头看远方',
    shortSummary: flailing
      ? `检测到手臂明显举高挥舞或单手外甩（手位 ${handsScore}分），这种“大风车手”不仅影响美感，还会顺带引发上半身反拧破坏压刃。`
      : `滑行中头部相对肩部晃动偏大（稳态 ${headScore}分），常见于紧张低头盯雪板，会让你动作变僵硬。`,
    praiseText: '主干滑行节奏不错，把乱飞的手收回来立刻稳重又好看！',
    focusHeadline: flailing ? `收住“大风车手”！把双手稳在腰胯附近（手位 ${handsScore}分）` : '抬头看前方 8~10 米，戒掉低头盯雪板',
    whyItMatters: flailing
      ? '手臂一乱挥，上半身转动惯量瞬间把雪板带偏，越甩手越失衡、越容易卡刃。'
      : '一直低头看脚下会让你对坡度变化反应慢半拍，同时不自觉把腰弯下去。',
    cue: flailing
      ? '「把两只手收稳在板头板尾上方腰胯高度，像随时能摸到裤缝一样安静！」'
      : '「下巴抬平盯住前方 10 米你想去的位置，别再低头看脚下的雪板！」',
    drillTitle: flailing ? '抓裤缝/端稳双手滑行 × 2趟' : '“前手指路看远方”滑行 × 2趟',
    drillDetail: flailing
      ? '在绿道全程双手轻触裤缝或稳稳悬在板头板尾上方 20 厘米处，禁止高举过肩，2 趟彻底改掉大风车手！'
      : '滑行前先选定下方 15 米处的一个雪道标志物，眼睛盯着它用前手轻指滑过去，强迫视线抬离雪板。'
  };
}
