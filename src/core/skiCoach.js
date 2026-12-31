import { getAngleLabel, getLevelById, getScoreGrade } from './skiConstants.js';

/**
 * Translates 3-view (Side / Front / Back) alpine ski biomechanics & 33-joint skeletal
 * measurements into crisp, pro-level, plain-language coaching tailored for young
 * beginner-to-intermediate skiers.
 */

export function getCheckpointStatus(score) {
  if (score >= 82) return { id: 'good', label: '达标', symbol: '✓', color: '#10B981' };
  if (score >= 66) return { id: 'warn', label: '可优化', symbol: '!', color: '#F59E0B' };
  return { id: 'bad', label: '优先改', symbol: '✕', color: '#EF4444' };
}

export function buildDetectionAudit(quality) {
  const pct = Math.round((quality?.avgConfidence || 0) * 100);
  const isFallback = quality?.engineMode === 'fallback-silhouette';

  let level = 'high';
  let badge = `骨骼锁定清晰 ${pct}%`;
  let summary = '全身 33 个关节点与下肢轴线识别稳定，角度、重心线与 ①~⑥ 改进标记可直接用于雪道纠偏。';

  if (isFallback || pct < 52) {
    level = 'low';
    badge = isFallback ? `轮廓辅助识别 ${pct}%` : `识别置信偏低 ${pct}%`;
    summary = '部分帧存在雪雾、旗门遮挡或人物偏小，系统已用虚红点标出估算关节；建议雪友离你 5~8 米、全身完整入镜重拍一段。';
  } else if (pct < 74 || !quality.fullBodyRatio || quality.fullBodyRatio < 0.6) {
    level = 'mid';
    badge = `基本锁定 ${pct}% · 局部略遮挡`;
    summary = '躯干、髋部与主支撑腿锁定准确，个别脚踝/雪鞋帧受雪花飞溅影响（骨骼视图中以琥珀/虚红点标出），核心评分依然具备参考价值。';
  }

  const checks = [
    {
      label: '全身与雪鞋入镜',
      ok: (quality?.fullBodyRatio ?? 0) >= 0.6,
      detail: (quality?.fullBodyRatio ?? 0) >= 0.6 ? '头盔到雪鞋清晰完整' : '部分帧人像偏小或靠近边缘'
    },
    {
      label: '33关节骨骼置信度',
      ok: pct >= 70 && !isFallback,
      detail: isFallback ? '轮廓对比估算' : `平均置信 ${pct}%`
    },
    {
      label: '完整转弯动态',
      ok: Boolean(quality?.hasClearTurnCycle),
      detail: quality?.hasClearTurnCycle ? '检出换刃→入弯→施压→出弯' : '滑行轨迹较直或仅含半弯'
    },
    {
      label: '机位视角匹配',
      ok: true,
      detail: `${getAngleLabel(quality?.resolvedAngle)} (${quality?.angleSource === 'manual' ? '手动指定' : 'AI自动识别'})`
    }
  ];

  return { level, pct, badge, summary, checks };
}

/**
 * Builds structured skeletal angle telemetry cards so skiers can directly inspect
 * major joint angles (Knees, Hip Angulation/Fold, Shin-Torso Parallel, Shoulders, A-Frame).
 */
