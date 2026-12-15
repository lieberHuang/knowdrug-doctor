/* The three Chinese preview surfaces share one library of completed videos. */
const VideoDesk = (() => {
  const { primaryRep, secondaryRep, read, write, update, uid } = SaishengDemo;
  const root = new URL('../', document.currentScript.src);
  const asset = name => new URL('knowdrug-representative/assets/' + name, root).href;
  const cover = asset('representative.jpg');
  const drugNameText = value => String(value ?? '').replace(/日[达達]仙/g, '胸腺法新');
  const sampleRepresentatives = {
    [primaryRep]: { name: '林晓', photo: cover, phone: '13900000118', modeled: true, contactQr: asset('contact-qr-26118.png') },
    [secondaryRep]: { name: '谢安琪', photo: cover, phone: '13900000113', modeled: true, contactQr: asset('contact-qr-26113.png') }
  };
  const catalogURL = 'https://101.132.38.176/media/library/catalog.json';
  let cloud = null;
  const requiredClips = {
    welcome: { title: '数字人欢迎视频', type: 'narration', file: 'welcome-a86df4d31ae996c49a12678b.mp4', duration: 19.247, poster: 'welcome-696bcf1b48d71a973b3fdf2b.jpg' },
    perioperative: { title: '肺癌围术期情景互动', type: 'interaction', file: 'perioperative-v2.mp4', duration: 30, poster: 'perioperative-v2.jpg' },
    oncology: { title: '肿瘤治疗资料介绍', type: 'narration', file: 'template-oncology-fast.mp4', duration: 30, poster: 'template-oncology.jpg' },
    pd1: { title: 'PD-1 相关学术问答', type: 'narration', file: 'template-pd1-fast.mp4', duration: 30, poster: 'template-pd1.jpg' }
  };
  const captions = [];
  const scripts = {
    welcome: '医生您好，欢迎了解知药。您可以在这里查看我分享的资料，如有疑问，欢迎联系我。',
    perioperative: '医生与代表围绕肺癌围术期指南展开对话，交流如何查阅原文与核对适用范围。',
    oncology: '本视频介绍如何查阅胸腺法新相关资料，以及如何核对批准说明书与原始出处。',
    pd1: '本视频整理了 PD-1 相关学术资料的查阅问题，方便后续核对原始出处。'
  };
  const gallery = Object.entries(requiredClips).map(([id, clip]) => ({
    id, title: clip.title, type: clip.type, duration: clip.duration, src: asset(clip.file), poster: asset(clip.poster), script: scripts[id], captions
  }));
  const statusLabels = { submitted: '待生成', generating: '生成中', reviewing: '待审核', rejected: '未通过', published: '已生成', cancelled: '已取消' };
  const transitions = { submitted: ['generating'], generating: ['reviewing'], reviewing: ['published', 'rejected'], rejected: ['generating'] };
  const month = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' });
  const initialDate = read('initial-video-date', '');
  const completedAt = initialDate || new Date(Date.now() - 86400000).toISOString();
  if (!initialDate) write('initial-video-date', completedAt);

  function representatives() {
    return Object.fromEntries(Object.entries({ ...sampleRepresentatives, ...read('representatives', {}) })
      .map(([id, rep]) => {
        const model = { ...sampleRepresentatives[id], ...rep };
        const photo = model.modelPhoto || model.photo;
        return [id, { ...model, id, photo: photo || asset('avatar-empty.svg'), modeled: model.modeled ?? Boolean(photo) }];
      }));
  }

  const bundledClip = clipId => gallery.find(item => item.id === clipId);

  function clip(clipId) {
    return cloud?.clips.get(clipId) || bundledClip(clipId);
  }

  function completedVideo({ id, repId, title, description, filingNumber = '', contactAt = null, source, at }) {
    return { id, repId, title, description: description || source.script, filingNumber, contactAt, isIntroduction: source.id === 'welcome', type: source.type, at, clip: { ...source, id, title } };
  }

  const initialVideos = [
    completedVideo({ id: 'ready-' + primaryRep, repId: primaryRep, title: '数字人欢迎视频', description: '代表介绍与联系入口。', contactAt: 8, source: clip('welcome'), at: completedAt }),
    completedVideo({ id: 'ready-' + secondaryRep, repId: secondaryRep, title: '肺癌围术期情景互动', description: '围术期相关学术资料解读。', source: clip('perioperative'), at: completedAt })
  ];
  const knowledgeClip = {
    id: 'knowledge-answer', type: 'narration', duration: 30, captions,
    src: asset('knowledge-answer-v1.mp4'), poster: asset('knowledge-answer-v1.jpg'),
    script: '胸腺法新产品介绍。'
  };
  const sampleClips = [
    [clip('welcome'), '数字人欢迎视频'],
    [clip('perioperative'), '肺癌围术期，指南为什么把胸腺法新写进去了'],
    [clip('oncology'), '胸腺法新在肿瘤治疗中的优势'],
    [clip('pd1'), 'PD-1时代，免疫调节剂还能一起用吗？'],
    [knowledgeClip, '同样叫胸腺肽，为什么选胸腺法新']
  ];
  const representativeSamples = initialVideos.flatMap(initial => sampleClips
    .filter(([source]) => source.src !== initial.clip.src)
    .map(([source, title]) => completedVideo({
      id: `sample-${initial.repId}-${source.id}`, repId: initial.repId, source, title,
      contactAt: source.id === 'welcome' ? 8 : null, at: completedAt
    })));

  function normalizeCatalog(catalog) {
    if (catalog?.version !== 1 || !catalog.clips || !catalog.playlists) throw new Error('视频目录格式有误');
    const mediaURL = (file, pattern) => {
      if (typeof file !== 'string' || !pattern.test(file)) throw new Error('视频文件地址有误');
      return new URL(file, catalogURL).href;
    };
    const sources = new Map();
    const clips = new Map(Object.entries(catalog.clips).map(([id, entry]) => {
      if (!entry || typeof entry.title !== 'string' || !Number.isFinite(entry.duration) || entry.duration <= 0 ||
          !['narration', 'interaction'].includes(entry.type)) throw new Error('视频资料不完整');
      const source = {
        id, title: drugNameText(entry.title), type: entry.type, duration: entry.duration, script: drugNameText(entry.script), captions,
        src: mediaURL(entry.file, /^[a-z\d][\w.-]*\.mp4$/i),
        poster: mediaURL(entry.poster, /^[a-z\d][\w.-]*\.(?:jpe?g|png|webp)$/i)
      };
      sources.set(entry.file, source);
      if (entry.legacyFile) sources.set(entry.legacyFile, source);
      for (const previous of entry.previousFiles || []) sources.set(previous, source);
      return [id, source];
    }));
    const playlists = new Map(['representative', 'doctor'].map(audience => {
      const lists = catalog.playlists[audience];
      if (!lists || typeof lists !== 'object' || Array.isArray(lists)) throw new Error('视频列表不完整');
      return [audience, new Map(Object.entries(lists).map(([repId, rows]) => [repId, rows.map(row => {
        const source = clips.get(row.clipId);
        if (!source || typeof row.id !== 'string' || typeof row.title !== 'string' || !Number.isFinite(Date.parse(row.at))) {
          throw new Error('视频记录不完整');
        }
        return {
          ...completedVideo({ ...row, title: drugNameText(row.title), description: drugNameText(row.description), repId, source }),
          isIntroduction: Boolean(row.isIntroduction)
        };
      })]))];
    }));
    return { clips, sources, playlists };
  }

  async function loadCatalog() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const response = await fetch(catalogURL, { cache: 'no-store', credentials: 'omit', signal: controller.signal });
      if (response.ok) cloud = normalizeCatalog(await response.json());
    } catch { /* Keep the bundled library available if the server is unreachable. */ }
    finally { clearTimeout(timeout); }
  }

  const sourceName = media => new URL(media.src, root).pathname.split('/').at(-1);
  const sameSource = (a, b) => {
    const first = sourceName(a);
    const second = sourceName(b);
    return first === second || Boolean(cloud?.sources.has(first) && cloud.sources.get(first) === cloud.sources.get(second));
  };

  function withPlayerSettings(items) {
    const settings = read('video-player-settings', {});
    return items.map(item => ({ ...item, isIntroduction: item.isIntroduction ?? sameSource(item.clip, clip('welcome')), ...settings[item.id] }));
  }

  function localVideos(repId) {
    const approved = requests(repId).filter(request => request.status === 'published').map(request => request.video);
    const items = [...read('published-videos', []), ...approved]
      .filter(item => !repId || item.repId === repId)
      .map(item => {
        const source = cloud?.sources.get(sourceName(item.clip));
        return source ? { ...item, clip: { ...item.clip, src: source.src, poster: source.poster, duration: source.duration } } : item;
      });
    return withPlayerSettings(items);
  }

  function cloudPlaylist(repId, audience) {
    if (!cloud) return null;
    const lists = cloud.playlists.get(audience);
    return withPlayerSettings(repId ? lists.get(repId) || [] : [...lists.values()].flat());
  }

  function videos(repId, { includeSamples = false } = {}) {
    const bundled = includeSamples ? [...initialVideos, ...representativeSamples] : initialVideos;
    const published = cloudPlaylist(repId, 'representative') ?? withPlayerSettings(bundled.filter(item => !repId || item.repId === repId));
    return [...localVideos(repId), ...published].sort((a, b) => b.at.localeCompare(a.at));
  }

  function savePlayerSettings(id, { filingNumber = '', contactAt = '' }) {
    const video = videos().find(item => item.id === id);
    if (!video) throw new Error('视频已不存在。');
    const seconds = String(contactAt).trim() === '' ? null : Number(contactAt);
    if (seconds !== null && (!Number.isFinite(seconds) || seconds < 0 || seconds >= video.clip.duration)) {
      throw new Error('联系卡片的秒数须小于视频时长。');
    }
    const number = video.type === 'interaction' ? filingNumber.trim() : '';
    if (number.length > 80) throw new Error('备案号最多 80 字。');
    update('video-player-settings', {}, entries => ({ ...entries, [id]: { filingNumber: number, contactAt: seconds } }));
  }

  function publish({ repId, title, description, filingNumber, clipId }) {
    const source = clip(clipId);
    const name = title.trim();
    if (!representatives()[repId] || !source || !name || name.length > 80) {
      throw new Error('请选择代表和成片，并填写 80 字以内的标题。');
    }
    if (read('employment', {})[repId] === '离职') {
      throw new Error('所选代表已离职，请重新选择下发对象。');
    }
    const finished = completedVideo({ id: 'ready-' + uid(), repId, title: name, description: description.trim(), filingNumber: filingNumber?.trim(), source, at: new Date().toISOString() });
    update('published-videos', [], existing => [finished, ...existing]);
    return finished;
  }

  function requests(repId) {
    return read('video-requests', []).filter(request => !repId || request.repId === repId)
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }

  function quota(repId) {
    const limits = representatives()[repId]?.videoQuota || {};
    const currentMonth = month.format(Date.now());
    const charged = requests(repId).filter(request => !['rejected', 'cancelled'].includes(request.status));
    const narration = charged.filter(request => request.type === 'narration' && month.format(new Date(request.submittedAt)) === currentMonth);
    const interaction = charged.filter(request => request.type === 'interaction');
    return {
      narration: Math.max(0, (limits.narration ?? 10) - narration.length),
      interaction: Math.max(0, (limits.interaction ?? 5) - interaction.length)
    };
  }

  function requestVideo(repId, clipId) {
    const source = clip(clipId);
    if (!source || !representatives()[repId]?.modeled) throw new Error('请先完成数字人建模。');
    if (read('employment', {})[repId] === '离职') throw new Error('该代表账号暂不可提交申请。');
    if (quota(repId)[source.type] < 1) throw new Error('该类型视频的可用额度已用完。');
    const existing = requests(repId).find(request => request.clipId === clipId && transitions[request.status] && request.status !== 'rejected');
    if (existing) throw new Error('该话术已有进行中的申请，请到生成记录查看。');
    const record = {
      id: 'request-' + uid(), repId, clipId, type: source.type, title: source.title,
      description: source.script || source.title, status: 'submitted', submittedAt: new Date().toISOString()
    };
    update('video-requests', [], records => [record, ...records]);
    return record;
  }

  function cancelRequest(repId, id) {
    update('video-requests', [], records => {
      const request = records.find(item => item.id === id && item.repId === repId);
      if (!request || request.status !== 'submitted') throw new Error('仅待生成的申请可取消，请查看当前状态。');
      return records.map(item => item === request ? { ...item, status: 'cancelled' } : item);
    });
  }

  function advanceRequest(id, status, details = {}) {
    const previous = requests().find(record => record.id === id);
    if (!previous || !transitions[previous.status]?.includes(status)) throw new Error('申请状态已变更，请刷新后再试。');
    if (status === 'generating' && previous.status === 'rejected' && quota(previous.repId)[previous.type] < 1) {
      throw new Error('该代表的可用额度已用完。');
    }
    const record = { ...previous, status };
    if (status === 'published') {
      if (read('employment', {})[previous.repId] === '离职') throw new Error('该代表账号暂不可下发。');
      const title = details.title?.trim();
      if (!title || title.length > 80) throw new Error('请填写 80 字以内的发布标题。');
      record.video = completedVideo({
        id: 'ready-' + id, repId: record.repId, source: clip(record.clipId),
        title, description: details.description?.trim() || record.description,
        filingNumber: details.filingNumber?.trim(), at: new Date().toISOString()
      });
    }
    update('video-requests', [], records => records.map(item => item.id === id ? record : item));
  }

  const ready = loadCatalog();
  return {
    ready, get gallery() { return cloud ? [...cloud.clips.values()] : gallery; },
    bundledClip, cloudPlaylist, localVideos, sameSource, representatives, videos, savePlayerSettings, publish, requests, quota,
    requestVideo, cancelRequest, advanceRequest, statusLabels, drugNameText
  };
})();
