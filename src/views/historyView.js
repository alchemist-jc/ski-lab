import { TURN_PHASES, getAngleShort, getLevelById, getStanceById } from '../core/skiConstants.js';
import { ICONS, escapeHtml, formatDateTime, formatShortDate } from '../components/icons.js';
import { mountReportView } from '../components/reportView.js';
import { openShareModal } from '../components/shareModal.js';

export function renderHistoryView(container, ctx) {
  const { state, onSaveRun, onDeleteRun, onNavigate, showToast } = ctx;

  let angleFilter = 'all'; // 'all' | 'side' | 'front' | 'back'
  let comparePhase = 'T3';
  let activeRecordId = null;
  let cleanupDetail = null;

  const renderDetail = (rec) => {
    if (cleanupDetail) {
      cleanupDetail();
      cleanupDetail = null;
    }
    cleanupDetail = mountReportView(container, {
      record: rec,
      videoPlaybackUrl: null,
      fromHistory: true,
      onUpdateRecord: async (updated) => {
        await onSaveRun(updated);
      },
      onDelete: async (id) => {
        await onDeleteRun(id);
        activeRecordId = null;
        showToast('已删除这条滑行记录');
        renderList();
      },
      onBack: () => {
        activeRecordId = null;
        renderList();
      },
      showToast
    });
  };

  const renderList = () => {
    if (cleanupDetail) {
      cleanupDetail();
      cleanupDetail = null;
    }

    const allRuns = state.runs || [];
    const filtered = angleFilter === 'all' ? allRuns : allRuns.filter((r) => r.angle === angleFilter);

    const latestRun = filtered[0] || null;
    const earlierRun = filtered.length >= 2 ? filtered[filtered.length - 1] : null;
    const deltaScore = latestRun && earlierRun ? (latestRun.metrics?.total || 0) - (earlierRun.metrics?.total || 0) : null;

    const getPhaseImg = (rec, phaseId) => {
      if (!rec) return '';
      if (phaseId === 'T3' && rec.heroApexUrl) return rec.heroApexUrl;
      if (phaseId === 'T2' && rec.heroEntryUrl) return rec.heroEntryUrl;
      return rec.keyframes?.find((k) => k.id === phaseId)?.thumb || rec.heroApexUrl || '';
    };

    container.innerHTML = `
      <div class="stack-lg" id="history-root">
        <div class="row-between" style="flex-wrap:wrap;gap:10px;">
          <div>
            <h1 class="section-heading">单板历史分析与同帧对比</h1>
            <p class="section-sub">无需打卡、随时回看与对比你的滑行动作，一键再生成追焦分享海报</p>
          </div>
          <div class="segmented" id="hist-angle-filter">
            <button type="button" data-af="all" class="${angleFilter === 'all' ? 'active' : ''}">全部 (${allRuns.length})</button>
            <button type="button" data-af="side" class="${angleFilter === 'side' ? 'active' : ''}">侧面</button>
            <button type="button" data-af="front" class="${angleFilter === 'front' ? 'active' : ''}">正面</button>
            <button type="button" data-af="back" class="${angleFilter === 'back' ? 'active' : ''}">背面</button>
          </div>
        </div>

        ${
          allRuns.length === 0
            ? `
          <div class="card analyzing-card stack-md">
            <div style="font-size:38px;">🏂</div>
            <div class="stack-xs">
              <strong style="font-size:18px;">还没有保存的单板分析</strong>
              <p class="section-sub">去「测滑行」拍一段视频、从相册导入，或点内置三视角单板示范视频，分析完会自动保存在手机本地方便对比和分享。</p>
            </div>
            <div>
              <button type="button" class="btn btn-signal" id="btn-go-capture">去测第一趟滑行</button>
            </div>
          </div>`
            : `
          ${
            latestRun && earlierRun
              ? `
            <section class="card stack-md" id="compare-section">
              <div class="row-between" style="flex-wrap:wrap;gap:8px;">
                <div>
                  <h2 class="section-heading" style="font-size:17px;">同帧前后对比</h2>
                  <p class="section-sub">
                    最早 vs 最新同关键帧一眼看变化
                    ${
                      deltaScore !== null
                        ? ` · <strong style="color:${deltaScore >= 0 ? 'var(--good)' : 'var(--warn)'};">${deltaScore >= 0 ? `+${deltaScore}` : deltaScore} 分</strong>`
                        : ''
                    }
                  </p>
                </div>
                <div class="row-wrap">
                  <div class="segmented" id="compare-phase-seg">
                    ${TURN_PHASES.map(
                      (ph) => `<button type="button" data-cph="${ph.id}" class="${ph.id === comparePhase ? 'active' : ''}">${ph.code}</button>`
                    ).join('')}
                  </div>
                  <button type="button" class="btn btn-signal btn-sm" id="btn-share-compare">
                    <span style="width:14px;height:14px;display:inline-flex;">${ICONS.share}</span>
                    分享对比图
                  </button>
                </div>
              </div>

              <div class="compare-grid">
                <div class="compare-box">
                  <div class="compare-img-wrap">
                    <img src="${getPhaseImg(earlierRun, comparePhase)}" alt="早期滑行" />
                    <span class="phase-code-tag">早期 · ${formatShortDate(earlierRun.createdAt)}</span>
                  </div>
                  <div class="compare-meta row-between">
                    <strong class="tabular" style="font-size:18px;">${earlierRun.metrics?.total || 0} 分</strong>
                    <span class="pill pill-muted">${getAngleShort(earlierRun.angle)} · ${getLevelById(earlierRun.level).name}</span>
                  </div>
                </div>

                <div class="compare-box">
                  <div class="compare-img-wrap">
                    <img src="${getPhaseImg(latestRun, comparePhase)}" alt="最新滑行" />
                    <span class="phase-code-tag" style="background:var(--signal);">最新 · ${formatShortDate(latestRun.createdAt)}</span>
                  </div>
                  <div class="compare-meta row-between">
                    <strong class="tabular" style="font-size:18px;color:var(--glacier);">${latestRun.metrics?.total || 0} 分</strong>
                    <span class="pill pill-alpine">${getAngleShort(latestRun.angle)} · ${getLevelById(latestRun.level).name}</span>
                  </div>
                </div>
              </div>
            </section>`
              : ''
          }

          <section class="stack-sm">
            <h2 class="section-heading" style="font-size:17px;">已保存分析（共 ${filtered.length} 条）</h2>
            ${
              filtered.length === 0
                ? `<div class="card" style="text-align:center;color:var(--ink-muted);padding:26px;">当前视角下暂无记录，切回「全部」或拍一段该视角的视频吧！</div>`
                : `
              <div class="history-grid">
                ${filtered
                  .map((r) => {
                    const worst = [...(r.coaching?.checkpoints || [])].sort((a, b) => a.score - b.score)[0];
                    return `
                    <button type="button" class="history-card" data-run-id="${escapeHtml(r.id)}">
                      <div class="history-thumb">
                        <img src="${r.heroApexUrl || r.keyframes?.[2]?.thumb || ''}" alt="滑行缩略图" loading="lazy" />
                        <span class="history-score-pill tabular">${r.metrics?.total || 0}分</span>
                      </div>
                      <div style="flex:1;min-width:0;display:flex;flex-direction:column;justify-content:space-between;gap:5px;">
                        <div class="row-between" style="gap:6px;">
                          <div class="row-wrap" style="gap:5px;">
                            <span class="pill pill-alpine" style="padding:2px 8px;font-size:11px;">${getAngleShort(r.angle)}拍</span>
                            <span class="pill pill-muted" style="padding:2px 8px;font-size:11px;">${escapeHtml(getLevelById(r.level).name)}</span>
                            <span class="pill pill-muted" style="padding:2px 7px;font-size:10.5px;">${escapeHtml(getStanceById(r.stance).shortName)}</span>
                            ${r.runFeel ? `<span class="pill pill-signal" style="padding:2px 7px;font-size:10.5px;">${escapeHtml(r.runFeel)}</span>` : ''}
                          </div>
                          <span style="font-size:11px;color:var(--ink-muted);" class="tabular">${formatDateTime(r.createdAt)}</span>
                        </div>
                        <div style="font-size:13px;font-weight:700;color:var(--ink-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                          ${escapeHtml(r.coaching?.verdictHeadline || '查看完整单板追焦报告')}
                        </div>
                        <div style="font-size:11.5px;color:var(--ink-muted);">
                          ${
                            worst
                              ? `重点关注：${worst.circle} ${worst.label} (${worst.score}分)`
                              : '点击回看关键帧与分享战报'
                          }
                        </div>
                      </div>
                    </button>
                  `;
                  })
                  .join('')}
              </div>`
            }
          </section>`
        }
      </div>
    `;

    container.querySelector('#btn-go-capture')?.addEventListener('click', () => onNavigate?.('capture'));

    container.querySelectorAll('#hist-angle-filter button').forEach((btn) => {
      btn.addEventListener('click', () => {
        angleFilter = btn.dataset.af;
        renderList();
      });
    });

    container.querySelectorAll('#compare-phase-seg button').forEach((btn) => {
      btn.addEventListener('click', () => {
        comparePhase = btn.dataset.cph;
        renderList();
      });
    });

    container.querySelector('#btn-share-compare')?.addEventListener('click', () => {
      if (latestRun) {
        openShareModal({ record: latestRun, compareRecord: earlierRun, showToast });
      }
    });

    container.querySelectorAll('[data-run-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rec = allRuns.find((r) => r.id === btn.dataset.runId);
        if (rec) {
          activeRecordId = rec.id;
          renderDetail(rec);
        }
      });
    });
  };

  if (activeRecordId) {
    const found = (state.runs || []).find((r) => r.id === activeRecordId);
    if (found) renderDetail(found);
    else renderList();
  } else {
    renderList();
  }

  return () => {
    if (cleanupDetail) cleanupDetail();
  };
}