export function buildSkeletalMetrics(rawStats, angle, level) {
  const isSide = angle === 'side';
  const [minKnee, maxKnee] = level.idealKneeDeg;

  const kneeStatus = (deg) => {
    if (deg >= minKnee - 6 && deg <= maxKnee + 6) return 'good';
    if (deg >= minKnee - 16 && deg <= maxKnee + 14) return 'warn';
    return 'bad';
  };

  if (isSide) {
    const shinTorsoDiff = rawStats.shinTorsoDiffDeg;
    const comStatus =
      rawStats.comForeAftPct >= level.idealForeAftPct[0] - 2 && rawStats.comForeAftPct <= level.idealForeAftPct[1] + 5
        ? 'good'
        : rawStats.comForeAftPct >= -9
        ? 'warn'
        : 'bad';
    return [
      {
        label: '重心前后投影',
        value: `${rawStats.comForeAftPct >= 0 ? '+' : ''}${rawStats.comForeAftPct.toFixed(1)}%`,
        target: `${level.idealForeAftPct[0]}% ~ +${level.idealForeAftPct[1]}%`,
        status: comStatus,
        note: rawStats.comForeAftPct < -5 ? '重心偏后（坐后座倾向）' : '质心稳压在雪鞋中部上方'
      },
      {
        label: '弯中主膝弯曲角',
        value: `${Math.round(rawStats.apexOutsideKneeDeg)}°`,
        target: `${minKnee}° ~ ${maxKnee}°`,
        status: kneeStatus(rawStats.apexOutsideKneeDeg),
        note:
          rawStats.apexOutsideKneeDeg > maxKnee + 6
            ? '腿偏直缺乏缓冲施压'
            : rawStats.apexOutsideKneeDeg < minKnee - 6
            ? '弯中屈膝偏深（深蹲压低）'
            : '膝关节蓄压弹性合理'
      },
      {
        label: '小腿前倾角',
        value: `${Math.round(rawStats.shinLeanDeg)}°`,
        target: '14° ~ 34°',
        status: rawStats.shinLeanDeg >= 12 && rawStats.shinLeanDeg <= 38 ? 'good' : rawStats.shinLeanDeg >= 7 ? 'warn' : 'bad',
        note: rawStats.shinLeanDeg < 12 ? '胫骨未积极顶住雪鞋鞋舌' : '踝关节前倾顶鞋舌到位'
      },
      {
        label: '髋部折叠角',
        value: `${Math.round(rawStats.hipFoldDeg)}°`,
        target: '108° ~ 146°',
        status: rawStats.hipFoldDeg >= 104 && rawStats.hipFoldDeg <= 150 ? 'good' : 'warn',
        note:
          rawStats.hipFoldDeg > 150
            ? '髋部直立未折叠'
            : rawStats.hipFoldDeg < 104
            ? '折髋偏深（注意挺胸防低头）'
            : '折叠紧凑，利前压发力'
      },
      {
        label: '小腿-躯干平行差',
        value: `${Math.round(shinTorsoDiff)}°`,
        target: `≤ ${level.maxShinTorsoDiffDeg}°`,
        status: shinTorsoDiff <= level.maxShinTorsoDiffDeg ? 'good' : shinTorsoDiff <= level.maxShinTorsoDiffDeg + 8 ? 'warn' : 'bad',
        note: shinTorsoDiff <= level.maxShinTorsoDiffDeg ? '经典小腿与脊柱平行姿' : '上身与小腿倾角未同步'
      },
      {
        label: '双手前架距离',
        value: `${rawStats.handsForwardPct >= 0 ? '+' : ''}${rawStats.handsForwardPct.toFixed(1)}%`,
        target: '≥ +6% 体前',
        status: rawStats.handsForwardPct >= 5 ? 'good' : rawStats.handsForwardPct >= 0 ? 'warn' : 'bad',
        note: rawStats.handsForwardPct < 3 ? '手位靠后易把重心拽后' : '双手前架稳住前进重心'
      }
    ];
  }

  // Front & Back skeletal angle readouts
  const [minAng, maxAng] = level.idealAngulationDeg;
  const angStatus =
    rawStats.hipAngulationDeg >= minAng && rawStats.hipAngulationDeg <= maxAng + 6
      ? 'good'
      : rawStats.hipAngulationDeg >= minAng - 5
      ? 'warn'
      : 'bad';
  const parStatus =
    rawStats.kneeAnkleRatio >= level.minParallelRatio && rawStats.shinParallelDiffDeg <= 10
      ? 'good'
      : rawStats.kneeAnkleRatio >= level.minParallelRatio - 0.1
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
      label: '外侧腿膝角 (施压)',
      value: `${Math.round(rawStats.apexOutsideKneeDeg)}°`,
      target: `${minKnee}° ~ ${maxKnee}°`,
      status: kneeStatus(rawStats.apexOutsideKneeDeg),
      note: `内侧腿 ${Math.round(rawStats.apexInsideKneeDeg)}°（内外差 ${Math.round(rawStats.legAsymmetryDeg)}°）`
    },
    {
      label: '顶胯反弓角 (C型)',
      value: `${rawStats.hipAngulationDeg >= 0 ? '+' : ''}${rawStats.hipAngulationDeg.toFixed(1)}°`,
      target: `${minAng}° ~ ${maxAng}°`,
      status: angStatus,
      note: rawStats.hipAngulationDeg < minAng - 2 ? '胯部内顶不足或整身内倒' : '髋内顶+上身外立反弓清晰'
    },
    {
      label: '双腿立刃倾角',
      value: `${Math.round(rawStats.peakLegTiltDeg)}°`,
      target: level.id === 'carving' ? '22° ~ 46°' : '12° ~ 36°',
      status: rawStats.peakLegTiltDeg >= 10 ? 'good' : 'warn',
      note: '反映弯中雪板立刃与倾倒幅度'
    },
    {
      label: '双肩水平倾角',
      value: `${rawStats.shoulderTiltDeg.toFixed(1)}°`,
      target: `≤ ${level.maxShoulderTiltDeg}°`,
      status: shStatus,
      note: rawStats.shoulderTiltDeg > level.maxShoulderTiltDeg ? '内侧肩下坠，易导致内倒' : '双肩水平稳控上下身分离'
    },
    {
      label: '膝踝平行比 (防A型)',
      value: `${rawStats.kneeAnkleRatio.toFixed(2)}`,
      target: `≥ ${level.minParallelRatio.toFixed(2)}`,
      status: parStatus,
      note: rawStats.kneeAnkleRatio < level.minParallelRatio ? '检出内八字/膝内扣倾向' : `双小腿夹角差仅 ${Math.round(rawStats.shinParallelDiffDeg)}°`
    },
    {
      label: '重心横向转移幅',
      value: `${rawStats.comLateralSpanPct.toFixed(1)}%`,
      target: '≥ 16% 身高',
      status: rawStats.comLateralSpanPct >= 15 ? 'good' : rawStats.comLateralSpanPct >= 9 ? 'warn' : 'bad',
      note: rawStats.comLateralSpanPct < 12 ? '重心过板心不充分' : '入弯换刃重心穿越果断'
    }
  ];
}

export function generateSkiCoaching({ levelId, angle, metrics, rawStats, checkpoints, quality }) {
  const level = getLevelById(levelId);
  const gradeInfo = getScoreGrade(metrics.total);

  const items = checkpoints.map((cp) => {
    const st = getCheckpointStatus(cp.score);
    return enrichCheckpointCoaching(cp, st, angle, level, rawStats);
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
        title: `这一趟 6 项核心指标全部绿标达标！可以尝试进阶节奏与更深立刃`,
        whyItMatters: `在「${level.name}」标准下，你的重心控制、腿部施压与身体反弓已经很扎实，下一步重点是在稍陡蓝道保持同样的从容节奏。`,
        cue: '「下一趟继续保持外脚 80% 稳踩，入弯提前半拍主动向前送胯！」',
        drillTitle: '连续换刃节奏挑战',
        drillDetail: '切换到「动作库与节奏」Tab 打开中弯/小弯节拍器，在蓝道上连滑 8 个匀速对称弯，把高分框架刻进肌肉记忆。'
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
      `${strongest.circle} ${strongest.label}表现相对最稳（${strongest.score}分），下一趟先把画面里标红/标黄的 ${weakest.circle} ${weakest.label} 改顺，滑行质感会立刻上一个台阶。`
    );
  }

  let verdictHeadline = '';
  if (metrics.total >= 88) {
    verdictHeadline = `${getAngleLabel(angle)}检测表现亮眼！重心、施压和立刃框架非常干净。`;
  } else if (metrics.total >= 78) {
    verdictHeadline = `整体滑行很顺，把 ${weakest.circle} ${weakest.label} 再收紧一档就能冲 88+！`;
  } else if (metrics.total >= 68) {
    verdictHeadline = `基础姿态在线，画面中标红/黄的 ${weakest.circle} ${weakest.label} 是当前最影响稳度的环节。`;
  } else {
    verdictHeadline = `已经清晰抓到动作特征，下一趟雪道只专注改好 ${weakest.circle} ${weakest.label} 这 1 件事就够了！`;
  }

  const speechScript = `滑雪综合评分 ${metrics.total} 分，评级 ${gradeInfo.grade}。${verdictHeadline} 下一趟只改这一件事：${primaryFocus.cue} ${primaryFocus.whyItMatters}`;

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

function enrichCheckpointCoaching(cp, status, angle, level, raw) {
  const base = {
    ...cp,
    statusId: status.id,
    statusLabel: status.label,
    statusSymbol: status.symbol,
    statusColor: status.color
  };

  const isSide = angle === 'side';
  const isBack = angle === 'back';

  // ① WEIGHT TRANSFER / COM SHIFT (重心转移)
  if (cp.key === 'comTransfer') {
    if (isSide) {
      const fa = raw.comForeAftPct;
      const backseat = fa < level.idealForeAftPct[0] - 1.5;
      if (status.id === 'good') {
        return {
          ...base,
          measuredText: `重心前后 ${fa >= 0 ? '+' : ''}${fa.toFixed(1)}%`,
          proRangeText: `参考 ${level.idealForeAftPct[0]}%~+${level.idealForeAftPct[1]}%`,
          shortSummary: `侧面质心垂线稳稳落在雪鞋中前部（${fa >= 0 ? '+' : ''}${fa.toFixed(1)}%），没有初中级常见的“坐后座”问题，板头抓雪响应快。`,
          praiseText: '前后重心居中靠前，小腿稳贴鞋舌，控板非常主动。',
          focusHeadline: '继续保持居中前压重心',
          whyItMatters: '前后重心压住板头，雪板才会听话入弯不漂移。',
          cue: '「小腿胫骨持续轻顶鞋舌，感觉整个人跟着雪板往前走」',
          drillTitle: '绿道扶膝前压滑行 × 2趟',
          drillDetail: '在缓坡滑行时双手轻扶膝盖上方，保持小腿轻靠鞋舌不脱开，强化居中前压的站姿记忆。'
        };
      }
      return {
        ...base,
        measuredText: backseat ? `坐后座 ${fa.toFixed(1)}%` : `前扑过多 +${fa.toFixed(1)}%`,
        proRangeText: `参考 ${level.idealForeAftPct[0]}%~+${level.idealForeAftPct[1]}%`,
        shortSummary: backseat
          ? `侧面重心垂线明显落在脚踝后方（${fa.toFixed(1)}%），属于初中级最典型的“坐后座 (Backseat)”，板头轻飘、转弯困难且大腿极易酸爆。`
          : `重心过度压向板头（+${fa.toFixed(1)}%），入弯容易卡雪或刹不住前栽，需要稍微收回上身立稳核心。`,
        praiseText: '前后站位大致居中，微调踝关节前倾就会稳很多。',
        focusHeadline: backseat ? `改掉坐后座：把重心前移压回鞋舌（偏后 ${Math.abs(fa).toFixed(1)}%）` : '微收前倾幅度，把重心拉回脚掌中心',
        whyItMatters: backseat
          ? '屁股往后坐时，板头失去压力根本切不进雪里，越怕速度越往后躲，反而越刹不住车！'
          : '上身趴得太靠前会让脚跟发轻、过雪包时容易前翻。',
        cue: backseat
          ? '「小腿胫骨全程轻顶雪鞋鞋舌，想象兜里揣着两颗鸡蛋别往后坐碎！」'
          : '「脚掌均匀踩实雪鞋底，胸口自然打开看前方 10 米」',
        drillTitle: backseat ? '绿道扶膝压鞋舌练 × 2趟' : '平坡弹跳找脚心练 × 10次',
        drillDetail: backseat
          ? '选一条缓坡，双手轻搭膝盖前方滑行，体会脚踝前折、胫骨稳顶鞋舌的发力感，每弯换刃时主动把屁股往前上方送过雪鞋。'
          : '在平缓雪道做轻小跳落地，感受落地瞬间前掌与脚跟同时均匀承重的“黄金居中位”。'
      };
    }

    // Front or Back view: Lateral COM transfer across skis
    const span = raw.comLateralSpanPct;
    const smooth = raw.transitionSmoothness;
    if (status.id === 'good') {
      return {
        ...base,
        measuredText: `重心横移 ${span.toFixed(1)}%`,
        proRangeText: '参考 ≥ 16% 身高幅',
        shortSummary: isBack
          ? `背面轨迹清晰显示入弯换刃时重心果断跨越双板中线（横移幅 ${span.toFixed(1)}%），换刃干脆不拖泥带水。`
          : `正面检出清晰的左右重心转移弧线（横移幅 ${span.toFixed(1)}%），入弯敢把重心倒向新弯内侧。`,
        praiseText: '换刃时重心过板心非常果断，转弯流畅度很棒。',
        focusHeadline: '保持换刃重心流畅穿越',
        whyItMatters: '重心先于雪板跨越滚落线，才能滑出丝滑连贯的 S 弯。',
        cue: '「出弯释放旧板，把肚脐主动送进下一个弯心！」',
        drillTitle: '滚落线引申换重心练',
        drillDetail: '在宽蓝道做大半径连续弯，感受每次出弯重心顺着斜坡向前内侧落进新弯。'
      };
    }
    return {
      ...base,
      measuredText: `横移偏浅 ${span.toFixed(1)}%`,
      proRangeText: '参考 ≥ 16% 身高幅',
      shortSummary: `换刃与入弯期间重心左右移动幅度偏小（仅 ${span.toFixed(1)}%，流畅度 ${smooth}分），存在“只靠脚拧转、重心没真正倒过去”的犹豫倾向。`,
      praiseText: '换刃方向明确，胆子放大一点把重心提前送进去就丝滑了。',
      focusHeadline: `果断完成重心转移（当前横移仅 ${span.toFixed(1)}%）`,
      whyItMatters: '重心留在旧雪板上不愿倒向新弯，会导致入弯迟钝、板尾硬搓雪面减速，很难从犁式进阶到真正平行。',
      cue: '「换刃别只扭脚腕！先把胯和肚脐向前内侧送过去，板子自然就拐过来了」',
      drillTitle: '绿道“走步换重心”练 × 2趟',
      drillDetail: '中低速转弯前，主动把新外侧脚轻轻踏实并微抬旧外侧脚跟 1 秒，强迫 100% 体重真正完成左右转移。'
    };
  }

  // ② LEG PRESSURE & FLEXION (腿部施压)
  if (cp.key === 'legPressure') {
    const outKnee = raw.apexOutsideKneeDeg;
    const inKnee = raw.apexInsideKneeDeg;
    const asym = raw.legAsymmetryDeg; // positive = outside leg straighter/loaded, inside leg more flexed
    const flexRange = raw.verticalPumpPct;
    const [minK, maxK] = level.idealKneeDeg;

    if (status.id === 'good') {
      return {
        ...base,
        measuredText: isSide ? `膝角 ${Math.round(outKnee)}° · 行程 ${flexRange.toFixed(0)}%` : `外膝 ${Math.round(outKnee)}° / 内膝 ${Math.round(inKnee)}°`,
        proRangeText: `参考外膝 ${minK}°~${maxK}°`,
        shortSummary: isSide
          ? `弯中膝关节屈伸弹性到位（${Math.round(outKnee)}°），从引申到弯中下压有清晰的渐进蓄压行程（${flexRange.toFixed(0)}%），能稳稳吃住雪面反弹。`
          : `弯中施压分配非常地道！外侧腿（${Math.round(outKnee)}°）稳稳撑住承重，内侧腿（${Math.round(inKnee)}°）主动屈膝让出空间，雪板咬雪很牢。`,
        praiseText: isSide ? '腿部屈伸吸收与下压节奏非常扎实。' : '外侧腿主导施压、内腿收放自如，抓雪感很稳。',
        focusHeadline: '巩固外侧腿渐进施压',
        whyItMatters: '弯中稳压外侧板是抗住离心力、避免侧滑的核心动力源。',
        cue: '「过滚落线稳稳踩实外侧脚掌，像把雪板压进雪里画铁轨！」',
        drillTitle: '单腿外脚轻抬内板尾练',
        drillDetail: '在宽缓蓝道弯中试着将内侧雪板板尾轻离雪面 3~5 厘米，感受外侧腿独立承压的扎实感。'
      };
    }

    const tooStiff = outKnee > maxK + 6;
    const insideWeighted = !isSide && asym < 2;
    return {
      ...base,
      measuredText: tooStiff
        ? `腿部偏直 ${Math.round(outKnee)}°`
        : insideWeighted
        ? `外脚施压不足 (差 ${Math.round(asym)}°)`
        : `屈伸过深 ${Math.round(outKnee)}°`,
      proRangeText: `参考外膝 ${minK}°~${maxK}°`,
      shortSummary: tooStiff
        ? `弯中支撑腿膝角偏直（${Math.round(outKnee)}°），整条腿像踩高跷一样僵硬，过雪包没缓冲也踩不弯雪板。`
        : insideWeighted
        ? `弯中内侧腿与外侧腿屈伸差不明显（外 ${Math.round(outKnee)}° vs 内 ${Math.round(inKnee)}°），疑似重心仍分给内侧板过多，外脚没踩死。`
        : `弯中蹲得偏低过深（${Math.round(outKnee)}°）或屈伸变化太少，大腿发力效率偏低且出弯容易卡顿。`,
      praiseText: '下盘有一定支撑力，微调外腿渐进下压就会抓雪很多。',
      focusHeadline: tooStiff
        ? `加深踝膝弯曲施压（当前膝角 ${Math.round(outKnee)}° 偏直）`
        : insideWeighted
        ? '把 80% 压力果断踩实到外侧腿上！'
        : `控制蹲姿弹性，别过度深蹲坐死（当前 ${Math.round(outKnee)}°）`,
      whyItMatters: tooStiff
        ? '腿伸太直就失去了避震器和施压杠杆，一遇硬雪或雪包雪板就会弹跳打滑。'
        : '双板转弯靠的是外侧雪板承重弯曲走弧线；如果体重还留在内侧脚，板尾就会一路横搓刹车。',
      cue: insideWeighted
        ? '「转左弯死踩右脚，转右弯死踩左脚！内脚轻到随时能抬起」'
        : '「入弯微微站高卸压，弯中逐渐屈膝把外侧板踩弯压实！」',
      drillTitle: insideWeighted ? '单脚外板鹤立练 (Javelin) × 2趟' : '“引申-下压”节奏踩弹簧练 × 2趟',
      drillDetail: insideWeighted
        ? '找一条缓绿道，每次转弯进入后半弯时故意把内侧雪板板头或板尾轻抬离雪 5 厘米滑 2 秒，立刻打通“纯外脚施压”的体感！'
        : '滑行时默念“起（换刃伸展）— 压（弯中屈膝踩实）”，让双腿像弹簧一样随着转弯节奏有收有放。'
    };
  }

  // ③ HIP ANGULATION (顶胯反弓)
  if (cp.key === 'hipAngulation') {
    if (isSide) {
      const hf = raw.hipFoldDeg;
      if (status.id === 'good') {
        return {
          ...base,
          measuredText: `折髋 ${Math.round(hf)}°`,
          proRangeText: '参考 108°~146°',
          shortSummary: `侧面髋关节折叠角度合理（${Math.round(hf)}°），配合踝膝形成紧凑“三关节前屈”运动站姿，既有前压力又稳住核心。`,
          praiseText: '髋部折叠与前送幅度协调，站姿干练有运动感。',
          focusHeadline: '保持紧凑折髋站姿',
          whyItMatters: '踝、膝、髋三关节协同折叠，是高速抗颠簸与快速换刃的基础。',
          cue: '「收腹微折髋，屁股不下坠，换刃主动往前送胯！」',
          drillTitle: '三关节同步屈伸热身',
          drillDetail: '原地穿雪鞋做 10 次脚踝+膝盖+髋部同步微曲前压，感受重心始终压在前脚掌。'
        };
      }
      const tooStraight = hf > 148;
      return {
        ...base,
        measuredText: tooStraight ? `髋偏直 ${Math.round(hf)}°` : `折腰过深 ${Math.round(hf)}°`,
        proRangeText: '参考 108°~146°',
        shortSummary: tooStraight
          ? `侧面看髋关节打开偏直（${Math.round(hf)}°），身体像直立棍子，既难向下施压也容易被离心力甩向后方。`
          : `上身弯腰折髋偏深（${Math.round(hf)}°），像“鞠躬式”滑雪，容易造成撅屁股、核心卸力与视线偏低。`,
        praiseText: '侧面轮廓清晰，把腰背和膝踝比例调匀马上帅很多。',
        focusHeadline: tooStraight ? '微折髋入姿态，别直挺挺滑行' : '改掉“弯腰撅屁股”，挺胸用膝踝降重心',
        whyItMatters: '只靠弯腰而不靠屈踝屈膝降重心，会让臀部往后跑进后座，立刃发力根本传不到脚下。',
        cue: tooStraight ? '「微微屈膝收腹折髋，像随时准备抢断的篮球防守姿势！」' : '「挺起胸口看前方，靠弯脚踝和膝盖降重心，别弯腰撅屁股！」',
        drillTitle: '篮球防守姿态滑行 × 2趟',
        drillDetail: '在绿道全程保持“胸口微挺、脚踝顶鞋舌、屁股微收不后撅”的运动站姿，让雪友侧面再拍一段对比。'
      };
    }

    // Front or Back: True Lateral Hip Angulation (顶胯反弓)
    const ang = raw.hipAngulationDeg;
    const [minA, maxA] = level.idealAngulationDeg;
    if (status.id === 'good') {
      return {
        ...base,
        measuredText: `反弓角 +${ang.toFixed(1)}°`,
        proRangeText: `参考 +${minA}°~+${maxA}°`,
        shortSummary: `弯中清晰呈现出“胯往弯内顶、上身向外立”的经典 C 型反弓（实测 +${ang.toFixed(1)}°）！既有立刃角度又能稳压外侧板，防侧滑能力很强。`,
        praiseText: `顶胯反弓角达 +${ang.toFixed(1)}°，既有立刃倾角又没内倒，动作很漂亮！`,
        focusHeadline: '稳固顶胯反弓 C 型骨架',
        whyItMatters: '顶胯反弓让你在立起大刃角的同时，把体重依然垂直压在外侧雪板上不打滑。',
        cue: '「胯向山坡内顶进去，外侧腰腹拉紧、外肩压住！」',
        drillTitle: '摸外膝顶胯滑行',
        drillDetail: '巩固右转左手轻触左膝外侧、左转右手轻触右膝外侧的反弓记忆。'
      };
    }

    const banking = ang < 4 && raw.peakLegTiltDeg > 11;
    return {
      ...base,
      measuredText: banking ? `整身内倒 (${ang.toFixed(1)}°)` : `顶胯不足 +${ang.toFixed(1)}°`,
      proRangeText: `参考 +${minA}°~+${maxA}°`,
      shortSummary: banking
        ? `弯中双腿倾斜 ${Math.round(raw.peakLegTiltDeg)}°，但髋部反弓角仅 ${ang.toFixed(1)}°——属于初中级最高频的“整个人内倒 (Banking)”：肩膀和胯一起往坡里倒，外板抓不住雪极易侧滑！`
        : `弯中髋部向弯内主动顶出幅度偏浅（反弓角 ${ang.toFixed(1)}°，参考 ${minA}°~${maxA}°），雪板立刃角度不够深，转弯偏飘。`,
      praiseText: '已经敢于向弯内倾倒，把上身稍微“掰回山下”就能秒出帅气反弓！',
      focusHeadline: banking ? `改掉整身内倒！弯中主动顶胯立上身（反弓仅 ${ang.toFixed(1)}°）` : `加强弯中顶胯反弓（当前 ${ang.toFixed(1)}°）`,
      whyItMatters: '整个人像木板一样往里倒时，重心会掉到内侧雪板上，外侧雪板瞬间失压打滑，坡一陡就会侧滑摔屁股墩。',
      cue: '「胯往弯心里顶进去，同时外侧肩膀往下压、上身向山下立回来，身体折出 C 字！」',
      drillTitle: '摸外膝顶胯滑行 (Outside Hand to Knee) × 2趟',
      drillDetail: '中低速转弯时，转左弯让右手去摸右膝外侧，转右弯让左手去摸左膝外侧——这个动作会自动强迫你顶出髋部、压住外肩、立直上身，一趟见效！'
    };
  }

  // ④ UPPER-LOWER SEPARATION & POSTURE (上下身分离 / 防内倒甩肩)
  if (cp.key === 'separation') {
    if (isSide) {
      const diff = raw.shinTorsoDiffDeg;
      if (status.id === 'good') {
        return {
          ...base,
          measuredText: `小腿-躯干差 ${Math.round(diff)}°`,
          proRangeText: `参考 ≤ ${level.maxShinTorsoDiffDeg}°`,
          shortSummary: `小腿前倾角（${Math.round(raw.shinLeanDeg)}°）与躯干前倾角（${Math.round(raw.torsoForwardDeg)}°）几乎保持平行（仅差 ${Math.round(diff)}°），是最省力高效的侧面教科书框架。`,
          praiseText: '小腿与脊柱倾角高度平行，姿态干净协调。',
          focusHeadline: '保持小腿与躯干平行姿',
          whyItMatters: '小腿和上身保持平行，能保证重心稳在雪板甜点区不乱晃。',
          cue: '「小腿往前顶多少，上身就自然跟多少，绝不单独弯腰或后仰」',
          drillTitle: '镜面/侧面三关节同步练',
          drillDetail: '滑行中留意自己影子或侧面视频，保持小腿线与后背线始终近似平行。'
        };
      }
      const leaningOver = raw.torsoForwardDeg > raw.shinLeanDeg + 8;
      return {
        ...base,
        measuredText: leaningOver ? `上身过趴 (差 ${Math.round(diff)}°)` : `上身后仰 (差 ${Math.round(diff)}°)`,
        proRangeText: `参考 ≤ ${level.maxShinTorsoDiffDeg}°`,
        shortSummary: leaningOver
          ? `躯干前趴角度（${Math.round(raw.torsoForwardDeg)}°）远大于小腿前倾（${Math.round(raw.shinLeanDeg)}°），属于“弯腰不弯踝”，力量压不到鞋舌上。`
          : `躯干比小腿明显直立/后仰（差 ${Math.round(diff)}°），遇到加速段极易被惯性甩进后座。`,
        praiseText: '上下半身协调基础不错，同步一下小腿与脊柱角度即可。',
        focusHeadline: leaningOver ? '挺起上身，让脚踝多前折（别只靠弯腰）' : '上身顺着斜坡微微前跟，别后仰抗拒坡度',
        whyItMatters: '小腿和脊柱角度一旦脱节，不是弯腰撅屁股就是后仰坐后座，都会让发力链断掉。',
        cue: leaningOver ? '「别低头弯腰！抬头看前方 10 米，用小腿去顶鞋舌！」' : '「顺着山坡倾角微微前探胸口，敢把身体交到雪板前方！」',
        drillTitle: '斜坡平行站姿定格练 × 2趟',
        drillDetail: '在斜坡上站定先找到“后背与小腿平行”的感觉，滑行中用核心轻轻锁住这个夹角完成 6 个弯。'
      };
    }

    // Front or Back: Shoulder leveling & anti-counter-rotation
    const shTilt = raw.shoulderTiltDeg;
    const torsoSway = raw.upperSwayDeg;
    if (status.id === 'good') {
      return {
        ...base,
        measuredText: `肩倾 ${shTilt.toFixed(1)}°`,
        proRangeText: `参考 ≤ ${level.maxShoulderTiltDeg}°`,
        shortSummary: isBack
          ? `从背面看双肩线稳定水平（仅倾 ${shTilt.toFixed(1)}°），下肢左右摆动换刃时上半身安静朝向山下，完全没有新手常见的“甩肩膀硬拧”。`
          : `正面看弯中双肩基本水平（倾角 ${shTilt.toFixed(1)}°），上身稳稳面向滚落线，上下身分离度很赞！`,
        praiseText: `双肩水平控在 ${shTilt.toFixed(1)}° 内，上下身分离干净不甩肩。`,
        focusHeadline: '保持安静上身与水平双肩',
        whyItMatters: '上身越安静朝山下，下肢换刃就越快、越不容易被甩飞。',
        cue: '「雪服拉链永远对着山底，只让腰以下像雨刮器左右摆！」',
        drillTitle: '端雪杖方向盘面向山下练',
        drillDetail: '双手平举双杖对着山底水平线滑行，巩固上下身分离的肌肉记忆。'
      };
    }
    return {
      ...base,
      measuredText: `肩倾偏大 ${shTilt.toFixed(1)}°`,
      proRangeText: `参考 ≤ ${level.maxShoulderTiltDeg}°`,
      shortSummary: `弯中双肩倾斜达 ${shTilt.toFixed(1)}°（参考 ≤ ${level.maxShoulderTiltDeg}°），内侧肩明显下坠或跟随转弯大幅甩动，带动上身倾倒破坏了外脚抓雪。`,
      praiseText: '转弯节奏流畅，把内侧肩膀托起来稳住上半身会更利落。',
      focusHeadline: `稳住水平双肩，改掉内侧肩下坠/甩肩（当前 ${shTilt.toFixed(1)}°）`,
      whyItMatters: '内侧肩一掉下去，整个上半身重量就会倒向山坡里，不仅抢走外脚压力，还会导致出弯拧麻花失衡。',
      cue: '「双手平端一根隐形长棍，滑左滑右都让长棍始终平行于山底水平线！」',
      drillTitle: '双手平举雪杖当方向盘 × 2趟',
      drillDetail: '把两根雪杖横着双手平端在胸前，强迫雪杖全程平行于地平线且正对山下，只靠双腿旋转和顶胯完成转弯——2 趟彻底治好甩肩和掉内肩！'
    };
  }

  // ⑤ PARALLEL LEGS / ANTI A-FRAME & STANCE (双腿平行 / 防内八字)
  if (cp.key === 'parallelStance') {
    if (isSide) {
      const split = raw.sideFootSplitPct;
      if (status.id === 'good') {
        return {
          ...base,
          measuredText: `双脚同步度良好`,
          proRangeText: '参考前后错位适中',
          shortSummary: `侧面看双膝与双脚高度和前后间距协调（错位 ${split.toFixed(1)}%），没有明显拖脚或前后劈叉失衡。`,
          praiseText: '双腿同步紧凑，前后位置保持得非常稳健。',
          focusHeadline: '保持紧凑同步的双脚站姿',
          whyItMatters: '双脚紧凑同步，换刃瞬间才不会出现“一前一后剪刀脚”。',
          cue: '「内侧雪板微微领先半个鞋头即可，双膝始终同步屈伸！」',
          drillTitle: '同步小跳换刃练',
          drillDetail: '缓坡感受双脚同时轻推雪面完成换刃，防止单脚拖在后面。'
        };
      }
      return {
        ...base,
        measuredText: `前后错脚偏大 ${split.toFixed(1)}%`,
        proRangeText: '参考 ≤ 18% 身高',
        shortSummary: `侧面检出两脚前后拉得较开（错位 ${split.toFixed(1)}%），内侧脚或后脚明显拖拉，容易在弯中引发剪刀脚或外脚踩不实。`,
        praiseText: '行进姿态稳定，把拖在后面的那只脚稍微收回来一点就更利落。',
        focusHeadline: '收紧前后脚错位，避免拖脚剪刀步',
        whyItMatters: '一只脚拉在后面太远会把骨盆拧偏，导致外侧腿使不上劲、换刃卡顿。',
        cue: '「时刻感觉两只雪鞋鞋跟差不多齐平，内脚只自然领先半只鞋长！」',
        drillTitle: '双脚并排小半径滑行 × 2趟',
        drillDetail: '在缓绿道有意识把两只脚前后对齐收紧，体会双腿同步滚动立刃的轻快感。'
      };
    }

    // Front or Back: Anti A-Frame & Parallel Shins
    const ratio = raw.kneeAnkleRatio;
    const shinDiff = raw.shinParallelDiffDeg;
    const isAFrame = ratio < level.minParallelRatio;
    const isWide = raw.ankleWidthPct > 28;

    if (status.id === 'good') {
      return {
        ...base,
        measuredText: `膝踝比 ${ratio.toFixed(2)} · 夹角差 ${Math.round(shinDiff)}°`,
        proRangeText: `参考 ≥ ${level.minParallelRatio.toFixed(2)}`,
        shortSummary: `弯中双小腿几乎完全平行（夹角差仅 ${Math.round(shinDiff)}°，膝踝比 ${ratio.toFixed(2)}），没有初学者常见的内八字/X型膝（A-Frame），双板同步立刃非常帅！`,
        praiseText: '双小腿像铁轨一样平行同步，完全没有内八字磕膝盖。',
        focusHeadline: '继续保持铁轨般平行的双小腿',
        whyItMatters: '双小腿平行立刃代表内外双板刃角一致，走刃最顺滑不打架。',
        cue: '「内侧膝盖主动往弯心里推，双小腿全程保持平行铁轨！」',
        drillTitle: '小脚趾滚刃平行练',
        drillDetail: '入弯时特别留意内侧脚的小脚趾一侧主动压向雪面，让内板和外板同步立刃。'
      };
    }

    return {
      ...base,
      measuredText: isAFrame ? `内八字倾向 (比 ${ratio.toFixed(2)})` : isWide ? `站距偏宽 (${Math.round(raw.ankleWidthPct)}%)` : `双腿不同步 (差 ${Math.round(shinDiff)}°)`,
      proRangeText: `参考比 ≥ ${level.minParallelRatio.toFixed(2)}`,
      shortSummary: isAFrame
        ? `弯中双膝间距明显窄于双踝间距（膝踝比 ${ratio.toFixed(2)}），检出初中级极常见的“内八字 / X型膝 (A-Frame)”——内侧膝盖向里塌陷，内侧板平着滑没立起刃！`
        : `双小腿倾斜角不够同步（左右夹角差 ${Math.round(shinDiff)}°）或双脚站得偏宽，影响双板同时切雪走刃。`,
      praiseText: '外腿立刃意识不错，把内侧膝盖主动往弯心方向送出去就立刻变平行！',
      focusHeadline: isAFrame
        ? `消除内八字/X型膝（膝踝比 ${ratio.toFixed(2)}，内膝往里扣了）`
        : `让双小腿同步平行立刃（当前夹角差 ${Math.round(shinDiff)}°）`,
      whyItMatters: isAFrame
        ? '内膝一往外腿磕，内侧雪板就立不起外刃甚至卡住外侧板，让你在平缓雪道上都很难把板子并平行。'
        : '两只脚站太宽或小腿倾角不一致，会让双板走两条不同弧线，互相别着劲减速。',
      cue: '「入弯把内侧膝盖主动往弯心方向推，用内脚小脚趾一侧压雪，双膝中间永远留一拳宽！」',
      drillTitle: '双膝留一拳 + 内脚小脚趾滚刃练 × 2趟',
      drillDetail: '绿道/蓝道中速滑行，想象两膝间夹着一个排球不挤扁，每次入弯故意让内侧脚的小脚趾往下压、带动内膝倒进弯心，瞬间告别 A-Frame！'
    };
  }

  // ⑥ HANDS READY POSITION & HEAD/CORE STABILITY (手位与稳定)
  const handsOk = isSide ? raw.handsForwardPct >= 5 : raw.handsFrameScore >= 76;
  const headStable = raw.headStabilityScore >= 76;
  if (status.id === 'good') {
    return {
      ...base,
      measuredText: isSide ? `前架 +${raw.handsForwardPct.toFixed(1)}% · 稳态 ${raw.headStabilityScore}分` : `手位 ${raw.handsFrameScore}分 · 稳态 ${raw.headStabilityScore}分`,
      proRangeText: '双手前架 · 视线稳看前方',
      shortSummary: `双手稳稳端在体前平衡框内，核心与头部起伏平稳（${raw.headStabilityScore}分），给足了前方重心引导和换刃节奏感。`,
      praiseText: '双手前架利落、头部安静不晃，整体滑行气质很稳。',
      focusHeadline: '保持双手前架与稳定视线',
      whyItMatters: '手放在前面，重心就天然跟着往前走，不会无意识坐后座。',
      cue: '「余光始终能看见两只手套，眼睛盯着前面 10 米雪道！」',
      drillTitle: '无杖端盘子前架滑行',
      drillDetail: '偶尔不拿雪杖滑 1 趟，双手端在身前，强化独立靠下肢平衡的能力。'
    };
  }

  return {
    ...base,
    measuredText: !handsOk ? (isSide ? `手位偏后 (${raw.handsForwardPct.toFixed(1)}%)` : `手位下垂/甩臂 (${raw.handsFrameScore}分)`) : `上下起伏偏大 (${raw.headStabilityScore}分)`,
    proRangeText: '手端体前腰胸间 · 视线平稳',
    shortSummary: !handsOk
      ? `检测到双手下垂在体侧偏后或转弯时向外乱甩，容易顺带把上半身重心往后拽、破坏换刃点杖节奏。`
      : `滑行过程中头部和躯干起伏晃动偏大（稳态 ${raw.headStabilityScore}分），可能是过度低头盯雪板或靠猛站起换刃。`,
    praiseText: '主干动作清晰，把手抬回身前视野里立刻就会稳一圈。',
    focusHeadline: !handsOk ? '把双手稳稳端回身体前方（别垂手或往后甩）' : '抬头看前方 10 米，减少躯干大幅乱晃',
    whyItMatters: !handsOk
      ? '“手往哪掉，重心就往哪跑”——只要有一只手掉到屁股后面，你的体重瞬间就会被拽进后座！'
      : '一直低头盯板头会让你提前恐慌僵硬，也看不清前方坡度变化。',
    cue: !handsOk ? '「双手像端着一杯热拿铁稳在体前，转弯全程余光都能看见两只手套！」' : '「下巴微抬看前方 10 米雪道，让双腿在稳定的头部下面吸收颠簸！」',
    drillTitle: '端托盘前架滑行 × 2趟',
    drillDetail: '把双手自然抬到肚脐到胸口之间、比肩略宽，想象正稳稳端着一盘满杯热咖啡滑下雪道，手肘微曲不向后掉，2 趟就会发现重心瞬间稳得多！'
  };
}
